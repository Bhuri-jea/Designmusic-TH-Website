<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import BrandLoader from '../ui/BrandLoader.svelte';
  import { LABEL_MAX, MAX_BLOCKS, MAX_PRODUCTS, TEXT_MAX, THEMES, TITLE_MAX, designProblems, productCards, renderDesign, type Block, type BlockType, type Design, type ProductCard } from '../../lib/email-design';
  import { emptyBlock } from '../../lib/email-templates';
  import { shrinkForEmail } from '../../lib/shrink-image';
  import type { DiscountRow } from '../../lib/discount';
  import type { Locale } from '../../lib/catalog';

  let { lang = 'en', design = $bindable(), subject = '', locale = 'en', showProblems = false } = $props<{ lang?: 'en' | 'th'; design: Design; subject?: string; locale?: Locale; showProblems?: boolean }>();
  const say = (en: string, th: string) => lang === 'th' ? th : en;

  const TYPES: { type: BlockType; name: string; icon: string }[] = [
    { type: 'hero', name: say('Big banner', 'แบนเนอร์ใหญ่'), icon: '▣' },
    { type: 'products', name: say('Products', 'สินค้า'), icon: '▦' },
    { type: 'offer', name: say('Offer strip', 'แถบโปรโมชัน'), icon: '★' },
    { type: 'story', name: say('Picture and text', 'รูปคู่ข้อความ'), icon: '◧' },
    { type: 'image', name: say('Picture', 'รูปภาพ'), icon: '▢' },
    { type: 'text', name: say('Text', 'ข้อความ'), icon: '¶' },
    { type: 'button', name: say('Button', 'ปุ่ม'), icon: '⬭' },
  ];
  const typeName = (type: BlockType) => TYPES.find(item => item.type === type)!.name;
  const THEME_LOOK = {
    classic: { name: say('Classic', 'คลาสสิก'), colors: ['#171a1b', '#faf6ec', '#c2aa6a'] }, sale: { name: say('Sale red', 'แดงเซล'), colors: ['#c3122f', '#fff1ed', '#1d1d1f'] },
    night: { name: say('Night', 'กลางคืน'), colors: ['#271d25', '#d8ba78', '#f5f1e8'] }, fresh: { name: say('Fresh green', 'เขียวสดใส'), colors: ['#1f6f5c', '#dcebe3', '#ffffff'] },
  } as const;
  const PROBLEMS = {
    title: say('Add a headline.', 'ใส่หัวข้อ'), text: say('Write something in this block.', 'ใส่ข้อความในบล็อกนี้'), image: say('Choose a picture.', 'เลือกรูปภาพ'),
    link: say('Choose where the click goes (web addresses must start with https://).', 'เลือกหน้าที่จะเปิดเมื่อกด (ที่อยู่เว็บต้องขึ้นต้นด้วย https://)'), label: say('Write the words on the button.', 'ใส่ข้อความบนปุ่ม'),
    code: say('Choose a code from the list.', 'เลือกโค้ดจากรายการ'),
    products: say('Choose at least one product.', 'เลือกสินค้าอย่างน้อย 1 รายการ'), long: say('This text is too long.', 'ข้อความยาวเกินไป'),
  };
  const PAGES: [string, string][] = [['/product', say('All products', 'หน้าสินค้าทั้งหมด')], ['/repair-services', say('Repair services', 'หน้าบริการซ่อม')], ['/booking', say('Book a repair', 'หน้าจองคิวซ่อม')], ['/', say('Home page', 'หน้าแรก')]];

  type CatalogImage = { url: string };
  let catalog = $state<Partial<Record<Locale, ProductCard[]>>>({});
  let codes = $state<DiscountRow[]>([]);
  let pictures = $state<string[]>([]);
  let catalogFailed = $state(false);
  let uploading = $state<number | null>(null);
  let uploadError = $state<number | null>(null);
  let phone = $state(false);
  let viewLocale = $state<Locale>('en');
  let frame = $state<HTMLIFrameElement | null>(null);
  let frameReady = $state(false);
  let origin = $state('https://designmusic-th.com');
  const cards = $derived(catalog[viewLocale] ?? []);
  const picker = $derived(catalog[lang as Locale] ?? cards);
  const problems = $derived(new Map(designProblems(design).map(item => [item.index, item.code])));

  async function loadCatalog(target: Locale) {
    if (untrack(() => catalog[target])) return;
    catalogFailed = false;
    try {
      const response = await fetch('/api/catalog?locale=' + encodeURIComponent(target), { cache: 'no-store' });
      if (!response.ok) throw Error();
      const { products } = await response.json();
      catalog[target] = productCards(products, target);
      if (!pictures.length) pictures = [...new Set<string>(products.flatMap((product: { images?: CatalogImage[] }) => (product.images ?? []).map(image => image.url)))].filter(Boolean).slice(0, 40);
    } catch { catalogFailed = true; }
  }
  onMount(() => { origin = window.location.origin; void loadCatalog(lang); void fetch('/api/admin/discounts', { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject()).then(data => { codes = data.codes; }).catch(() => {}); });
  $effect(() => { viewLocale = locale; });
  $effect(() => { void loadCatalog(viewLocale); });

  // The preview is the real email, drawn by the same code that sends it. It is redrawn in place so the scroll position stays.
  $effect(() => {
    if (!frameReady || !frame) return;
    const { html } = renderDesign({ design: $state.snapshot(design) as Design, locale: viewLocale, origin, products: cards, unsubscribeUrl: '#' });
    const timer = setTimeout(() => {
      const doc = frame?.contentDocument;
      if (!doc) return;
      const top = doc.scrollingElement?.scrollTop ?? 0;
      doc.documentElement.innerHTML = html.replace(/^<!doctype html><html[^>]*>|<\/html>$/g, '').replace('<head>', '<head><base target="_blank">');
      if (doc.scrollingElement) doc.scrollingElement.scrollTop = top;
    }, 150);
    return () => clearTimeout(timer);
  });

  function add(type: BlockType) { if (design.blocks.length < MAX_BLOCKS) design.blocks.push(emptyBlock(type)); }
  function move(index: number, step: number) {
    const target = index + step;
    if (target < 0 || target >= design.blocks.length) return;
    [design.blocks[index], design.blocks[target]] = [design.blocks[target], design.blocks[index]];
  }
  function duplicate(index: number) { if (design.blocks.length < MAX_BLOCKS) design.blocks.splice(index + 1, 0, structuredClone($state.snapshot(design.blocks[index])) as Block); }
  function remove(index: number) { design.blocks.splice(index, 1); }
  function toggleProduct(block: Block, slug: string) {
    if (block.type !== 'products') return;
    block.slugs = block.slugs.includes(slug) ? block.slugs.filter(item => item !== slug) : block.slugs.length < MAX_PRODUCTS ? [...block.slugs, slug] : block.slugs;
  }
  async function upload(event: Event, index: number) {
    const input = event.currentTarget as HTMLInputElement, file = input.files?.[0], block = design.blocks[index];
    if (!file || !('image' in block)) return;
    uploading = index; uploadError = null;
    try {
      const image = await shrinkForEmail(file);
      const response = await fetch('/api/admin/catalog/images', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: image });
      if (!response.ok) throw Error();
      block.image = (await response.json()).url;
    } catch { uploadError = index; }
    uploading = null; input.value = '';
  }
  const linkChoice = (link: string) => link === '' ? '' : PAGES.some(([path]) => path === link) || picker.some((item: ProductCard) => '/product/' + item.slug === link) ? link : 'other';
</script>

{#snippet linkField(block: { link: string }, optional: boolean)}
  <label>{say('When clicked, open', 'เมื่อกดแล้วเปิด')}
    <select value={linkChoice(block.link)} onchange={event => (block.link = event.currentTarget.value === 'other' ? 'https://' : event.currentTarget.value)}>
      <option value="">{optional ? say('Nothing', 'ไม่เปิดอะไร') : say('Choose…', 'เลือก…')}</option>
      {#each PAGES as [path, name]}<option value={path}>{name}</option>{/each}
      {#if picker.length}<optgroup label={say('One product', 'สินค้าหนึ่งรายการ')}>{#each picker as item}<option value={'/product/' + item.slug}>{item.name}</option>{/each}</optgroup>{/if}
      <option value="other">{say('Another web address…', 'ที่อยู่เว็บอื่น…')}</option>
    </select>
  </label>
  {#if linkChoice(block.link) === 'other'}<label>{say('Web address', 'ที่อยู่เว็บ')}<input type="url" maxlength="1000" bind:value={block.link} /></label>{/if}
{/snippet}

{#snippet pictureField(block: { image: string; alt: string }, index: number)}
  <div class="picture">
    {#if block.image}<img src={block.image} alt="" />{/if}
    <div class="picture-tools">
      <label class="btn upload">{uploading === index ? '' : block.image ? say('Change picture', 'เปลี่ยนรูป') : say('Upload picture', 'อัปโหลดรูป')}{#if uploading === index}<BrandLoader size="inline" label={say('Uploading…', 'กำลังอัปโหลด…')} />{/if}
        <input type="file" accept="image/*" disabled={uploading !== null} onchange={event => upload(event, index)} /></label>
      {#if block.image}<button type="button" class="btn" onclick={() => (block.image = '')}>{say('Remove picture', 'เอารูปออก')}</button>{/if}
      {#if uploadError === index}<p role="alert">{say('This picture could not be uploaded. Try a JPG or PNG file.', 'อัปโหลดรูปนี้ไม่สำเร็จ ลองใช้ไฟล์ JPG หรือ PNG')}</p>{/if}
    </div>
  </div>
  {#if pictures.length}<details class="shop-pictures"><summary>{say('Choose from product pictures', 'เลือกจากรูปสินค้าในร้าน')}</summary>
    <div class="thumbs">{#each pictures as url, i}<button type="button" class:chosen={block.image === url} aria-label={say(`Use picture ${i + 1}`, `ใช้รูปที่ ${i + 1}`)} onclick={() => (block.image = url)}><img src={url} alt="" loading="lazy" /></button>{/each}</div></details>{/if}
  <label>{say('Describe the picture (shown when pictures are blocked)', 'คำอธิบายรูป (แสดงเมื่อแอปอีเมลซ่อนรูป)')}<input maxlength={TITLE_MAX} bind:value={block.alt} /></label>
{/snippet}

<div class="designer">
  <div class="editor">
    <fieldset class="themes"><legend>{say('Colours', 'ชุดสี')}</legend>
      {#each THEMES as theme}<button type="button" class="theme" class:chosen={design.theme === theme} aria-pressed={design.theme === theme} onclick={() => (design.theme = theme)}>
        <span class="swatch" aria-hidden="true">{#each THEME_LOOK[theme].colors as color}<i style:background={color}></i>{/each}</span>{THEME_LOOK[theme].name}</button>{/each}
    </fieldset>
    <label>{say('Short line shown after the subject in the inbox (optional)', 'ข้อความสั้นที่แสดงต่อจากหัวเรื่องในกล่องจดหมาย (ไม่บังคับ)')}<input maxlength="150" bind:value={design.preheader} /></label>

    <ol class="blocks">
      {#each design.blocks as block, index}
        <li class="block" class:problem={showProblems && problems.has(index)}>
          <header><strong>{index + 1}. {typeName(block.type)}</strong>
            <span class="tools">
              <button type="button" class="btn btn-sm" disabled={index === 0} aria-label={say('Move up', 'เลื่อนขึ้น')} onclick={() => move(index, -1)}>↑</button>
              <button type="button" class="btn btn-sm" disabled={index === design.blocks.length - 1} aria-label={say('Move down', 'เลื่อนลง')} onclick={() => move(index, 1)}>↓</button>
              <button type="button" class="btn btn-sm" onclick={() => duplicate(index)}>{say('Copy', 'คัดลอก')}</button>
              <button type="button" class="btn btn-sm danger" onclick={() => remove(index)}>{say('Delete', 'ลบ')}</button>
            </span></header>
          {#if showProblems && problems.has(index)}<p class="problem-text" role="alert">{PROBLEMS[problems.get(index)!]}</p>{/if}
          {#if 'image' in block}{@render pictureField(block, index)}{/if}
          {#if 'title' in block}<label>{say('Headline', 'หัวข้อ')}<input maxlength={TITLE_MAX} placeholder={block.type === 'offer' ? say('For example: 20% off cork grease', 'เช่น ลด 20% จาระบีคอร์ก') : ''} bind:value={block.title} /></label>{/if}
          {#if 'text' in block}<label>{say('Text', 'ข้อความ')}<textarea rows={block.type === 'text' ? 6 : 3} maxlength={TEXT_MAX} bind:value={block.text}></textarea></label>{/if}
          {#if block.type === 'products'}
            <p class="help">{say(`Tick up to ${MAX_PRODUCTS}. Names, pictures and prices come from the shop when the email is sent.`, `ติ๊กได้สูงสุด ${MAX_PRODUCTS} รายการ ชื่อ รูป และราคาดึงจากร้านตอนส่งอีเมล`)}</p>
            {#if picker.length}<div class="products">{#each picker as item (item.slug)}<label class:chosen={block.slugs.includes(item.slug)}><input type="checkbox" checked={block.slugs.includes(item.slug)} disabled={!block.slugs.includes(item.slug) && block.slugs.length >= MAX_PRODUCTS} onchange={() => toggleProduct(block, item.slug)} />{#if item.image}<img src={item.image} alt="" loading="lazy" />{/if}<span>{item.name}<small>{item.price ?? ''}</small></span></label>{/each}</div>
            {:else if catalogFailed}<p role="alert">{say('Products could not be loaded.', 'โหลดสินค้าไม่สำเร็จ')} <button type="button" class="btn btn-sm" onclick={() => loadCatalog(lang)}>{say('Try again', 'ลองอีกครั้ง')}</button></p>
            {:else}<BrandLoader label={say('Loading products…', 'กำลังโหลดสินค้า…')} />{/if}
          {/if}
          {#if block.type === 'offer'}<label>{say('Discount code', 'โค้ดส่วนลด')}
            <select bind:value={block.code}><option value="">{say('No code', 'ไม่ใส่โค้ด')}</option>
              {#if block.code && !codes.some(row => row.code === block.code)}<option value={block.code}>{block.code}</option>{/if}
              {#each codes.filter(row => row.state === 'ok' || row.state === 'not_started' || row.code === block.code) as row (row.id)}<option value={row.code}>{row.code} · {row.percent}%{row.maxOffBaht ? ` · ${say('up to', 'สูงสุด')} ฿${row.maxOffBaht.toLocaleString('en-US')}` : ''}{row.endsOn ? ` · ${say('until', 'ถึง')} ${row.endsOn}` : ''}</option>{/each}</select></label>
            {@const chosen = codes.find(row => row.code === block.code)}
            {#if chosen?.maxOffBaht}<p class="help">{say(`This code saves at most ฿${chosen.maxOffBaht.toLocaleString('en-US')} per order. Say so in the text so members are not surprised.`, `โค้ดนี้ลดสูงสุด ฿${chosen.maxOffBaht.toLocaleString('en-US')} ต่อคำสั่งซื้อ ควรเขียนบอกในข้อความด้วย ลูกค้าจะได้ไม่เข้าใจผิด`)}</p>{/if}
            <p class="help">{say('Shop links in this email will add the code to the cart for the member.', 'ลิงก์ไปหน้าร้านในอีเมลนี้จะใส่โค้ดในตะกร้าให้สมาชิกอัตโนมัติ')} <a href={lang === 'th' ? '/th/admin/discounts' : '/admin/discounts'} target="_blank">{say('Manage codes', 'จัดการโค้ด')}</a></p>{/if}
          {#if 'label' in block}<label>{block.type === 'button' ? say('Words on the button', 'ข้อความบนปุ่ม') : say('Words on the button (leave empty for no button)', 'ข้อความบนปุ่ม (เว้นว่างถ้าไม่ต้องการปุ่ม)')}<input maxlength={LABEL_MAX} bind:value={block.label} /></label>{/if}
          {#if 'link' in block}{@render linkField(block, block.type !== 'button' && !('label' in block && block.label))}{/if}
        </li>
      {/each}
    </ol>

    <div class="add"><p>{say('Add a block', 'เพิ่มบล็อก')}</p>
      <div>{#each TYPES as item}<button type="button" class="btn" disabled={design.blocks.length >= MAX_BLOCKS} onclick={() => add(item.type)}><span aria-hidden="true">{item.icon}</span>{item.name}</button>{/each}</div></div>
  </div>

  <div class="preview">
    <div class="preview-bar"><strong>{say('Preview', 'ตัวอย่าง')}</strong>
      <button type="button" class="btn btn-sm" class:btn-primary={!phone} aria-pressed={!phone} onclick={() => (phone = false)}>{say('Computer', 'คอมพิวเตอร์')}</button>
      <button type="button" class="btn btn-sm" class:btn-primary={phone} aria-pressed={phone} onclick={() => (phone = true)}>{say('Phone', 'โทรศัพท์')}</button>
      <select aria-label={say('Preview language', 'ภาษาของตัวอย่าง')} bind:value={viewLocale}><option value="en">English</option><option value="th">ไทย</option><option value="ja">日本語</option><option value="zh-CN">简体中文</option></select></div>
    <p class="inbox"><strong>Design Music</strong> {subject || say('(no subject yet)', '(ยังไม่มีหัวเรื่อง)')} <span>{design.preheader}</span></p>
    <iframe bind:this={frame} class:phone title={say('Email preview', 'ตัวอย่างอีเมล')} sandbox="allow-same-origin" srcdoc="<!doctype html><html><head></head><body></body></html>" onload={() => (frameReady = true)}></iframe>
    <p class="help">{say('Links to shop pages and prices follow each member\'s language. The words you type are sent as written.', 'ลิงก์หน้าร้านและราคาจะเปลี่ยนตามภาษาของสมาชิกแต่ละคน ส่วนข้อความที่คุณพิมพ์จะส่งตามที่เขียน')}</p>
  </div>
</div>

<style>
  .designer { display: grid; gap: 24px; grid-template-columns: minmax(0, 1fr); }
  .editor, .preview { min-width: 0; }
  .editor { display: grid; gap: 18px; align-content: start; }
  .designer label { display: grid; gap: 5px; }
  .designer :is(input:not([type='checkbox']):not([type='file']), textarea, select) { width: 100%; }
  .help { margin: 0; font-size: 15px; color: var(--admin-muted); }
  .themes { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; border: 0; }
  .themes legend { margin-bottom: 6px; }
  .theme { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 8px 12px; border: 1px solid var(--admin-border); border-radius: 10px; background: #fff; }
  .chosen { border-color: var(--admin-accent) !important; box-shadow: 0 0 0 1px var(--admin-accent); }
  .swatch { display: flex; overflow: hidden; border: 1px solid #00000022; border-radius: 5px; }
  .swatch i { width: 14px; height: 22px; }
  .blocks { display: grid; gap: 14px; margin: 0; padding: 0; list-style: none; }
  .block { display: grid; gap: 14px; padding: 16px; border: 1px solid var(--admin-border); border-radius: 14px; background: #fff; }
  .block.problem { border-color: var(--admin-danger); }
  .problem-text { margin: 0; color: var(--admin-danger); font-weight: 600; }
  .block header, .tools, .preview-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .block header { justify-content: space-between; }
  .picture { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }
  .picture > img { width: 150px; max-height: 120px; border-radius: 9px; object-fit: cover; }
  .picture-tools { display: flex; flex-wrap: wrap; gap: 8px; }
  .designer .upload { position: relative; display: inline-flex; overflow: hidden; cursor: pointer; }
  .upload input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .upload:focus-within { outline: 3px solid #0071e3; outline-offset: 3px; }
  .shop-pictures summary { cursor: pointer; }
  .thumbs { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 8px; max-height: 260px; margin-top: 10px; padding: 3px; overflow-y: auto; }
  .thumbs button { padding: 0; border: 1px solid var(--admin-border); border-radius: 8px; background: #fff; overflow: hidden; }
  .thumbs img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; }
  .products { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; max-height: 340px; padding: 3px; overflow-y: auto; }
  .designer .products label { display: flex; align-items: center; gap: 10px; padding: 8px; border: 1px solid var(--admin-border); border-radius: 10px; cursor: pointer; }
  .products img { width: 48px; height: 48px; border-radius: 6px; object-fit: cover; }
  .products small { display: block; color: var(--admin-muted); font-size: 14px; }
  .add { padding: 14px; border: 1px dashed #b9b9c2; border-radius: 14px; }
  .add p { margin: 0 0 10px; font-weight: 600; }
  .add div { display: flex; flex-wrap: wrap; gap: 8px; }
  .preview { display: grid; gap: 10px; align-content: start; }
  .preview-bar select { width: auto !important; margin-left: auto; }
  .inbox { margin: 0; padding: 10px 14px; border: 1px solid var(--admin-border); border-radius: 10px; background: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .inbox span { color: var(--admin-muted); }
  iframe { width: 100%; height: 70vh; min-height: 420px; border: 1px solid var(--admin-border); border-radius: 14px; background: #fff; }
  iframe.phone { width: 390px; max-width: 100%; justify-self: center; }
  @media (min-width: 1200px) {
    .designer { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
    .preview { position: sticky; top: 90px; align-self: start; }
  }
</style>
