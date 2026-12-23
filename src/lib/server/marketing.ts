import { requireAdmin } from './admin.ts';
import { getEnv } from './env.ts';
import { rpc, select, SupabaseRequestError } from './supabase.ts';
import { HttpError, readSameOriginJson, jsonResponse, errorResponse } from './http.ts';
import { notification } from './notifications.ts';
import { campaignProducts, loadProductCards } from './outbox.ts';
import { TERMS_VERSION } from '../consent.ts';
import { designText, type Design } from '../email-design.ts';
import { parseAction, validateCampaign, type Audience, type CampaignInput } from '../marketing.ts';

export type CampaignRow = {
  id: string; subject: string; body: string; audience: Audience; status: 'draft' | 'scheduled' | 'sent' | 'canceled';
  design: Design | null; scheduledAt: string | null; recipientCount: number | null; sent: number; waiting: number; failed: number;
};
export type MarketingList = { campaigns: CampaignRow[]; counts: Record<Audience, number> };
export type MarketingDependencies = {
  authorize: (request: Request) => Promise<string>;
  list: () => Promise<MarketingList>;
  save: (campaign: CampaignInput, actor: string) => Promise<string>;
  testRecipient: () => string | undefined;
  sendTest: (id: string, recipient: string, actor: string) => Promise<void>;
  schedule: (id: string, at: string | null, expectedCount: number, actor: string) => Promise<void>;
  cancel: (id: string, actor: string) => Promise<void>;
  enqueueDue: () => Promise<void>;
  now: () => number;
};

type CampaignDbRow = { id: string; subject: string; body: string; audience: Audience; status: CampaignRow['status']; design: Design | null; scheduled_at: string | null; recipient_count: number | null };
const ZERO_TOKEN = '00000000-0000-4000-8000-000000000000';

async function loadList(): Promise<MarketingList> {
  const [rows, progress, counts] = await Promise.all([
    select<CampaignDbRow>('marketing_campaigns', { order: 'created_at.desc', limit: '50' }),
    rpc<{ campaign_id: string; sent: number; waiting: number; failed: number }[]>('marketing_campaign_progress', {}),
    rpc<Record<Audience, number>>('marketing_recipient_counts', { p_terms_version: TERMS_VERSION }),
  ]);
  const byId = new Map((progress ?? []).map(row => [row.campaign_id, row]));
  return {
    campaigns: rows.map(row => {
      const p = byId.get(row.id);
      return { id: row.id, subject: row.subject, body: row.body, audience: row.audience, status: row.status, design: row.design ?? null, scheduledAt: row.scheduled_at, recipientCount: row.recipient_count,
        sent: Number(p?.sent ?? 0), waiting: Number(p?.waiting ?? 0), failed: Number(p?.failed ?? 0) };
    }),
    counts: counts ?? { all: 0, en: 0, th: 0, ja: 0, 'zh-CN': 0 },
  };
}

// A test goes straight to the shop's own address (never to a member) and cannot be unsubscribed from.
async function sendTestMail(id: string, recipient: string) {
  const [campaign] = await select<CampaignDbRow>('marketing_campaigns', { id: `eq.${id}` });
  if (!campaign) throw new HttpError(404, 'campaign_not_found');
  const key = getEnv('RESEND_API_KEY');
  if (!key) throw new HttpError(503, 'transport_configuration_unavailable');
  const locale = campaign.audience === 'all' ? 'en' : campaign.audience;
  const message = notification('marketing_email', {
    campaignId: id, recipient, name: '', locale, design: campaign.design, products: await campaignProducts(campaign.design, locale, loadProductCards),
    subject: campaign.subject, body: campaign.body, unsubscribeToken: ZERO_TOKEN, test: true,
  }, getEnv);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(10000),
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify(message),
  });
  if (!response.ok) throw new HttpError(502, 'email_send_failed');
}

export const defaultMarketingDependencies: MarketingDependencies = {
  authorize: request => requireAdmin(request),
  list: loadList,
  save: (campaign, actor) => rpc<string>('admin_save_marketing_campaign', { p_id: campaign.id ?? null, p_subject: campaign.subject, p_body: designText(campaign.design), p_audience: campaign.audience, p_design: campaign.design, p_actor: actor }),
  testRecipient: () => getEnv('SELLER_EMAIL'),
  sendTest: (id, recipient) => sendTestMail(id, recipient),
  schedule: async (id, at, expectedCount, actor) => { await rpc('admin_schedule_marketing_campaign', { p_id: id, p_at: at, p_expected_count: expectedCount, p_terms_version: TERMS_VERSION, p_actor: actor }); },
  cancel: async (id, actor) => { await rpc('admin_cancel_marketing_campaign', { p_id: id, p_actor: actor }); },
  enqueueDue: async () => { await rpc('enqueue_due_marketing_campaigns', { p_terms_version: TERMS_VERSION }); },
  now: Date.now,
};

// The database signals "not allowed any more" and "audience changed" with these error codes.
function mapDatabaseError(error: unknown): never {
  if (error instanceof SupabaseRequestError) {
    if (error.databaseCode === '23514') throw new HttpError(409, 'campaign_locked');
    if (error.databaseCode === '40001') throw new HttpError(409, 'recipient_count_changed');
  }
  throw error;
}

export function createMarketingHandlers(deps: MarketingDependencies = defaultMarketingDependencies) {
  const guarded = (action: (request: Request, actor: string) => Promise<Response>) => async (request: Request) => {
    try { return await action(request, await deps.authorize(request)); } catch (error) { return errorResponse(error); }
  };
  return {
    list: guarded(async () => jsonResponse(await deps.list())),
    save: guarded(async (request, actor) => {
      const campaign = validateCampaign(await readSameOriginJson(request, 131072));
      if (!campaign) throw new HttpError(400, 'invalid_campaign');
      try { return jsonResponse({ id: await deps.save(campaign, actor) }); } catch (error) { return mapDatabaseError(error); }
    }),
    act: guarded(async (request, actor) => {
      const action = parseAction(await readSameOriginJson(request), deps.now());
      if (!action) throw new HttpError(400, 'invalid_action');
      try {
        if (action.action === 'test') {
          const recipient = deps.testRecipient();
          if (!recipient) throw new HttpError(503, 'test_recipient_unavailable');
          await deps.sendTest(action.id, recipient, actor);
        } else if (action.action === 'cancel') {
          await deps.cancel(action.id, actor);
        } else {
          await deps.schedule(action.id, action.at, action.expectedCount, actor);
          // "Send now" starts at once; if this hiccups, the scheduler's next run picks the campaign up.
          if (action.at === null) { try { await deps.enqueueDue(); } catch { /* retried by the scheduler */ } }
        }
      } catch (error) { return mapDatabaseError(error); }
      return jsonResponse({ ok: true });
    }),
  };
}
