<script lang="ts">
  import { onMount } from 'svelte';
  import { bahtToMinor, formatBaht, parseWholeNumber, pickReadyIds, type RoyaltyRule } from '../../lib/royalty';

  type Row = { orderId: string; paidAt: string | null; status: 'ready' | 'manual_check' | 'pending_data'; grossThbMinor: number; feeThbMinor: number;
    shippingThbMinor: number; baseMinor: number; royaltyMinor: number; lines: { flags: string[] }[] };
  type Draft = { productId: string; active: boolean; deduction: string; numerator: string; denominator: string; bonus: string; isNew: boolean };

  let { lang = 'en' } = $props<{ lang?: 'en' | 'th' }>();
  const copy = {
    en: {
      title: 'Royalty', unpaid: 'Unpaid royalty', empty: 'No unpaid royalty orders.', loading: 'Loading…', retry: 'Try again',
      order: 'Order', paid: 'Paid', gross: 'Stripe baht', fee: 'Stripe fee', shipping: 'Shipping', base: 'Base', royalty: 'Royalty', status: 'Status',
      ready: 'Ready', manual_check: 'Check manually (refund or cancellation)', pending_data: 'Waiting for Stripe data', negative: 'A line is below its deduction',
      selected: 'Selected to pay', note: 'Note (optional)', markPaid: 'Mark as paid', confirm: 'Confirm: recorded as transferred', cancel: 'Cancel', csv: 'Download CSV',
      noteHelp: 'Transfer this amount from your bank app first, then record it here.',
      rules: 'Royalty rules', rulesHelp: 'Per piece: (share of price − deduction) × rate + bonus. Amounts are in baht.',
      product: 'Product id (slug)', deduction: 'Deduction', numerator: 'Rate top', denominator: 'Rate bottom', bonus: 'Bonus', active: 'Active', save: 'Save', remove: 'Delete', add: 'Add rule',
      saved: 'Saved', recorded: 'Recorded', unavailable: 'Royalty data is unavailable. Try again.', invalidRule: 'Check the rule: amounts need up to 2 decimals, the rate must be between 0 and 1, and the id must be a slug.',
      amount_changed: 'The amount changed since you loaded this page (a rule or Stripe data moved). The list was reloaded; check the new total.',
      invalid_royalty_settlement: 'Select between 1 and 100 orders.',
      already_settled: 'One of these orders is already recorded. Reload the page.', order_not_ready: 'One of these orders is not ready. Reload the page.',
      deleteAsk: 'Delete this rule? Orders already recorded keep their own copy.',
    },
    th: {
      title: 'ค่าลิขสิทธิ์', unpaid: 'ค่าลิขสิทธิ์ที่ยังไม่ได้โอน', empty: 'ไม่มีออเดอร์ที่รอโอน', loading: 'กำลังโหลด…', retry: 'ลองอีกครั้ง',
      order: 'ออเดอร์', paid: 'วันที่ชำระ', gross: 'ยอดบาทจาก Stripe', fee: 'ค่าธรรมเนียม Stripe', shipping: 'ค่าส่ง', base: 'ฐานคำนวณ', royalty: 'ค่าลิขสิทธิ์', status: 'สถานะ',
      ready: 'พร้อมโอน', manual_check: 'ตรวจเอง (มีคืนเงินหรือยกเลิก)', pending_data: 'รอข้อมูลจาก Stripe', negative: 'มีรายการที่ต่ำกว่ายอดหัก',
      selected: 'ยอดที่เลือกจะโอน', note: 'หมายเหตุ (ไม่บังคับ)', markPaid: 'บันทึกว่าโอนแล้ว', confirm: 'ยืนยัน: บันทึกว่าโอนแล้ว', cancel: 'ยกเลิก', csv: 'ดาวน์โหลด CSV',
      noteHelp: 'โอนยอดนี้จากแอปธนาคารก่อน แล้วค่อยบันทึกที่นี่',
      rules: 'กฎคำนวณค่าลิขสิทธิ์', rulesHelp: 'ต่อชิ้น: (ส่วนของราคา − ยอดหัก) × สัดส่วน + ยอดบวกเพิ่ม หน่วยเป็นบาท',
      product: 'รหัสสินค้า (slug)', deduction: 'ยอดหัก', numerator: 'สัดส่วน (เศษ)', denominator: 'สัดส่วน (ส่วน)', bonus: 'ยอดบวกเพิ่ม', active: 'ใช้งาน', save: 'บันทึก', remove: 'ลบ', add: 'เพิ่มกฎ',
      saved: 'บันทึกแล้ว', recorded: 'บันทึกการโอนแล้ว', unavailable: 'โหลดข้อมูลไม่ได้ ลองอีกครั้ง', invalidRule: 'ตรวจกฎอีกครั้ง: จำนวนเงินทศนิยมไม่เกิน 2 ตำแหน่ง สัดส่วนต้องอยู่ระหว่าง 0 ถึง 1 และรหัสสินค้าเป็น slug',
      amount_changed: 'ยอดเปลี่ยนไปหลังจากโหลดหน้านี้ (กฎหรือข้อมูล Stripe เปลี่ยน) โหลดรายการใหม่แล้ว โปรดตรวจยอดรวมใหม่',
      invalid_royalty_settlement: 'เลือกได้ครั้งละ 1 ถึง 100 ออเดอร์',
      already_settled: 'มีออเดอร์ที่บันทึกไปแล้ว โหลดหน้าใหม่', order_not_ready: 'มีออเดอร์ที่ยังไม่พร้อม โหลดหน้าใหม่',
      deleteAsk: 'ลบกฎนี้ใช่ไหม? ออเดอร์ที่บันทึกไปแล้วยังเก็บสำเนากฎของตัวเองไว้',
    },
  } as const;
  const t = (key: keyof typeof copy.en) => copy[lang][key];

  let rows = $state<Row[]>([]), drafts = $state<Draft[]>([]), selected = $state<Record<string, boolean>>({});
  let loading = $state(true), failed = $state(false), message = $state(''), note = $state(''), confirming = $state(false), busy = $state(false);

  const selectedRows = $derived(rows.filter(row => row.status === 'ready' && selected[row.orderId]));
  const selectedTotal = $derived(selectedRows.reduce((sum, row) => sum + row.royaltyMinor, 0));
  const date = (value: string | null) => value ? new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Bangkok' }).format(new Date(value)) : '—';
  const toDraft = (rule: RoyaltyRule): Draft => ({ productId: rule.productId, active: rule.active, deduction: (rule.deductionMinor / 100).toFixed(2),
    numerator: String(rule.numerator), denominator: String(rule.denominator), bonus: (rule.bonusMinor / 100).toFixed(2), isNew: false });
  const say = (key: string) => (copy[lang] as Record<string, string>)[key] ?? t('unavailable');

  async function load() {
    loading = true; failed = false;
    try {
      const response = await fetch('/api/admin/royalty', { cache: 'no-store' });
      if (!response.ok) throw Error();
      const data = await response.json();
      rows = data.rows;
      selected = Object.fromEntries(pickReadyIds(rows).map(id => [id, true]));
      drafts = (data.rules as RoyaltyRule[]).map(toDraft);
    } catch { failed = true; } finally { loading = false; }
  }
  onMount(load);

  async function call(method: string, path: string, body: unknown) {
    const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: response.ok, data: await response.json().catch(() => ({})) as { error?: string } };
  }
  async function settle() {
    busy = true; message = '';
    try {
      const result = await call('POST', '/api/admin/royalty', { orderIds: selectedRows.map(row => row.orderId), note, expectedTotalMinor: selectedTotal });
      message = result.ok ? t('recorded') : say(result.data.error ?? '');
      if (result.ok) note = '';
      if (result.ok || result.data.error === 'amount_changed') await load();
    } finally { busy = false; confirming = false; }
  }
  function draftToRule(d: Draft) {
    const deductionMinor = bahtToMinor(d.deduction), bonusMinor = bahtToMinor(d.bonus), numerator = parseWholeNumber(d.numerator), denominator = parseWholeNumber(d.denominator);
    if (deductionMinor === null || bonusMinor === null || numerator === null || denominator === null) return null;
    return { productId: d.productId.trim(), active: d.active, deductionMinor, numerator, denominator, bonusMinor };
  }
  async function saveRule(d: Draft) {
    message = '';
    const rule = draftToRule(d);
    if (!rule) { message = t('invalidRule'); return; }
    const result = await call('PUT', '/api/admin/royalty-rules', rule);
    message = result.ok ? t('saved') : t('invalidRule');
    if (result.ok) await load();
  }
  async function removeRule(d: Draft) {
    if (d.isNew) { drafts = drafts.filter(x => x !== d); return; }
    if (!confirm(t('deleteAsk'))) return;
    const result = await call('DELETE', '/api/admin/royalty-rules', { productId: d.productId });
    message = result.ok ? t('saved') : t('unavailable');
    if (result.ok) await load();
  }
  const addRule = () => { drafts = [...drafts, { productId: '', active: true, deduction: '0.00', numerator: '13', denominator: '30', bonus: '0.00', isNew: true }]; };
</script>

<section class="space-y-10" aria-labelledby="royalty-title">
  <h1 id="royalty-title" class="font-serif text-4xl">{t('title')}</h1>
  {#if message}<p role="status" class="rounded-xl border border-white/10 p-3">{message}</p>{/if}

  <section class="space-y-4" aria-labelledby="unpaid-title">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 id="unpaid-title" class="font-serif text-2xl">{t('unpaid')}</h2>
      <a class="btn" href="/api/admin/royalty?format=csv">{t('csv')}</a>
    </div>
    {#if loading}<p role="status">{t('loading')}</p>
    {:else if failed}<p role="alert">{t('unavailable')}</p><button class="btn" onclick={load}>{t('retry')}</button>
    {:else if !rows.length}<p>{t('empty')}</p>
    {:else}
      <div class="overflow-x-auto">
        <table class="w-full text-left">
          <thead><tr><th class="p-2"><span class="sr-only">{t('selected')}</span></th><th class="p-2">{t('order')}</th><th class="p-2">{t('paid')}</th><th class="p-2 text-right">{t('gross')}</th><th class="p-2 text-right">{t('fee')}</th><th class="p-2 text-right">{t('shipping')}</th><th class="p-2 text-right">{t('base')}</th><th class="p-2 text-right">{t('royalty')}</th><th class="p-2">{t('status')}</th></tr></thead>
          <tbody>
            {#each rows as row (row.orderId)}
              <tr class="border-t border-white/10">
                <td class="p-2">{#if row.status === 'ready'}<input type="checkbox" bind:checked={selected[row.orderId]} aria-label={row.orderId.slice(0, 8)} />{/if}</td>
                <td class="p-2 font-mono">{row.orderId.slice(0, 8)}</td>
                <td class="p-2">{date(row.paidAt)}</td>
                <td class="p-2 text-right">{row.status === 'ready' ? formatBaht(row.grossThbMinor) : '—'}</td>
                <td class="p-2 text-right">{row.status === 'ready' ? formatBaht(row.feeThbMinor) : '—'}</td>
                <td class="p-2 text-right">{row.status === 'ready' ? formatBaht(row.shippingThbMinor) : '—'}</td>
                <td class="p-2 text-right">{row.status === 'ready' ? formatBaht(row.baseMinor) : '—'}</td>
                <td class="p-2 text-right font-medium">{row.status === 'ready' ? formatBaht(row.royaltyMinor) : '—'}</td>
                <td class="p-2">{t(row.status)}{#if row.lines.some(line => line.flags.includes('negative_line'))}<br /><span class="text-amber-200">{t('negative')}</span>{/if}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <div class="space-y-3 rounded-xl border border-white/10 p-4">
        <p>{t('selected')}: <strong>{formatBaht(selectedTotal)}</strong> THB ({selectedRows.length})</p>
        <p class="text-neutral-400">{t('noteHelp')}</p>
        <label class="block">{t('note')}<input class="input mt-1 w-full" maxlength="200" bind:value={note} /></label>
        {#if confirming}
          <div class="flex flex-wrap gap-3"><button class="btn btn-primary" disabled={busy} onclick={settle}>{t('confirm')}</button><button class="btn" disabled={busy} onclick={() => confirming = false}>{t('cancel')}</button></div>
        {:else}
          <button class="btn btn-primary" disabled={!selectedRows.length} onclick={() => confirming = true}>{t('markPaid')}</button>
        {/if}
      </div>
    {/if}
  </section>

  <section class="space-y-4" aria-labelledby="rules-title">
    <h2 id="rules-title" class="font-serif text-2xl">{t('rules')}</h2>
    <p class="text-neutral-400">{t('rulesHelp')}</p>
    <div class="space-y-3">
      {#each drafts as d, index (index)}
        <div class="grid items-end gap-3 rounded-xl border border-white/10 p-3 sm:grid-cols-3 lg:grid-cols-7">
          <label class="lg:col-span-2">{t('product')}<input class="input mt-1 w-full" bind:value={d.productId} readonly={!d.isNew} /></label>
          <label>{t('deduction')}<input class="input mt-1 w-full" inputmode="decimal" bind:value={d.deduction} /></label>
          <label>{t('numerator')}<input class="input mt-1 w-full" inputmode="numeric" bind:value={d.numerator} /></label>
          <label>{t('denominator')}<input class="input mt-1 w-full" inputmode="numeric" bind:value={d.denominator} /></label>
          <label>{t('bonus')}<input class="input mt-1 w-full" inputmode="decimal" bind:value={d.bonus} /></label>
          <label class="flex items-center gap-2"><input type="checkbox" bind:checked={d.active} />{t('active')}</label>
          <div class="flex gap-3 sm:col-span-3 lg:col-span-7"><button class="btn btn-primary" onclick={() => saveRule(d)}>{t('save')}</button><button class="btn" onclick={() => removeRule(d)}>{t('remove')}</button></div>
        </div>
      {/each}
    </div>
    <button class="btn" onclick={addRule}>{t('add')}</button>
  </section>
</section>
