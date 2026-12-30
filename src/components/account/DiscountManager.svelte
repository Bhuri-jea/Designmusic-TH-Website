<script lang="ts">
  import { onMount } from 'svelte';
  import BrandLoader from '../ui/BrandLoader.svelte';
  import { PERCENT_MAX, normalizeCode, validateDiscount, type DiscountRow } from '../../lib/discount';

  let { lang = 'en' } = $props<{ lang?: 'en' | 'th' }>();
  const say = (en: string, th: string) => lang === 'th' ? th : en;
  type Form = { id?: string; code: string; percent: number | null; maxOffBaht: number | null; scope: 'all' | 'some' | 'none'; forRepair: boolean; productSlugs: string[]; startsOn: string; endsOn: string; maxUses: number | null; oncePerCustomer: boolean; active: boolean };
  const blank = (): Form => ({ code: '', percent: 10, maxOffBaht: null, scope: 'all', forRepair: true, productSlugs: [], startsOn: '', endsOn: '', maxUses: null, oncePerCustomer: true, active: true });

  let codes = $state<DiscountRow[]>([]);
  let products = $state<{ slug: string; name: string }[]>([]);
  let form = $state<Form>(blank());
  let loading = $state(true), failed = $state(false), busy = $state(false), message = $state(''), removing = $state('');
  const STATE = { ok: say('Active', 'ใช้งานได้'), off: say('Off', 'ปิดอยู่'), not_started: say('Not started', 'ยังไม่เริ่ม'), expired: say('Expired', 'หมดอายุ'), used_up: say('Used up', 'ใช้ครบแล้ว') };
  const ERRORS: Record<string, string> = {
    discount_code_exists: say('This code already exists.', 'มีโค้ดนี้อยู่แล้ว'), discount_code_used: say('Customers have used this code, so it cannot be deleted. Turn it off instead.', 'มีลูกค้าใช้โค้ดนี้แล้ว จึงลบไม่ได้ ให้ปิดใช้งานแทน'),
    invalid_discount: say(`Check the form: the code is 3–20 English letters or numbers, the discount is 1–${PERCENT_MAX}%, and the end date is not before the start date.`, `ตรวจข้อมูล: โค้ดเป็นตัวอักษรอังกฤษหรือตัวเลข 3–20 ตัว ส่วนลด 1–${PERCENT_MAX}% และวันสิ้นสุดต้องไม่ก่อนวันเริ่ม`),
  };
  const day = (value: string) => new Intl.DateTimeFormat(lang === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z'));

  async function call(method: string, body?: unknown) {
    const response = await fetch('/api/admin/discounts', { method, cache: 'no-store', headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? 'unavailable');
    return data;
  }
  async function load() {
    loading = true; failed = false;
    try { codes = (await call('GET')).codes; } catch { failed = true; }
    loading = false;
  }
  onMount(() => {
    void load();
    void fetch('/api/catalog?locale=' + lang, { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject()).then(data => { products = data.products.map((p: { slug: string; name: string }) => ({ slug: p.slug, name: p.name })); }).catch(() => {});
  });
  async function run(action: () => Promise<void>) {
    if (busy) return;
    busy = true; message = '';
    try { await action(); } catch (error) { message = ERRORS[(error as Error).message] ?? say('Something went wrong. Please try again.', 'เกิดข้อผิดพลาด กรุณาลองอีกครั้ง'); }
    busy = false;
  }
  const payload = (f: Form) => ({ ...(f.id ? { id: f.id } : {}), code: normalizeCode(f.code) ?? f.code, percent: f.percent, maxOffBaht: f.maxOffBaht || null, productSlugs: f.scope === 'some' ? [...f.productSlugs] : null, forProducts: f.scope !== 'none', forRepair: f.scope === 'none' || f.forRepair, startsOn: f.startsOn || null, endsOn: f.endsOn || null, maxUses: f.maxUses || null, oncePerCustomer: f.oncePerCustomer, active: f.active });
  const toForm = (row: DiscountRow): Form => ({ id: row.id, code: row.code, percent: row.percent, maxOffBaht: row.maxOffBaht, scope: !row.forProducts ? 'none' : row.productSlugs ? 'some' : 'all', forRepair: row.forRepair, productSlugs: [...(row.productSlugs ?? [])], startsOn: row.startsOn ?? '', endsOn: row.endsOn ?? '', maxUses: row.maxUses, oncePerCustomer: row.oncePerCustomer, active: row.active });
  const save = (event: SubmitEvent) => { event.preventDefault(); return run(async () => {
    const body = payload(form);
    if (!validateDiscount(body)) throw new Error('invalid_discount');
    await call('PUT', body);
    form = blank(); message = say('Saved.', 'บันทึกแล้ว'); await load();
  }); };
  const toggle = (row: DiscountRow) => run(async () => { await call('PUT', payload({ ...toForm(row), active: !row.active })); await load(); });
  const remove = (row: DiscountRow) => run(async () => { try { await call('DELETE', { id: row.id }); } finally { removing = ''; } if (form.id === row.id) form = blank(); await load(); });
  const pick = (slug: string) => { form.productSlugs = form.productSlugs.includes(slug) ? form.productSlugs.filter(s => s !== slug) : [...form.productSlugs, slug]; };
</script>

<section class="space-y-10" aria-labelledby="discount-title">
  <div><h1 id="discount-title" class="font-serif text-4xl">{say('Discount codes', 'โค้ดส่วนลด')}</h1>
    <p class="mt-2 text-neutral-400">{say('Customers sign in, then type the code in the cart or on a repair bill. It lowers product and repair prices, not shipping. Revenue share and sales reports use the price actually paid.', 'ลูกค้าต้องเข้าสู่ระบบก่อน แล้วใส่โค้ดในตะกร้าหรือในใบแจ้งค่าซ่อม ส่วนลดหักจากราคาสินค้าหรือค่าซ่อม ไม่รวมค่าส่ง ส่วนแบ่งและรายงานยอดขายคิดจากราคาที่จ่ายจริง')}</p></div>

  <form class="space-y-4 rounded-2xl border border-white/10 p-5" onsubmit={save}>
    <h2 class="font-serif text-2xl">{form.id ? say('Edit code', 'แก้ไขโค้ด') : say('New code', 'สร้างโค้ดใหม่')}</h2>
    <div class="grid gap-4 md:grid-cols-2">
      <label>{say('Code (for example SAVE10)', 'โค้ด (เช่น SAVE10)')}<input class="input mt-1 block w-full" style="text-transform:uppercase" maxlength="20" autocomplete="off" required bind:value={form.code} /></label>
      <label>{say('Discount (%)', 'ส่วนลด (%)')}<input class="input mt-1 block w-full" type="number" min="1" max={PERCENT_MAX} step="1" required bind:value={form.percent} /></label>
      <label>{say('Maximum saving per order, in baht (empty = no maximum)', 'ลดสูงสุดต่อคำสั่งซื้อ เป็นบาท (เว้นว่าง = ไม่จำกัด)')}<input class="input mt-1 block w-full" type="number" min="1" step="1" placeholder="200" bind:value={form.maxOffBaht} /><span class="text-sm text-neutral-400">{say('Changed to dollars or yen with the rate of the day.', 'แปลงเป็นดอลลาร์หรือเยนตามอัตราของวันนั้นให้อัตโนมัติ')}</span></label>
      <label>{say('First day (optional)', 'วันเริ่ม (ไม่บังคับ)')}<input class="input mt-1 block w-full" type="date" bind:value={form.startsOn} /></label>
      <label>{say('Last day, Bangkok time (optional)', 'วันสุดท้าย เวลาไทย (ไม่บังคับ)')}<input class="input mt-1 block w-full" type="date" bind:value={form.endsOn} /></label>
      <label>{say('Total uses allowed (empty = no limit)', 'จำนวนครั้งที่ใช้ได้ทั้งหมด (เว้นว่าง = ไม่จำกัด)')}<input class="input mt-1 block w-full" type="number" min="1" step="1" bind:value={form.maxUses} /></label>
      <label>{say('Applies to', 'ใช้กับ')}<select class="input mt-1 block w-full" bind:value={form.scope}><option value="all">{say('All products', 'สินค้าทุกชิ้น')}</option><option value="some">{say('Chosen products only', 'เฉพาะสินค้าที่เลือก')}</option><option value="none">{say('Repair bills only', 'เฉพาะค่าซ่อม')}</option></select></label>
    </div>
    {#if form.scope !== 'none'}<label class="flex items-center gap-2"><input type="checkbox" bind:checked={form.forRepair} />{say('Also works on repair bills', 'ใช้กับใบแจ้งค่าซ่อมได้ด้วย')}</label>{/if}
    {#if form.scope === 'some'}<fieldset class="flex flex-wrap gap-x-5 gap-y-2"><legend class="mb-2">{say('Products', 'สินค้า')}</legend>{#each products as product (product.slug)}<label class="flex items-center gap-2"><input type="checkbox" checked={form.productSlugs.includes(product.slug)} onchange={() => pick(product.slug)} />{product.name}</label>{/each}</fieldset>{/if}
    <label class="flex items-center gap-2"><input type="checkbox" bind:checked={form.oncePerCustomer} />{say('Each customer can use it once', 'ลูกค้าแต่ละคนใช้ได้ครั้งเดียว')}</label>
    <label class="flex items-center gap-2"><input type="checkbox" bind:checked={form.active} />{say('Active', 'เปิดใช้งาน')}</label>
    <div class="flex flex-wrap gap-3"><button class="btn btn-primary" disabled={busy}>{say('Save code', 'บันทึกโค้ด')}</button>{#if form.id}<button type="button" class="btn" onclick={() => (form = blank())}>{say('Cancel', 'ยกเลิก')}</button>{/if}</div>
    {#if message}<p role="status">{message}</p>{/if}
  </form>

  <section class="space-y-3" aria-labelledby="codes-title"><h2 id="codes-title" class="font-serif text-2xl">{say('Your codes', 'โค้ดทั้งหมด')}</h2>
    {#if loading && !codes.length}<BrandLoader label={say('Loading…', 'กำลังโหลด…')} />
    {:else if failed}<p role="alert">{say('Codes could not be loaded.', 'โหลดโค้ดไม่สำเร็จ')}</p><button class="btn" onclick={load}>{say('Try again', 'ลองอีกครั้ง')}</button>
    {:else if !codes.length}<p class="text-neutral-400">{say('No codes yet.', 'ยังไม่มีโค้ด')}</p>{/if}
    {#each codes as row (row.id)}
      <article class="space-y-2 rounded-2xl border border-white/10 p-4">
        <div class="flex flex-wrap items-center justify-between gap-2"><strong class="text-xl">{row.code} · {row.percent}%{row.maxOffBaht ? ` · ${say('up to', 'สูงสุด')} ฿${row.maxOffBaht.toLocaleString('en-US')}` : ''}</strong><span class="badge">{STATE[row.state]}</span></div>
        <p class="text-neutral-400">{say('Used', 'ใช้แล้ว')} {row.uses}{row.maxUses ? ` / ${row.maxUses}` : ''} · {!row.forProducts ? say('Repair bills only', 'เฉพาะค่าซ่อม') : row.productSlugs ? row.productSlugs.map(slug => products.find(p => p.slug === slug)?.name ?? slug).join(', ') : say('All products', 'สินค้าทุกชิ้น')}{row.forProducts && row.forRepair ? ` + ${say('repairs', 'ค่าซ่อม')}` : ''}{row.startsOn ? ` · ${say('from', 'ตั้งแต่')} ${day(row.startsOn)}` : ''}{row.endsOn ? ` · ${say('until', 'ถึง')} ${day(row.endsOn)}` : ''}{row.oncePerCustomer ? ` · ${say('once per customer', 'คนละครั้ง')}` : ''}</p>
        <div class="flex flex-wrap gap-2">
          <button class="btn" disabled={busy} onclick={() => { form = toForm(row); message = ''; document.getElementById('discount-title')?.scrollIntoView(); }}>{say('Edit', 'แก้ไข')}</button>
          <button class="btn" disabled={busy} onclick={() => toggle(row)}>{row.active ? say('Turn off', 'ปิดใช้งาน') : say('Turn on', 'เปิดใช้งาน')}</button>
          {#if removing === row.id}<button class="btn danger" disabled={busy} onclick={() => remove(row)}>{say('Confirm delete', 'ยืนยันการลบ')}</button><button class="btn" onclick={() => (removing = '')}>{say('Back', 'กลับ')}</button>
          {:else}<button class="btn" disabled={busy} onclick={() => (removing = row.id)}>{say('Delete', 'ลบ')}</button>{/if}
        </div>
      </article>
    {/each}
  </section>
</section>
