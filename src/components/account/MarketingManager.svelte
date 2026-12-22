<script lang="ts">
 import BrandLoader from '../ui/BrandLoader.svelte';
  import { onMount } from 'svelte';
  import { AUDIENCES, BODY_MAX, SUBJECT_MAX, type Audience } from '../../lib/marketing';

  type Campaign = { id: string; subject: string; body: string; audience: Audience; status: 'draft' | 'scheduled' | 'sent' | 'canceled';
    scheduledAt: string | null; recipientCount: number | null; sent: number; waiting: number; failed: number };

  let { lang = 'en' } = $props<{ lang?: 'en' | 'th' }>();
  const copy = {
    en: {
      title: 'Email campaigns', intro: 'Write a promotion and send it to members who agreed to promotional email. Every email carries an unsubscribe link.',
      editor: 'Write a campaign', subject: 'Subject', body: 'Message', bodyHelp: 'Plain text. A blank line starts a new paragraph. Web addresses starting with https:// become links.',
      audience: 'Send to', all: 'All members who agreed', people: 'members', saveDraft: 'Save draft', sendTest: 'Send a test to the shop email', sendNow: 'Send now', schedule: 'Schedule…', scheduleAt: 'Send at', scheduleHelp: 'Your computer\'s time.', startOver: 'New campaign',
      confirmTitle: 'Check before sending', confirmNow: (n: number) => `This will send to ${n} member${n === 1 ? '' : 's'} right away.`, confirmLater: (n: number, at: string) => `This will send to ${n} member${n === 1 ? '' : 's'} at ${at}.`,
      irreversible: 'Sent email cannot be taken back.', confirmSend: 'Yes, send', confirmSchedule: 'Yes, schedule', back: 'Back',
      campaigns: 'Campaigns', none: 'No campaigns yet.', status: { draft: 'Draft', scheduled: 'Scheduled', sent: 'Sent', canceled: 'Canceled' },
      progress: (s: number, w: number, f: number) => `Sent ${s} · waiting ${w} · failed ${f}`, edit: 'Edit', copyAsNew: 'Copy as new', stop: 'Stop sending', cancelCampaign: 'Cancel', confirmCancel: 'Confirm: cancel this campaign', recipients: 'Recipients',
      loading: 'Loading…', retry: 'Try again', saved: 'Draft saved.', testSent: 'Test email sent to the shop address.', done: 'Done.',
      invalid_campaign: 'Check the subject (one line, up to 150 characters) and the message (up to 5,000 characters).',
      campaign_locked: 'This campaign can no longer be changed.', recipient_count_changed: 'The number of members changed. Check the number and try again.',
      test_recipient_unavailable: 'The shop email address is not set (SELLER_EMAIL).', transport_configuration_unavailable: 'Email sending is not configured.', email_send_failed: 'The email service refused the message.',
      nobody: 'Nobody has agreed to promotional email in this group yet.', unavailable: 'Something went wrong. Please try again.',
    },
    th: {
      title: 'แคมเปญอีเมล', intro: 'เขียนโปรโมชันแล้วส่งถึงสมาชิกที่ยินยอมรับอีเมลโฆษณา ทุกฉบับมีลิงก์ยกเลิกการรับอีเมล',
      editor: 'เขียนแคมเปญ', subject: 'หัวเรื่อง', body: 'ข้อความ', bodyHelp: 'ข้อความธรรมดา เว้นบรรทัดว่างเพื่อขึ้นย่อหน้าใหม่ ที่อยู่เว็บที่ขึ้นต้นด้วย https:// จะกลายเป็นลิงก์',
      audience: 'ส่งถึง', all: 'สมาชิกที่ยินยอมทุกคน', people: 'คน', saveDraft: 'บันทึกร่าง', sendTest: 'ส่งอีเมลทดสอบไปที่อีเมลร้าน', sendNow: 'ส่งทันที', schedule: 'ตั้งเวลา…', scheduleAt: 'ส่งเมื่อ', scheduleHelp: 'ตามเวลาในเครื่องของคุณ', startOver: 'แคมเปญใหม่',
      confirmTitle: 'ตรวจสอบก่อนส่ง', confirmNow: (n: number) => `จะส่งถึงสมาชิก ${n} คนทันที`, confirmLater: (n: number, at: string) => `จะส่งถึงสมาชิก ${n} คน เมื่อ ${at}`,
      irreversible: 'อีเมลที่ส่งออกไปแล้วเรียกคืนไม่ได้', confirmSend: 'ยืนยัน ส่งเลย', confirmSchedule: 'ยืนยัน ตั้งเวลา', back: 'กลับ',
      campaigns: 'แคมเปญทั้งหมด', none: 'ยังไม่มีแคมเปญ', status: { draft: 'ร่าง', scheduled: 'ตั้งเวลาไว้', sent: 'ส่งแล้ว', canceled: 'ยกเลิกแล้ว' },
      progress: (s: number, w: number, f: number) => `ส่งแล้ว ${s} · รอส่ง ${w} · ล้มเหลว ${f}`, edit: 'แก้ไข', copyAsNew: 'คัดลอกเป็นแคมเปญใหม่', stop: 'หยุดส่ง', cancelCampaign: 'ยกเลิก', confirmCancel: 'ยืนยัน: ยกเลิกแคมเปญนี้', recipients: 'ผู้รับ',
      loading: 'กำลังโหลด…', retry: 'ลองอีกครั้ง', saved: 'บันทึกร่างแล้ว', testSent: 'ส่งอีเมลทดสอบไปที่อีเมลร้านแล้ว', done: 'เรียบร้อย',
      invalid_campaign: 'ตรวจหัวเรื่อง (บรรทัดเดียว ไม่เกิน 150 ตัวอักษร) และข้อความ (ไม่เกิน 5,000 ตัวอักษร)',
      campaign_locked: 'แคมเปญนี้แก้ไขไม่ได้แล้ว', recipient_count_changed: 'จำนวนสมาชิกเปลี่ยนไป กรุณาตรวจจำนวนแล้วลองอีกครั้ง',
      test_recipient_unavailable: 'ยังไม่ได้ตั้งอีเมลร้าน (SELLER_EMAIL)', transport_configuration_unavailable: 'ยังไม่ได้ตั้งค่าการส่งอีเมล', email_send_failed: 'ระบบอีเมลปฏิเสธข้อความนี้',
      nobody: 'ยังไม่มีสมาชิกที่ยินยอมรับอีเมลโฆษณาในกลุ่มนี้', unavailable: 'เกิดข้อผิดพลาด กรุณาลองอีกครั้ง',
    },
  } as const;
  const t = (key: keyof typeof copy.en) => copy[lang][key] as string;

  let campaigns = $state<Campaign[]>([]);
  let counts = $state<Record<Audience, number>>({ all: 0, en: 0, th: 0, ja: 0, 'zh-CN': 0 });
  let loading = $state(true);
  let failed = $state(false);
  let message = $state('');
  let busy = $state(false);
  let id = $state<string | null>(null);
  let subject = $state('');
  let body = $state('');
  let audience = $state<Audience>('all');
  let later = $state(false);
  let at = $state('');
  let confirming = $state<{ id: string; count: number; at: string | null } | null>(null);
  let cancelAsk = $state<string | null>(null);

  const audienceName = (value: Audience) => value === 'all' ? t('all') : ({ en: 'English', th: 'ไทย', ja: '日本語', 'zh-CN': '简体中文' } as const)[value];
  const dateText = (iso: string) => new Intl.DateTimeFormat(lang === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
  const stoppable = (c: Campaign) => c.status === 'draft' || c.status === 'scheduled' || (c.status === 'sent' && c.waiting > 0);

  async function call(method: string, payload?: unknown) {
    const response = await fetch('/api/admin/marketing', { method, headers: payload ? { 'content-type': 'application/json' } : undefined, body: payload ? JSON.stringify(payload) : undefined });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error ?? 'unavailable'), { code: data.error ?? 'unavailable' });
    return data;
  }
  const explain = (error: unknown) => {
    const code = (error as { code?: string })?.code ?? 'unavailable';
    return (copy[lang] as Record<string, unknown>)[code] && typeof (copy[lang] as Record<string, unknown>)[code] === 'string' ? (copy[lang] as Record<string, string>)[code] : t('unavailable');
  };

  async function load() {
    loading = true; failed = false;
    try { const data = await call('GET'); campaigns = data.campaigns; counts = data.counts; }
    catch { failed = true; }
    loading = false;
  }
  onMount(load);

  function reset() { id = null; subject = ''; body = ''; audience = 'all'; later = false; at = ''; confirming = null; message = ''; }
  function edit(c: Campaign) { id = c.id; subject = c.subject; body = c.body; audience = c.audience; confirming = null; message = ''; }
  function copyAsNew(c: Campaign) { edit(c); id = null; }

  async function saveDraft() {
    const data = await call('PUT', { ...(id ? { id } : {}), subject, body, audience });
    id = data.id;
    return data.id as string;
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    busy = true; message = '';
    try { await action(); } catch (error) { message = explain(error); if ((error as { code?: string }).code === 'recipient_count_changed') { confirming = null; await load(); } }
    busy = false;
  }
  const onSave = () => run(async () => { await saveDraft(); message = t('saved'); await load(); });
  const onTest = () => run(async () => { const draftId = await saveDraft(); await call('POST', { action: 'test', id: draftId }); message = t('testSent'); await load(); });
  const onReview = () => run(async () => {
    if (later && !at) throw Object.assign(new Error('invalid_action'), { code: 'invalid_campaign' });
    const draftId = await saveDraft();
    await load();
    const count = counts[audience];
    if (!count) { message = t('nobody'); return; }
    confirming = { id: draftId, count, at: later ? new Date(at).toISOString() : null };
  });
  const onConfirm = () => run(async () => {
    if (!confirming) return;
    await call('POST', { action: 'schedule', id: confirming.id, at: confirming.at, expectedCount: confirming.count });
    reset(); message = t('done'); await load();
  });
  const onCancel = (target: string) => run(async () => { await call('POST', { action: 'cancel', id: target }); cancelAsk = null; message = t('done'); await load(); });
</script>

<section class="space-y-10" aria-labelledby="marketing-title">
  <div>
    <h1 id="marketing-title" class="font-serif text-4xl">{t('title')}</h1>
    <p class="mt-2 text-neutral-400">{t('intro')}</p>
  </div>
  {#if message}<p role="status" class="rounded-xl border border-white/10 p-3">{message}</p>{/if}

  <section class="space-y-4" aria-labelledby="editor-title">
    <h2 id="editor-title" class="font-serif text-2xl">{t('editor')}</h2>
    <label class="block">{t('subject')}
      <input class="input mt-1 block w-full" maxlength={SUBJECT_MAX} bind:value={subject} disabled={confirming !== null} />
    </label>
    <label class="block">{t('body')}
      <textarea class="input mt-1 block w-full" rows="12" maxlength={BODY_MAX} bind:value={body} disabled={confirming !== null}></textarea>
      <span class="text-sm text-neutral-400">{t('bodyHelp')} ({body.length}/{BODY_MAX})</span>
    </label>
    <label class="block">{t('audience')}
      <select class="input mt-1 block" bind:value={audience} disabled={confirming !== null}>
        {#each AUDIENCES as option}<option value={option}>{audienceName(option)} ({counts[option]} {t('people')})</option>{/each}
      </select>
    </label>

    {#if confirming}
      <div class="space-y-3 rounded-xl border border-white/10 p-4" role="alertdialog" aria-labelledby="confirm-title">
        <h3 id="confirm-title" class="font-serif text-xl">{t('confirmTitle')}</h3>
        <p><strong>{subject}</strong></p>
        <p>{confirming.at ? (copy[lang].confirmLater as (n: number, at: string) => string)(confirming.count, dateText(confirming.at)) : (copy[lang].confirmNow as (n: number) => string)(confirming.count)} ({audienceName(audience)})</p>
        <p class="text-neutral-400">{t('irreversible')}</p>
        <div class="flex flex-wrap gap-3">
          <button class="btn btn-primary" onclick={onConfirm} disabled={busy}>{confirming.at ? t('confirmSchedule') : t('confirmSend')}</button>
          <button class="btn" onclick={() => (confirming = null)} disabled={busy}>{t('back')}</button>
        </div>
      </div>
    {:else}
      <div class="flex flex-wrap items-end gap-3">
        <label class="flex items-center gap-2"><input type="checkbox" bind:checked={later} />{t('schedule')}</label>
        {#if later}<label>{t('scheduleAt')}<input class="input mt-1 block" type="datetime-local" bind:value={at} /><span class="text-sm text-neutral-400">{t('scheduleHelp')}</span></label>{/if}
      </div>
      <div class="flex flex-wrap gap-3">
        <button class="btn" onclick={onSave} disabled={busy}>{t('saveDraft')}</button>
        <button class="btn" onclick={onTest} disabled={busy}>{t('sendTest')}</button>
        <button class="btn btn-primary" onclick={onReview} disabled={busy}>{later ? t('schedule').replace('…', '') : t('sendNow')}…</button>
        {#if id || subject || body}<button class="btn" onclick={reset} disabled={busy}>{t('startOver')}</button>{/if}
      </div>
    {/if}
  </section>

  <section class="space-y-4" aria-labelledby="campaigns-title">
    <h2 id="campaigns-title" class="font-serif text-2xl">{t('campaigns')}</h2>
    {#if loading}<BrandLoader label={t('loading')} />
    {:else if failed}<p role="alert">{t('unavailable')}</p><button class="btn" onclick={load}>{t('retry')}</button>
    {:else if !campaigns.length}<p class="text-neutral-400">{t('none')}</p>
    {:else}
      <ul class="space-y-3">
        {#each campaigns as c (c.id)}
          <li class="space-y-2 rounded-xl border border-white/10 p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <strong>{c.subject}</strong>
              <span>{copy[lang].status[c.status]}{c.status === 'scheduled' && c.scheduledAt ? ' · ' + dateText(c.scheduledAt) : ''}</span>
            </div>
            <p class="text-sm text-neutral-400">{audienceName(c.audience)}{c.recipientCount !== null ? ` · ${t('recipients')} ${c.recipientCount}` : ''}{c.status === 'sent' || c.sent || c.waiting || c.failed ? ' · ' + (copy[lang].progress as (s: number, w: number, f: number) => string)(c.sent, c.waiting, c.failed) : ''}</p>
            <div class="flex flex-wrap gap-2">
              {#if c.status === 'draft'}<button class="btn" onclick={() => edit(c)} disabled={busy}>{t('edit')}</button>{/if}
              <button class="btn" onclick={() => copyAsNew(c)} disabled={busy}>{t('copyAsNew')}</button>
              {#if stoppable(c)}
                {#if cancelAsk === c.id}
                  <button class="btn btn-primary" onclick={() => onCancel(c.id)} disabled={busy}>{t('confirmCancel')}</button>
                  <button class="btn" onclick={() => (cancelAsk = null)}>{t('back')}</button>
                {:else}<button class="btn" onclick={() => (cancelAsk = c.id)} disabled={busy}>{c.status === 'sent' ? t('stop') : t('cancelCampaign')}</button>{/if}
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</section>
