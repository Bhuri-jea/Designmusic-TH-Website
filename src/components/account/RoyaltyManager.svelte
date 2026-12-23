<script lang="ts">
 import BrandLoader from '../ui/BrandLoader.svelte';
  import { onMount } from 'svelte';
  import { formatBaht, pickReadyIds, validateRule, type Payee, type ShareRule } from '../../lib/royalty';
  import { compileFormula, FORMULA_VARIABLES } from '../../lib/share-formula';

  type Row = { orderId: string; paidAt: string | null; status: 'ready' | 'manual_check' | 'pending_data'; grossThbMinor: number; feeThbMinor: number;
    shippingThbMinor: number; baseMinor: number; royaltyMinor: number; lines: { flags: string[] }[] };
  type Draft = { productId: string; active: boolean; formula: string; isNew: boolean };

  let { lang = 'en' } = $props<{ lang?: 'en' | 'th' }>();
  const copy = {
    en: {
      title: 'Revenue share', person: 'Person', people: 'People who receive a share', peopleHelp: 'Pick a person to see what is owed to them and to edit their formulas. Each person is paid separately.',
      addPerson: 'Add person', newPerson: 'Name of the new person', personName: 'Name', personActive: 'Active', savePerson: 'Save person', removePerson: 'Delete person',
      removePersonAsk: 'Delete this person and all of their formulas? This cannot be undone.',
      payee_has_history: 'This person has already been paid, so they cannot be deleted. Turn off "Active" instead.',
      unpaid: 'Not yet transferred', empty: 'Nothing to transfer to this person.', loading: 'Loading…', retry: 'Try again', noPeople: 'No people yet. Add the first one above.',
      order: 'Order', paid: 'Paid', gross: 'Stripe baht', fee: 'Stripe fee', shipping: 'Shipping', base: 'Base', royalty: 'Share', status: 'Status',
      ready: 'Ready', manual_check: 'Check manually (refund, cancellation or a formula that cannot be worked out)', pending_data: 'Waiting for Stripe data', negative: 'A formula came out below zero (paid as 0)',
      selected: 'Selected to pay', note: 'Note (optional)', markPaid: 'Mark as paid', confirm: 'Confirm: recorded as transferred', cancel: 'Cancel', csv: 'Download CSV',
      noteHelp: 'Transfer this amount from your bank app first, then record it here. Do not store bank account numbers on this site.',
      rules: 'Formulas', rulesHelp: 'One formula per product for this person. It is worked out for each line of an order and gives the amount in baht for that line.',
      product: 'Product id (slug)', formula: 'Formula', active: 'Active', save: 'Save', remove: 'Delete', add: 'Add formula',
      helpTitle: 'How to write a formula',
      helpVars: 'Values you can use (all in baht except qty):',
      v_share: 'share = this line\'s part of the money after the Stripe fee and shipping',
      v_qty: 'qty = number of pieces on this line',
      v_base: 'base = the whole order after the Stripe fee and shipping',
      v_fee: 'fee = Stripe fee of the order', v_shipping: 'shipping = shipping of the order', v_gross: 'gross = what Stripe received in baht',
      helpOps: 'You can use + − × ÷ ( ) and these functions: max(a, b), min(a, b), round(x), floor(x), ceil(x), abs(x). Write × as * and ÷ as /.',
      helpEx: 'Example: max(0, (share - 1500 * qty) * 13 / 30) + 400 * qty means: take the share, deduct 1,500 per piece, pay 13/30 of what is left (never below 0), then add 400 per piece.',
      helpEx2: 'Example: share * 0.05 means 5% of the line\'s share.',
      tryIt: 'Try it', trySharePrice: 'Share of one line (baht)', tryQty: 'Pieces', tryResult: 'Result',
      saved: 'Saved', recorded: 'Recorded', unavailable: 'Share data is unavailable. Try again.',
      invalidRule: 'Check the formula: use only the values and functions listed above, and the product id must be a slug.',
      invalidPerson: 'Enter a name (up to 80 characters).',
      amount_changed: 'The amount changed since you loaded this page (a formula or Stripe data moved). The list was reloaded; check the new total.',
      invalid_royalty_settlement: 'Select between 1 and 100 orders.',
      already_settled: 'One of these orders is already recorded for this person. Reload the page.', order_not_ready: 'One of these orders is not ready. Reload the page.',
      deleteAsk: 'Delete this formula? Orders already recorded keep their own copy.',
      empty_f: 'Type a formula.', too_long: 'The formula is too long (300 characters at most).', syntax: 'The formula is not written correctly.', unknown_name: 'The formula uses a name that does not exist.', nonfinite: 'The formula cannot be worked out (for example dividing by zero).',
    },
    th: {
      title: 'ส่วนแบ่ง', person: 'ผู้รับส่วนแบ่ง', people: 'ผู้รับส่วนแบ่ง', peopleHelp: 'เลือกชื่อเพื่อดูยอดที่ต้องโอนและแก้สูตรของคนนั้น แต่ละคนโอนแยกกัน',
      addPerson: 'เพิ่มคน', newPerson: 'ชื่อคนใหม่', personName: 'ชื่อ', personActive: 'ใช้งาน', savePerson: 'บันทึกชื่อ', removePerson: 'ลบคนนี้',
      removePersonAsk: 'ลบคนนี้และสูตรทั้งหมดของเขาใช่ไหม? ย้อนกลับไม่ได้',
      payee_has_history: 'คนนี้เคยบันทึกการโอนไปแล้ว จึงลบไม่ได้ ให้ปิด "ใช้งาน" แทน',
      unpaid: 'ยังไม่ได้โอน', empty: 'ไม่มียอดที่ต้องโอนให้คนนี้', loading: 'กำลังโหลด…', retry: 'ลองอีกครั้ง', noPeople: 'ยังไม่มีผู้รับส่วนแบ่ง เพิ่มคนแรกด้านบน',
      order: 'ออเดอร์', paid: 'วันที่ชำระ', gross: 'ยอดบาทจาก Stripe', fee: 'ค่าธรรมเนียม Stripe', shipping: 'ค่าส่ง', base: 'ฐานคำนวณ', royalty: 'ส่วนแบ่ง', status: 'สถานะ',
      ready: 'พร้อมโอน', manual_check: 'ตรวจเอง (มีคืนเงิน ยกเลิก หรือสูตรคำนวณไม่ได้)', pending_data: 'รอข้อมูลจาก Stripe', negative: 'สูตรได้ผลติดลบ (จ่าย 0)',
      selected: 'ยอดที่เลือกจะโอน', note: 'หมายเหตุ (ไม่บังคับ)', markPaid: 'บันทึกว่าโอนแล้ว', confirm: 'ยืนยัน: บันทึกว่าโอนแล้ว', cancel: 'ยกเลิก', csv: 'ดาวน์โหลด CSV',
      noteHelp: 'โอนยอดนี้จากแอปธนาคารก่อน แล้วค่อยบันทึกที่นี่ ห้ามเก็บเลขบัญชีธนาคารไว้ในเว็บ',
      rules: 'สูตรคำนวณ', rulesHelp: 'หนึ่งสินค้าต่อหนึ่งสูตรของคนนี้ ระบบคำนวณทีละรายการสินค้าในออเดอร์ และสูตรให้ผลเป็นเงินบาทของรายการนั้น',
      product: 'รหัสสินค้า (slug)', formula: 'สูตร', active: 'ใช้งาน', save: 'บันทึก', remove: 'ลบ', add: 'เพิ่มสูตร',
      helpTitle: 'วิธีเขียนสูตร',
      helpVars: 'ค่าที่ใช้ได้ (เป็นบาททั้งหมด ยกเว้น qty):',
      v_share: 'share = ส่วนของเงินในรายการนี้ หลังหักค่าธรรมเนียม Stripe และค่าส่งแล้ว',
      v_qty: 'qty = จำนวนชิ้นในรายการนี้',
      v_base: 'base = เงินทั้งออเดอร์ หลังหักค่าธรรมเนียม Stripe และค่าส่ง',
      v_fee: 'fee = ค่าธรรมเนียม Stripe ของออเดอร์', v_shipping: 'shipping = ค่าส่งของออเดอร์', v_gross: 'gross = เงินที่ Stripe ได้รับเป็นบาท',
      helpOps: 'ใช้ได้ + − × ÷ ( ) และฟังก์ชัน max(a, b), min(a, b), round(x), floor(x), ceil(x), abs(x) พิมพ์ × เป็น * และ ÷ เป็น /',
      helpEx: 'ตัวอย่าง: max(0, (share - 1500 * qty) * 13 / 30) + 400 * qty แปลว่า เอา share หักชิ้นละ 1,500 แล้วจ่าย 13/30 ของที่เหลือ (ไม่ต่ำกว่า 0) แล้วบวกเพิ่มชิ้นละ 400',
      helpEx2: 'ตัวอย่าง: share * 0.05 แปลว่า 5% ของ share ของรายการนั้น',
      tryIt: 'ลองคำนวณ', trySharePrice: 'share ของ 1 รายการ (บาท)', tryQty: 'จำนวนชิ้น', tryResult: 'ผลลัพธ์',
      saved: 'บันทึกแล้ว', recorded: 'บันทึกการโอนแล้ว', unavailable: 'โหลดข้อมูลไม่ได้ ลองอีกครั้ง',
      invalidRule: 'ตรวจสูตรอีกครั้ง: ใช้ได้เฉพาะค่าและฟังก์ชันที่ระบุไว้ และรหัสสินค้าต้องเป็น slug',
      invalidPerson: 'ใส่ชื่อ (ไม่เกิน 80 ตัวอักษร)',
      amount_changed: 'ยอดเปลี่ยนไปหลังจากโหลดหน้านี้ (สูตรหรือข้อมูล Stripe เปลี่ยน) โหลดรายการใหม่แล้ว โปรดตรวจยอดรวมใหม่',
      invalid_royalty_settlement: 'เลือกได้ครั้งละ 1 ถึง 100 ออเดอร์',
      already_settled: 'มีออเดอร์ที่บันทึกโอนให้คนนี้ไปแล้ว โหลดหน้าใหม่', order_not_ready: 'มีออเดอร์ที่ยังไม่พร้อม โหลดหน้าใหม่',
      deleteAsk: 'ลบสูตรนี้ใช่ไหม? ออเดอร์ที่บันทึกไปแล้วยังเก็บสำเนาสูตรของตัวเองไว้',
      empty_f: 'พิมพ์สูตร', too_long: 'สูตรยาวเกินไป (ไม่เกิน 300 ตัวอักษร)', syntax: 'เขียนสูตรไม่ถูกต้อง', unknown_name: 'สูตรใช้ชื่อที่ไม่มีอยู่', nonfinite: 'สูตรคำนวณไม่ได้ (เช่น หารด้วยศูนย์)',
    },
  } as const;
  const t = (key: keyof typeof copy.en) => copy[lang][key];

  let payees = $state<Payee[]>([]), allRules = $state<ShareRule[]>([]), payeeId = $state('');
  let rows = $state<Row[]>([]), drafts = $state<Draft[]>([]), selected = $state<Record<string, boolean>>({});
  let loading = $state(true), failed = $state(false), message = $state(''), note = $state(''), confirming = $state(false), busy = $state(false);
  let personName = $state(''), personActive = $state(true), newPerson = $state('');
  let tryShare = $state('10000'), tryQty = $state('1');

  const selectedRows = $derived(rows.filter(row => row.status === 'ready' && selected[row.orderId]));
  const selectedTotal = $derived(selectedRows.reduce((sum, row) => sum + row.royaltyMinor, 0));
  const current = $derived(payees.find(p => p.id === payeeId));
  const date = (value: string | null) => value ? new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Bangkok' }).format(new Date(value)) : '—';
  const say = (key: string) => (copy[lang] as Record<string, string>)[key] ?? t('unavailable');

  function formulaProblem(formula: string): string {
    const compiled = compileFormula(formula);
    if (!compiled.ok) return say(compiled.error === 'empty' ? 'empty_f' : compiled.error);
    return Number.isFinite(compiled.run({ share: 10_000, qty: 1, base: 10_000, fee: 300, shipping: 0, gross: 10_300 })) ? '' : t('nonfinite');
  }
  function tryResult(formula: string): string {
    const compiled = compileFormula(formula), share = Number(tryShare.replace(/,/g, '')), qty = Number(tryQty);
    if (!compiled.ok || !Number.isFinite(share) || !Number.isFinite(qty)) return '—';
    const value = compiled.run({ share, qty, base: share, fee: 0, shipping: 0, gross: share });
    return Number.isFinite(value) ? formatBaht(Math.round(Math.max(0, value) * 100)) : '—';
  }

  function showPerson() {
    const person = payees.find(p => p.id === payeeId);
    personName = person?.name ?? ''; personActive = person?.active ?? true;
    drafts = allRules.filter(rule => rule.payeeId === payeeId).map(rule => ({ productId: rule.productId, active: rule.active, formula: rule.formula, isNew: false }));
  }
  async function loadReport() {
    rows = []; selected = {};
    if (!payeeId) return;
    const response = await fetch(`/api/admin/royalty?payee=${encodeURIComponent(payeeId)}`, { cache: 'no-store' });
    if (!response.ok) throw Error();
    rows = (await response.json()).rows;
    selected = Object.fromEntries(pickReadyIds(rows).map(id => [id, true]));
  }
  async function load(pick?: string) {
    loading = true; failed = false; confirming = false;
    try {
      const response = await fetch('/api/admin/royalty-rules', { cache: 'no-store' });
      if (!response.ok) throw Error();
      const data = await response.json();
      payees = data.payees; allRules = data.rules;
      const wanted = pick ?? payeeId;
      payeeId = payees.some(p => p.id === wanted) ? wanted : (payees.find(p => p.active) ?? payees[0])?.id ?? '';
      showPerson();
      await loadReport();
    } catch { failed = true; } finally { loading = false; }
  }
  onMount(() => load());
  async function choose(id: string) { message = ''; await load(id); }

  async function call(method: string, path: string, body: unknown) {
    const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: response.ok, data: await response.json().catch(() => ({})) as { error?: string; id?: string } };
  }
  async function settle() {
    busy = true; message = '';
    try {
      const result = await call('POST', '/api/admin/royalty', { payeeId, orderIds: selectedRows.map(row => row.orderId), note, expectedTotalMinor: selectedTotal });
      message = result.ok ? t('recorded') : say(result.data.error ?? '');
      if (result.ok) note = '';
      if (result.ok || result.data.error === 'amount_changed') await load();
    } finally { busy = false; confirming = false; }
  }

  async function addPerson() {
    message = '';
    const name = newPerson.trim();
    if (!name || name.length > 80) { message = t('invalidPerson'); return; }
    const result = await call('PUT', '/api/admin/royalty-payees', { name, active: true });
    if (!result.ok) { message = t('invalidPerson'); return; }
    newPerson = ''; message = t('saved');
    await load(result.data.id);
  }
  async function savePerson() {
    message = '';
    const name = personName.trim();
    if (!name || name.length > 80) { message = t('invalidPerson'); return; }
    const result = await call('PUT', '/api/admin/royalty-payees', { id: payeeId, name, active: personActive });
    message = result.ok ? t('saved') : t('invalidPerson');
    if (result.ok) await load();
  }
  async function removePerson() {
    message = '';
    if (!confirm(t('removePersonAsk'))) return;
    const result = await call('DELETE', '/api/admin/royalty-payees', { id: payeeId });
    message = result.ok ? t('saved') : say(result.data.error ?? '');
    if (result.ok) await load('');
  }

  async function saveRule(d: Draft) {
    message = '';
    const rule = validateRule({ payeeId, productId: d.productId.trim(), active: d.active, formula: d.formula });
    if (!rule) { message = formulaProblem(d.formula) || t('invalidRule'); return; }
    const result = await call('PUT', '/api/admin/royalty-rules', rule);
    message = result.ok ? t('saved') : t('invalidRule');
    if (result.ok) await load();
  }
  async function removeRule(d: Draft) {
    if (d.isNew) { drafts = drafts.filter(x => x !== d); return; }
    if (!confirm(t('deleteAsk'))) return;
    const result = await call('DELETE', '/api/admin/royalty-rules', { payeeId, productId: d.productId });
    message = result.ok ? t('saved') : t('unavailable');
    if (result.ok) await load();
  }
  const addRule = () => { drafts = [...drafts, { productId: '', active: true, formula: 'share * 0.1', isNew: true }]; };
</script>

<section class="space-y-10" aria-labelledby="royalty-title">
  <h1 id="royalty-title" class="font-serif text-4xl">{t('title')}</h1>
  {#if message}<p role="status" class="rounded-xl border border-white/10 p-3">{message}</p>{/if}

  <section class="space-y-4" aria-labelledby="people-title">
    <h2 id="people-title" class="font-serif text-2xl">{t('people')}</h2>
    <p class="text-neutral-400">{t('peopleHelp')}</p>
    {#if loading && !payees.length}<BrandLoader label={t('loading')} />
    {:else if failed}<p role="alert">{t('unavailable')}</p><button class="btn" onclick={() => load()}>{t('retry')}</button>
    {:else}
      <div class="flex flex-wrap gap-2" role="tablist" aria-label={t('people')}>
        {#each payees as person (person.id)}
          <button class="btn" class:btn-primary={person.id === payeeId} role="tab" aria-selected={person.id === payeeId} onclick={() => choose(person.id)}>{person.name}{person.active ? '' : ' (off)'}</button>
        {/each}
      </div>
      {#if !payees.length}<p>{t('noPeople')}</p>{/if}
      <div class="flex flex-wrap items-end gap-3">
        <label>{t('newPerson')}<input class="input mt-1 block" maxlength="80" bind:value={newPerson} onkeydown={(e) => e.key === 'Enter' && addPerson()} /></label>
        <button class="btn" onclick={addPerson}>{t('addPerson')}</button>
      </div>
      {#if current}
        <div class="flex flex-wrap items-end gap-3 rounded-xl border border-white/10 p-3">
          <label>{t('personName')}<input class="input mt-1 block" maxlength="80" bind:value={personName} /></label>
          <label class="flex items-center gap-2"><input type="checkbox" bind:checked={personActive} />{t('personActive')}</label>
          <button class="btn btn-primary" onclick={savePerson}>{t('savePerson')}</button>
          <button class="btn" onclick={removePerson}>{t('removePerson')}</button>
        </div>
      {/if}
    {/if}
  </section>

  {#if current && !failed}
  <section class="space-y-4" aria-labelledby="unpaid-title">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 id="unpaid-title" class="font-serif text-2xl">{t('unpaid')}: {current.name}</h2>
      <a class="btn" href={`/api/admin/royalty?payee=${encodeURIComponent(payeeId)}&format=csv`}>{t('csv')}</a>
    </div>
    {#if loading}<BrandLoader label={t('loading')} />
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
        <p>{current.name} · {t('selected')}: <strong>{formatBaht(selectedTotal)}</strong> THB ({selectedRows.length})</p>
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
    <h2 id="rules-title" class="font-serif text-2xl">{t('rules')}: {current.name}</h2>
    <p class="text-neutral-400">{t('rulesHelp')}</p>
    <details class="rounded-xl border border-white/10 p-3">
      <summary class="cursor-pointer">{t('helpTitle')}</summary>
      <div class="mt-3 space-y-2 text-neutral-300">
        <p>{t('helpVars')}</p>
        <ul class="list-disc pl-6">
          {#each FORMULA_VARIABLES as name (name)}<li class="font-mono">{say('v_' + name)}</li>{/each}
        </ul>
        <p>{t('helpOps')}</p>
        <p class="font-mono">{t('helpEx')}</p>
        <p class="font-mono">{t('helpEx2')}</p>
        <div class="flex flex-wrap gap-3">
          <label>{t('trySharePrice')}<input class="input mt-1 block" inputmode="decimal" bind:value={tryShare} /></label>
          <label>{t('tryQty')}<input class="input mt-1 block" inputmode="numeric" bind:value={tryQty} /></label>
        </div>
      </div>
    </details>
    <div class="space-y-3">
      {#each drafts as d, index (index)}
        <div class="grid items-start gap-3 rounded-xl border border-white/10 p-3 sm:grid-cols-3 lg:grid-cols-6">
          <label class="lg:col-span-1">{t('product')}<input class="input mt-1 w-full" bind:value={d.productId} readonly={!d.isNew} /></label>
          <label class="sm:col-span-2 lg:col-span-4">{t('formula')}<input class="input mt-1 w-full font-mono" spellcheck="false" autocomplete="off" maxlength="300" bind:value={d.formula} />
            {#if formulaProblem(d.formula)}<span class="block text-amber-200" role="alert">{formulaProblem(d.formula)}</span>
            {:else}<span class="block text-neutral-400">{t('tryIt')}: share {tryShare}, {tryQty} → {t('tryResult')} {tryResult(d.formula)} THB</span>{/if}
          </label>
          <label class="flex items-center gap-2 pt-7"><input type="checkbox" bind:checked={d.active} />{t('active')}</label>
          <div class="flex gap-3 sm:col-span-3 lg:col-span-6"><button class="btn btn-primary" onclick={() => saveRule(d)}>{t('save')}</button><button class="btn" onclick={() => removeRule(d)}>{t('remove')}</button></div>
        </div>
      {/each}
    </div>
    <button class="btn" onclick={addRule}>{t('add')}</button>
  </section>
  {/if}
</section>
