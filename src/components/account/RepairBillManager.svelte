<script lang="ts">
  import { onMount } from 'svelte';
  import BrandLoader from '../ui/BrandLoader.svelte';
  import { billMoney, billNumber, billPath, billSubtotal, toMinor, validateBill, type Bill } from '../../lib/repair-bill';
  import type { Currency, Locale } from '../../lib/catalog';

  let { lang = 'en' } = $props<{ lang?: 'en' | 'th' }>();
  const say = (en: string, th: string) => lang === 'th' ? th : en;
  type Row = { description: string; price: string; quantity: number };
  const blank = () => ({ customerName: '', customerEmail: '', locale: 'th' as Locale, currency: 'thb' as Currency, rows: [{ description: '', price: '', quantity: 1 }] as Row[], note: '', dueOn: '', allowCode: true });
  let form = $state(blank());
  let bills = $state<Bill[]>([]), loading = $state(true), failed = $state(false), busy = $state(''), message = $state(''), made = $state<Bill | null>(null), copied = $state(''), asking = $state('');
  const STATUS = { open: say('Waiting for payment', 'รอชำระ'), paid: say('Paid', 'ชำระแล้ว'), canceled: say('Cancelled', 'ยกเลิกแล้ว') };
  const ERRORS: Record<string, string> = {
    invalid_bill: say('Check the form: customer name, at least one item with a price, and a total of at least ฿10, $0.50 or ¥50. The due date cannot be in the past.', 'ตรวจข้อมูล: ชื่อลูกค้า รายการและราคาอย่างน้อย 1 รายการ ยอดรวมอย่างน้อย ฿10, $0.50 หรือ ¥50 และวันครบกำหนดต้องไม่ใช่วันที่ผ่านมาแล้ว'),
    bill_already_paid: say('This bill has just been paid, so it cannot be cancelled. Refund it in Stripe if needed.', 'ใบนี้เพิ่งชำระแล้ว จึงยกเลิกไม่ได้ หากต้องคืนเงินให้ทำใน Stripe'),
    bill_processing: say('A payment is being confirmed. Try again in a few minutes.', 'กำลังยืนยันการชำระเงิน ลองอีกครั้งในไม่กี่นาที'), bill_past_due: say('The due date has passed. Make a new bill.', 'เลยกำหนดชำระแล้ว กรุณาสร้างใบใหม่'),
    bill_closed: say('This bill was already paid or cancelled.', 'ใบนี้ชำระหรือยกเลิกไปแล้ว'), bill_email_missing: say('This bill has no email address.', 'ใบนี้ไม่มีอีเมลลูกค้า'),
  };
  const items = $derived(form.rows.map(row => ({ description: row.description, unitAmount: toMinor(row.price, form.currency) ?? 0, quantity: row.quantity })));
  const link = (bill: Bill) => window.location.origin + billPath(bill.token, bill.locale);
  const date = (iso: string) => new Intl.DateTimeFormat(lang === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' }).format(new Date(iso));
  const late = (bill: Bill) => bill.status === 'open' && bill.dueAt !== null && Date.parse(bill.dueAt) < Date.now();

  async function call(method: string, body?: unknown) {
    const response = await fetch('/api/admin/repair-bills', { method, cache: 'no-store', headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? 'failed');
    return data;
  }
  async function load() { loading = true; failed = false; try { bills = (await call('GET')).bills; } catch { failed = true; } loading = false; }
  onMount(load);
  async function run(key: string, action: () => Promise<void>) {
    if (busy) return;
    busy = key; message = '';
    try { await action(); } catch (error) { message = ERRORS[(error as Error).message] ?? say('Something went wrong. Please try again.', 'เกิดข้อผิดพลาด กรุณาลองอีกครั้ง'); }
    busy = '';
  }
  const create = (event: SubmitEvent) => { event.preventDefault(); return run('create', async () => {
    const body = { customerName: form.customerName, customerEmail: form.customerEmail.trim() || null, locale: form.locale, currency: form.currency, items: $state.snapshot(items), note: form.note, dueOn: form.dueOn || null, allowCode: form.allowCode };
    if (!validateBill(body, Date.now())) throw new Error('invalid_bill');
    made = (await call('PUT', body)).bill; form = blank(); await load();
  }); };
  async function copy(bill: Bill) {
    try { await navigator.clipboard.writeText(link(bill)); copied = bill.id; setTimeout(() => (copied = ''), 2500); }
    catch { message = say('Select the link and copy it.', 'เลือกลิงก์แล้วคัดลอกเอง'); made = bill; }
  }
  const email = (bill: Bill) => run('email' + bill.id, async () => { await call('POST', { action: 'email', token: bill.token }); message = say(`The email to ${bill.customerEmail} is on its way.`, `กำลังส่งอีเมลถึง ${bill.customerEmail}`); await load(); });
  const cancel = (bill: Bill) => run('cancel' + bill.id, async () => { try { await call('POST', { action: 'cancel', token: bill.token }); if (made?.id === bill.id) made = null; } finally { asking = ''; await load(); } });
  function again(bill: Bill) {
    form = { customerName: bill.customerName, customerEmail: bill.customerEmail ?? '', locale: bill.locale, currency: bill.currency, note: bill.note, dueOn: '', allowCode: bill.allowCode, rows: bill.items.map(item => ({ description: item.description, price: String(bill.currency === 'jpy' ? item.unitAmount : item.unitAmount / 100), quantity: item.quantity })) };
    made = null; document.getElementById('bill-title')?.scrollIntoView();
  }
</script>

{#snippet actions(bill: Bill)}
  <button type="button" class="btn btn-primary" onclick={() => copy(bill)}>{copied === bill.id ? say('Copied ✓', 'คัดลอกแล้ว ✓') : say('Copy link', 'คัดลอกลิงก์')}</button>
  {#if bill.customerEmail}<button type="button" class="btn" disabled={!!busy} onclick={() => email(bill)}>{#if busy === 'email' + bill.id}<BrandLoader size="inline" label={say('Sending…', 'กำลังส่ง…')} />{:else}{bill.emailedAt ? say('Email again', 'ส่งอีเมลอีกครั้ง') : say('Send by email', 'ส่งทางอีเมล')}{/if}</button>{/if}
{/snippet}

<section class="space-y-10" aria-labelledby="bill-title">
  <div><h1 id="bill-title" class="font-serif text-4xl">{say('Repair bills', 'ใบแจ้งค่าซ่อม')}</h1><p class="mt-2 text-neutral-400">{say('Make a payment link for a repair. Send it in chat or by email. The customer does not need an account.', 'สร้างลิงก์ชำระค่าซ่อม ส่งทางแชตหรืออีเมลได้ ลูกค้าไม่ต้องสมัครสมาชิก')}</p></div>

  <form class="space-y-5 rounded-2xl border border-white/10 p-5" onsubmit={create}>
    <h2 class="font-serif text-2xl">{say('New bill', 'สร้างใบใหม่')}</h2>
    <div class="grid gap-4 md:grid-cols-2">
      <label>{say('Customer name', 'ชื่อลูกค้า')}<input class="input mt-1 block w-full" maxlength="120" required bind:value={form.customerName} /></label>
      <label>{say('Customer email (only needed to send by email)', 'อีเมลลูกค้า (จำเป็นเมื่อต้องการส่งทางอีเมล)')}<input class="input mt-1 block w-full" type="email" maxlength="320" bind:value={form.customerEmail} /></label>
      <label>{say('Language of the bill', 'ภาษาของใบแจ้ง')}<select class="input mt-1 block w-full" bind:value={form.locale}><option value="th">ไทย</option><option value="en">English</option><option value="ja">日本語</option><option value="zh-CN">简体中文</option></select></label>
      <label>{say('Currency', 'สกุลเงิน')}<select class="input mt-1 block w-full" bind:value={form.currency}><option value="thb">{say('Thai baht (card and PromptPay)', 'บาท (บัตรและพร้อมเพย์)')}</option><option value="usd">{say('US dollar (card)', 'ดอลลาร์สหรัฐ (บัตร)')}</option><option value="jpy">{say('Japanese yen (card)', 'เยน (บัตร)')}</option></select></label>
    </div>
    <fieldset class="space-y-3"><legend class="mb-2 font-medium">{say('Repair items', 'รายการซ่อม')}</legend>
      {#each form.rows as row, i}
        <div class="bill-row">
          <label class="wide">{say('Description', 'รายละเอียด')}<input class="input mt-1 block w-full" maxlength="200" required placeholder={say('For example: replace pads', 'เช่น เปลี่ยนนวม')} bind:value={row.description} /></label>
          <label>{say('Price each', 'ราคาต่อหน่วย')}<input class="input mt-1 block w-full" inputmode="decimal" required aria-invalid={row.price !== '' && toMinor(row.price, form.currency) === null} bind:value={row.price} /></label>
          <label>{say('Quantity', 'จำนวน')}<input class="input mt-1 block w-full" type="number" min="1" max="99" step="1" required bind:value={row.quantity} /></label>
          <button type="button" class="btn" disabled={form.rows.length === 1} aria-label={say('Remove item', 'ลบรายการ') + ' ' + (i + 1)} onclick={() => form.rows.splice(i, 1)}>✕</button>
        </div>
      {/each}
      <div class="flex flex-wrap items-center justify-between gap-3"><button type="button" class="btn" disabled={form.rows.length >= 20} onclick={() => form.rows.push({ description: '', price: '', quantity: 1 })}>+ {say('Add item', 'เพิ่มรายการ')}</button><strong class="text-xl">{say('Total', 'ยอดรวม')} {billMoney(billSubtotal(items.map(item => ({ ...item, quantity: item.quantity || 0 }))), form.currency, lang)}</strong></div>
    </fieldset>
    <label class="block">{say('Note to the customer (optional)', 'ข้อความถึงลูกค้า (ไม่บังคับ)')}<textarea class="input mt-1 block w-full" rows="3" maxlength="1000" bind:value={form.note}></textarea></label>
    <div class="flex flex-wrap items-end gap-6"><label>{say('Pay by (optional)', 'ชำระภายใน (ไม่บังคับ)')}<input class="input mt-1 block" type="date" bind:value={form.dueOn} /></label>
      <label class="flex min-h-11 items-center gap-2"><input type="checkbox" bind:checked={form.allowCode} />{say('Allow discount codes (customer must sign in)', 'ให้ใช้โค้ดส่วนลดได้ (ลูกค้าต้องเข้าสู่ระบบ)')}</label></div>
    <button class="btn btn-primary" disabled={!!busy}>{#if busy === 'create'}<BrandLoader size="inline" label={say('Creating…', 'กำลังสร้าง…')} />{:else}{say('Create payment link', 'สร้างลิงก์ชำระเงิน')}{/if}</button>
  </form>

  {#if message}<p role="status" class="rounded-xl border border-white/10 p-3">{message}</p>{/if}
  {#if made}<div class="space-y-3 rounded-2xl border border-white/10 p-5" role="status"><h2 class="font-serif text-2xl">{billNumber(made.number)} · {made.customerName} · {billMoney(made.subtotal, made.currency, lang)}</h2>
    <input class="input w-full" readonly aria-label={say('Payment link', 'ลิงก์ชำระเงิน')} value={link(made)} onfocus={event => event.currentTarget.select()} />
    <div class="flex flex-wrap gap-2">{@render actions(made)}<a class="btn" href={link(made)} target="_blank" rel="noreferrer">{say('Open', 'เปิดดู')}</a></div>
    <p class="text-neutral-400">{say('Anyone with this link can see and pay the bill, so send it only to the customer.', 'ใครมีลิงก์นี้ก็เห็นและชำระได้ จึงควรส่งให้ลูกค้าเท่านั้น')}</p></div>{/if}

  <section class="space-y-3" aria-labelledby="bills-title"><h2 id="bills-title" class="font-serif text-2xl">{say('All bills', 'ใบแจ้งทั้งหมด')}</h2>
    {#if loading && !bills.length}<BrandLoader label={say('Loading…', 'กำลังโหลด…')} />
    {:else if failed}<p role="alert">{say('Bills could not be loaded.', 'โหลดข้อมูลไม่สำเร็จ')}</p><button class="btn" onclick={load}>{say('Try again', 'ลองอีกครั้ง')}</button>
    {:else if !bills.length}<p class="text-neutral-400">{say('No bills yet.', 'ยังไม่มีใบแจ้ง')}</p>{/if}
    {#each bills as bill (bill.id)}
      <article class="space-y-2 rounded-2xl border border-white/10 p-4">
        <div class="flex flex-wrap items-center justify-between gap-2"><strong class="text-lg">{billNumber(bill.number)} · {bill.customerName} · {billMoney(bill.paidAmount ?? bill.subtotal, bill.currency, lang)}</strong><span class="badge" class:is-paid={bill.status === 'paid'}>{late(bill) ? say('Past due', 'เลยกำหนด') : STATUS[bill.status]}</span></div>
        <p class="text-neutral-400">{bill.items.map(item => item.description).join(', ')}</p>
        <p class="text-neutral-400">{say('Made', 'สร้าง')} {date(bill.createdAt)}{bill.emailedAt ? ` · ${say('emailed', 'ส่งอีเมล')} ${date(bill.emailedAt)}` : ''}{bill.dueAt && bill.status === 'open' ? ` · ${say('pay by', 'ชำระภายใน')} ${date(bill.dueAt)}` : ''}{bill.paidAt ? ` · ${say('paid', 'ชำระ')} ${date(bill.paidAt)}` : ''}{bill.status === 'paid' && bill.discountCode ? ` · ${bill.discountCode} −${billMoney(bill.discountAmount, bill.currency, lang)}` : ''}{bill.refundedAmount ? ` · ${say('refunded', 'คืนเงิน')} ${billMoney(bill.refundedAmount, bill.currency, lang)}` : ''}</p>
        {#if bill.needsReview}<p role="alert" class="text-red-300">{say('Check this payment in Stripe: the amount or time does not match the bill.', 'กรุณาตรวจการชำระนี้ใน Stripe: ยอดหรือเวลาไม่ตรงกับใบแจ้ง')}</p>{/if}
        <div class="flex flex-wrap gap-2">
          {#if bill.status === 'open' && !late(bill)}{@render actions(bill)}{:else if bill.status === 'paid'}<a class="btn" href={billPath(bill.token, bill.locale)} target="_blank">{say('Open', 'เปิดดู')}</a>{/if}
          <button type="button" class="btn" onclick={() => again(bill)}>{say('Copy as new', 'คัดลอกเป็นใบใหม่')}</button>
          {#if bill.status === 'open'}{#if asking === bill.id}<button type="button" class="btn danger" disabled={!!busy} onclick={() => cancel(bill)}>{say('Confirm cancel', 'ยืนยันยกเลิก')}</button><button type="button" class="btn" onclick={() => (asking = '')}>{say('Back', 'กลับ')}</button>
            {:else}<button type="button" class="btn" disabled={!!busy} onclick={() => (asking = bill.id)}>{say('Cancel bill', 'ยกเลิกใบนี้')}</button>{/if}{/if}
        </div>
      </article>
    {/each}
  </section>
</section>

<style>
  .bill-row { display: grid; grid-template-columns: 1fr 90px auto; gap: 10px; align-items: end; }
  .bill-row .wide { grid-column: 1 / -1; }
  @media (min-width: 768px) { .bill-row { grid-template-columns: minmax(0, 1fr) 150px 100px auto; } .bill-row .wide { grid-column: auto; } }
  .is-paid { background: #dff0e6 !important; color: #17513f !important; }
</style>
