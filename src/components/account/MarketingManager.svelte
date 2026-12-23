<script lang="ts">
 import BrandLoader from '../ui/BrandLoader.svelte';
  import { onMount } from 'svelte';
  import EmailDesigner from './EmailDesigner.svelte';
  import { AUDIENCES, SUBJECT_MAX, type Audience } from '../../lib/marketing';
  import { designProblems, fromPlainText, type Design } from '../../lib/email-design';
  import { TEMPLATE_IDS, buildTemplate, type TemplateId } from '../../lib/email-templates';
  import type { Locale } from '../../lib/catalog';

  type Campaign = { id: string; subject: string; body: string; audience: Audience; design: Design | null; status: 'draft' | 'scheduled' | 'sent' | 'canceled';
    scheduledAt: string | null; recipientCount: number | null; sent: number; waiting: number; failed: number };

  let { lang = 'en' } = $props<{ lang?: 'en' | 'th' }>();
  const copy = {
    en: {
      title: 'Email campaigns', intro: 'Write a promotion and send it to members who agreed to promotional email. Every email carries an unsubscribe link.',
      editor: 'Write a campaign', subject: 'Subject', choose: 'Start from a ready-made design', chooseHelp: 'Pick one, then change the words, pictures and products. Nothing is sent until you confirm.', otherTemplate: 'Choose another design', discard: 'Throw away the changes you have not saved?',
      templates: { sale: ['Promotion', 'Banner, offer strip and products'], arrivals: ['New products', 'Banner, products and a story'], repair: ['Repair service', 'Banner that leads to booking'], blank: ['Blank', 'Start with one empty banner'] },
      incomplete: 'Some blocks are not finished. They are marked in red.', empty: 'Add at least one block.', discounts: 'For a discount, create a code under Discount codes, then choose it in an offer strip. Shop links in the email add it to the cart.',
      audience: 'Send to', all: 'All members who agreed', people: 'members', saveDraft: 'Save draft', sendTest: 'Send a test to the shop email', sendNow: 'Send now', schedule: 'Schedule…', scheduleAt: 'Send at', scheduleHelp: 'Your computer\'s time.', startOver: 'New campaign',
      confirmTitle: 'Check before sending', confirmNow: (n: number) => `This will send to ${n} member${n === 1 ? '' : 's'} right away.`, confirmLater: (n: number, at: string) => `This will send to ${n} member${n === 1 ? '' : 's'} at ${at}.`,
      irreversible: 'Sent email cannot be taken back.', confirmSend: 'Yes, send', confirmSchedule: 'Yes, schedule', back: 'Back',
      campaigns: 'Campaigns', none: 'No campaigns yet.', status: { draft: 'Draft', scheduled: 'Scheduled', sent: 'Sent', canceled: 'Canceled' },
      progress: (s: number, w: number, f: number) => `Sent ${s} · waiting ${w} · failed ${f}`, edit: 'Edit', copyAsNew: 'Copy as new', stop: 'Stop sending', cancelCampaign: 'Cancel', confirmCancel: 'Confirm: cancel this campaign', recipients: 'Recipients',
      loading: 'Loading…', retry: 'Try again', saved: 'Draft saved.', testSent: 'Test email sent to the shop address.', done: 'Done.',
      invalid_campaign: 'Check the subject (one line, up to 150 characters) and every block.', invalid_time: 'Choose the date and time to send.',
      campaign_locked: 'This campaign can no longer be changed.', recipient_count_changed: 'The number of members changed. Check the number and try again.',
      test_recipient_unavailable: 'The shop email address is not set (SELLER_EMAIL).', transport_configuration_unavailable: 'Email sending is not configured.', email_send_failed: 'The email service refused the message.',
      nobody: 'Nobody has agreed to promotional email in this group yet.', unavailable: 'Something went wrong. Please try again.',
    },
    th: {
      title: 'แคมเปญอีเมล', intro: 'เขียนโปรโมชันแล้วส่งถึงสมาชิกที่ยินยอมรับอีเมลโฆษณา ทุกฉบับมีลิงก์ยกเลิกการรับอีเมล',
      editor: 'เขียนแคมเปญ', subject: 'หัวเรื่อง', choose: 'เริ่มจากแบบสำเร็จรูป', chooseHelp: 'เลือกหนึ่งแบบ แล้วแก้ข้อความ รูป และสินค้าได้เลย ระบบจะยังไม่ส่งจนกว่าคุณจะยืนยัน', otherTemplate: 'เลือกแบบอื่น', discard: 'ทิ้งการแก้ไขที่ยังไม่ได้บันทึกหรือไม่',
      templates: { sale: ['โปรโมชัน', 'แบนเนอร์ แถบโปรโมชัน และสินค้า'], arrivals: ['สินค้าใหม่', 'แบนเนอร์ สินค้า และเรื่องเล่า'], repair: ['บริการซ่อม', 'แบนเนอร์พาไปหน้าจองคิว'], blank: ['แบบเปล่า', 'เริ่มจากแบนเนอร์เปล่า 1 ชิ้น'] },
      incomplete: 'บางบล็อกยังไม่ครบ ดูบล็อกที่ขึ้นกรอบแดง', empty: 'เพิ่มอย่างน้อย 1 บล็อก', discounts: 'ถ้าจะลดราคา ให้สร้างโค้ดที่เมนูโค้ดส่วนลด แล้วเลือกโค้ดในแถบโปรโมชัน ลิงก์ในอีเมลจะใส่โค้ดในตะกร้าให้เอง',
      audience: 'ส่งถึง', all: 'สมาชิกที่ยินยอมทุกคน', people: 'คน', saveDraft: 'บันทึกร่าง', sendTest: 'ส่งอีเมลทดสอบไปที่อีเมลร้าน', sendNow: 'ส่งทันที', schedule: 'ตั้งเวลา…', scheduleAt: 'ส่งเมื่อ', scheduleHelp: 'ตามเวลาในเครื่องของคุณ', startOver: 'แคมเปญใหม่',
      confirmTitle: 'ตรวจสอบก่อนส่ง', confirmNow: (n: number) => `จะส่งถึงสมาชิก ${n} คนทันที`, confirmLater: (n: number, at: string) => `จะส่งถึงสมาชิก ${n} คน เมื่อ ${at}`,
      irreversible: 'อีเมลที่ส่งออกไปแล้วเรียกคืนไม่ได้', confirmSend: 'ยืนยัน ส่งเลย', confirmSchedule: 'ยืนยัน ตั้งเวลา', back: 'กลับ',
      campaigns: 'แคมเปญทั้งหมด', none: 'ยังไม่มีแคมเปญ', status: { draft: 'ร่าง', scheduled: 'ตั้งเวลาไว้', sent: 'ส่งแล้ว', canceled: 'ยกเลิกแล้ว' },
      progress: (s: number, w: number, f: number) => `ส่งแล้ว ${s} · รอส่ง ${w} · ล้มเหลว ${f}`, edit: 'แก้ไข', copyAsNew: 'คัดลอกเป็นแคมเปญใหม่', stop: 'หยุดส่ง', cancelCampaign: 'ยกเลิก', confirmCancel: 'ยืนยัน: ยกเลิกแคมเปญนี้', recipients: 'ผู้รับ',
      loading: 'กำลังโหลด…', retry: 'ลองอีกครั้ง', saved: 'บันทึกร่างแล้ว', testSent: 'ส่งอีเมลทดสอบไปที่อีเมลร้านแล้ว', done: 'เรียบร้อย',
      invalid_campaign: 'ตรวจหัวเรื่อง (บรรทัดเดียว ไม่เกิน 150 ตัวอักษร) และทุกบล็อก', invalid_time: 'เลือกวันและเวลาที่จะส่ง',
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
  let design = $state<Design | null>(null);
  let showProblems = $state(false);
  let savedAs = $state('');
  let audience = $state<Audience>('all');
  let later = $state(false);
  let at = $state('');
  let confirming = $state<{ id: string; count: number; at: string | null } | null>(null);
  let cancelAsk = $state<string | null>(null);

  const contentLocale = $derived<Locale>(audience === 'all' ? lang : audience);
  const current = () => JSON.stringify([subject, audience, design]);
  const dirty = $derived(design !== null && current() !== savedAs);
  const canLeave = () => !dirty || window.confirm(t('discard'));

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
  onMount(() => {
    void load();
    const guard = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  });
  // A template starts with the first products of the shop, so it looks finished straight away.
  const start = (template: TemplateId) => run(async () => {
    let slugs: string[] = [];
    try { const response = await fetch('/api/catalog?locale=' + contentLocale); if (response.ok) slugs = (await response.json()).products.map((product: { slug: string }) => product.slug); } catch { /* the admin can still pick products */ }
    const made = buildTemplate(template, contentLocale, slugs);
    id = null; subject = made.subject; design = made.design; showProblems = false; savedAs = '';
  });

  function reset() { id = null; subject = ''; design = null; showProblems = false; audience = 'all'; later = false; at = ''; confirming = null; message = ''; }
  function edit(c: Campaign) {
    if (!canLeave()) return false;
    id = c.id; subject = c.subject; design = structuredClone($state.snapshot(c.design)) ?? fromPlainText(c.body); audience = c.audience; confirming = null; message = ''; showProblems = false; savedAs = current();
    document.getElementById('editor-title')?.scrollIntoView({ block: 'start' });
    return true;
  }
  function copyAsNew(c: Campaign) { if (edit(c)) { id = null; savedAs = ''; } }

  async function saveDraft() {
    if (!design?.blocks.length) throw Object.assign(new Error('empty'), { code: 'empty' });
    if (designProblems(design).length) { showProblems = true; throw Object.assign(new Error('incomplete'), { code: 'incomplete' }); }
    const sending = current();
    const data = await call('PUT', { ...(id ? { id } : {}), subject, audience, design });
    id = data.id; showProblems = false; savedAs = sending;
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
    if (later && !at) throw Object.assign(new Error('invalid_action'), { code: 'invalid_time' });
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
  {#if message && !design}<p role="status" class="rounded-xl border border-white/10 p-3">{message}</p>{/if}

  <section class="space-y-4" aria-labelledby="editor-title">
    <h2 id="editor-title" class="font-serif text-2xl">{t('editor')}</h2>
    <label class="block">{t('audience')}
      <select class="input mt-1 block" bind:value={audience} disabled={confirming !== null}>
        {#each AUDIENCES as option}<option value={option}>{audienceName(option)} ({counts[option]} {t('people')})</option>{/each}
      </select>
    </label>
    {#if !design}
      <h3 class="text-xl">{t('choose')}</h3>
      <p class="text-neutral-400">{t('chooseHelp')}</p>
      <div class="templates">
        {#each TEMPLATE_IDS as template}
          <button type="button" class="template" disabled={busy} onclick={() => start(template)}>
            <span class="art art-{template}" aria-hidden="true"><i></i><b></b><em></em></span>
            <strong>{copy[lang].templates[template][0]}</strong><span>{copy[lang].templates[template][1]}</span>
          </button>
        {/each}
      </div>
    {:else}
    <label class="block">{t('subject')}
      <input class="input mt-1 block w-full" maxlength={SUBJECT_MAX} bind:value={subject} disabled={confirming !== null} />
    </label>
    <p class="text-sm text-neutral-400">{t('discounts')}</p>
    <fieldset class="design-area" disabled={confirming !== null}><EmailDesigner {lang} bind:design {subject} locale={contentLocale} {showProblems} /></fieldset>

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
        <button class="btn" onclick={() => { if (canLeave()) reset(); }} disabled={busy}>{id ? t('startOver') : t('otherTemplate')}</button>
      </div>
    {/if}
    {#if message}<p role="status" class="rounded-xl border border-white/10 p-3">{message}</p>{/if}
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

<style>
  .design-area { min-width: 0; margin: 0 0 20px; padding: 0; border: 0; }
  .templates { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; }
  .template { display: grid; gap: 4px; align-content: start; padding: 14px; border: 1px solid var(--admin-border); border-radius: 14px; background: #fff; text-align: left; }
  .template:hover:not(:disabled) { border-color: var(--admin-accent); }
  .template > span:last-child { color: var(--admin-muted); font-size: 15px; }
  .art { display: grid; grid-template-rows: 58px 12px 34px; gap: 6px; justify-items: center; margin-bottom: 8px; padding: 10px; border-radius: 9px; background: #f1ece1; }
  .art i { width: 100%; border-radius: 4px; background: #171a1b; }
  .art b { width: 46%; border-radius: 9px; background: #c2aa6a; }
  .art em { width: 100%; border-radius: 4px; background: repeating-linear-gradient(90deg, #fff 0 46%, transparent 46% 54%); }
  .art-sale { background: #fff1ed; } .art-sale i, .art-sale b { background: #c3122f; }
  .art-repair { background: #271d25; } .art-repair i { background: #6d5b68; } .art-repair em { background: #f5f1e8; }
  .art-blank { background: #f7f7f9; } .art-blank i, .art-blank em { border: 1px dashed #b9b9c2; background: none; } .art-blank b { background: #d2d2d7; }
</style>
