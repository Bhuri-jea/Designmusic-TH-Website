// Promotional emails built from blocks. The admin preview and the real email use the same renderer,
// so what the admin sees is what members get. Everything is tables and inline styles: mail apps ignore most CSS.
import { formatPrice, type Locale } from './catalog.ts';
import { normalizeCode } from './discount.ts';

export const THEMES = ['classic', 'sale', 'night', 'fresh'] as const;
export type Theme = (typeof THEMES)[number];
export const MAX_BLOCKS = 20;
export const MAX_PRODUCTS = 6;
export const TITLE_MAX = 120;
export const TEXT_MAX = 2000;
export const LABEL_MAX = 40;

export type HeroBlock = { type: 'hero'; image: string; alt: string; title: string; text: string; label: string; link: string };
export type StoryBlock = Omit<HeroBlock, 'type'> & { type: 'story' };
export type OfferBlock = { type: 'offer'; title: string; text: string; label: string; link: string; code: string };
export type ProductsBlock = { type: 'products'; title: string; slugs: string[] };
export type ImageBlock = { type: 'image'; image: string; alt: string; link: string };
export type TextBlock = { type: 'text'; title: string; text: string };
export type ButtonBlock = { type: 'button'; label: string; link: string };
export type Block = HeroBlock | StoryBlock | OfferBlock | ProductsBlock | ImageBlock | TextBlock | ButtonBlock;
export type BlockType = Block['type'];
export type Design = { theme: Theme; preheader: string; blocks: Block[] };
export type ProductCard = { slug: string; name: string; image: string; price: string | null; from: boolean; badge: string };
export type ProblemCode = 'title' | 'text' | 'image' | 'link' | 'label' | 'products' | 'long' | 'code';

const FIELDS: Record<BlockType, string[]> = {
  hero: ['image', 'alt', 'title', 'text', 'label', 'link'], story: ['image', 'alt', 'title', 'text', 'label', 'link'],
  offer: ['title', 'text', 'label', 'link', 'code'], products: ['title', 'slugs'], image: ['image', 'alt', 'link'], text: ['title', 'text'], button: ['label', 'link'],
};
const LIMITS: Record<string, number> = { image: 1000, alt: TITLE_MAX, title: TITLE_MAX, text: TEXT_MAX, label: LABEL_MAX, link: 1000 };
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// "/product" points at this shop in the member's language; anything else must be a full https address.
export function safeAddress(value: string): boolean {
  if (/[\s<>"'\\]/.test(value)) return false;
  if (value.startsWith('/')) return !value.startsWith('//');
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}
const safeImage = (value: string) => safeAddress(value) || (value.startsWith('/images/') && !/[<>"'\\]/.test(value));

export function blockProblem(block: Block): ProblemCode | null {
  for (const [key, value] of Object.entries(block)) if (typeof value === 'string' && value.length > (LIMITS[key] ?? 1000)) return 'long';
  if (block.type === 'products') return block.slugs.length >= 1 && block.slugs.length <= MAX_PRODUCTS ? null : 'products';
  if (block.type === 'text') return block.title.trim() || block.text.trim() ? null : 'text';
  if (block.type === 'button') return !block.label.trim() ? 'label' : safeAddress(block.link) ? null : 'link';
  if (block.type === 'image') return !safeImage(block.image) ? 'image' : block.link && !safeAddress(block.link) ? 'link' : null;
  if (block.type === 'offer' && block.code && normalizeCode(block.code) !== block.code) return 'code';
  if (!block.title.trim()) return 'title';
  // A big banner works as a coloured panel without a picture; picture-beside-text needs one.
  if (block.type === 'story' && !block.image) return 'image';
  if (block.type !== 'offer' && block.image && !safeImage(block.image)) return 'image';
  if (block.label.trim() ? !safeAddress(block.link) : block.link && !safeAddress(block.link)) return 'link';
  return null;
}
export const designProblems = (design: Design) => design.blocks.flatMap((block, index) => { const code = blockProblem(block); return code ? [{ index, code }] : []; });

export function validateDesign(input: unknown): Design | null {
  if (!isRecord(input) || Object.keys(input).sort().join() !== 'blocks,preheader,theme') return null;
  const { theme, preheader, blocks } = input;
  if (!(THEMES as readonly unknown[]).includes(theme) || typeof preheader !== 'string' || preheader.length > 150 || !Array.isArray(blocks) || !blocks.length || blocks.length > MAX_BLOCKS) return null;
  const clean: Block[] = [];
  for (const given of blocks) {
    if (!isRecord(given)) return null;
    const raw = { ...given };
    if (typeof raw.type !== 'string' || !Object.hasOwn(FIELDS, raw.type)) return null;
    const fields = FIELDS[raw.type as BlockType];
    if (raw.type === 'offer' && raw.code === undefined) raw.code = '';
    if (Object.keys(raw).length !== fields.length + 1) return null;
    const block: Record<string, unknown> = { type: raw.type };
    for (const field of fields) {
      const value = raw[field];
      if (field === 'slugs') {
        if (!Array.isArray(value) || value.some(slug => typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,119}$/i.test(slug))) return null;
        block.slugs = [...new Set(value)];
      } else {
        if (typeof value !== 'string') return null;
        block[field] = value.replace(/\r\n?/g, '\n').trim();
      }
    }
    if (blockProblem(block as Block)) return null;
    clean.push(block as Block);
  }
  return { theme: theme as Theme, preheader: preheader.replace(/\s+/g, ' ').trim(), blocks: clean };
}

export const fromPlainText = (body: string): Design => ({ theme: 'classic', preheader: '', blocks: [{ type: 'text', title: '', text: body }] });
export const designSlugs = (design: Design) => [...new Set(design.blocks.flatMap(block => block.type === 'products' ? block.slugs : []))];

type CatalogRow = { slug: string; name: string; badge?: string; thumbnail?: string; skus?: { prices?: Partial<Record<'usd' | 'jpy' | 'thb', number | null>> }[] };
const CURRENCY = { en: 'usd', 'zh-CN': 'usd', ja: 'jpy', th: 'thb' } as const;
export function productCards(rows: CatalogRow[], locale: Locale): ProductCard[] {
  return rows.map(row => {
    const prices = (row.skus ?? []).map(sku => sku.prices?.[CURRENCY[locale]]).filter((price): price is number => typeof price === 'number' && price > 0);
    const lowest = prices.length ? Math.min(...prices) : null;
    return { slug: row.slug, name: row.name, badge: row.badge ?? '', image: row.thumbnail ?? '', price: lowest === null ? null : formatPrice(lowest, locale), from: new Set(prices).size > 1 };
  });
}

const WORDS = {
  en: { shop: 'Shop', repair: 'Repair services', book: 'Book a repair', view: 'View', code: 'Use this code at checkout', ask: 'Ask for price', from: 'From', why: 'You receive this email because you agreed to promotional emails from Design Music.', unsubscribe: 'Unsubscribe', tagline: 'Woodwind instruments, accessories and repair · Bangkok' },
  th: { shop: 'สินค้า', repair: 'บริการซ่อม', book: 'จองคิวซ่อม', view: 'ดูสินค้า', code: 'ใช้โค้ดนี้ตอนชำระเงิน', ask: 'สอบถามราคา', from: 'เริ่มต้น', why: 'คุณได้รับอีเมลนี้เพราะยินยอมรับข่าวสารและโปรโมชันจาก Design Music', unsubscribe: 'ยกเลิกการรับอีเมล', tagline: 'เครื่องเป่าลมไม้ อุปกรณ์เสริม และงานซ่อม · กรุงเทพฯ' },
  ja: { shop: '商品', repair: '修理サービス', book: '修理を予約', view: '商品を見る', code: 'ご注文時にこのコードをご利用ください', ask: '価格はお問い合わせください', from: '最低価格', why: 'このメールは、Design Music からのお知らせ・プロモーションメールの受信に同意いただいた方にお送りしています。', unsubscribe: '配信停止', tagline: '木管楽器・アクセサリー・修理 · バンコク' },
  'zh-CN': { shop: '商品', repair: '维修服务', book: '预约维修', view: '查看商品', code: '结账时使用此优惠码', ask: '价格请咨询', from: '最低', why: '您收到这封邮件，是因为您同意接收 Design Music 的促销邮件。', unsubscribe: '退订', tagline: '木管乐器、配件与维修 · 曼谷' },
} as const;

const PALETTES: Record<Theme, { page: string; header: string; headerText: string; panel: string; panelText: string; accent: string; accentText: string; offer: string; offerText: string }> = {
  classic: { page: '#f1ece1', header: '#171a1b', headerText: '#f1eee4', panel: '#faf6ec', panelText: '#2b252a', accent: '#c2aa6a', accentText: '#171a1b', offer: '#171a1b', offerText: '#f1eee4' },
  sale: { page: '#f7f0ee', header: '#ffffff', headerText: '#1d1d1f', panel: '#fff1ed', panelText: '#1d1d1f', accent: '#c3122f', accentText: '#ffffff', offer: '#c3122f', offerText: '#ffffff' },
  night: { page: '#19151b', header: '#271d25', headerText: '#f5f1e8', panel: '#271d25', panelText: '#f5f1e8', accent: '#d8ba78', accentText: '#19151b', offer: '#d8ba78', offerText: '#19151b' },
  fresh: { page: '#eaf1ed', header: '#ffffff', headerText: '#1c3a31', panel: '#dcebe3', panelText: '#1c3a31', accent: '#1f6f5c', accentText: '#ffffff', offer: '#1f6f5c', offerText: '#ffffff' },
};
const SERIF = "Georgia,'Times New Roman',serif";
const SANS = "Arial,'Helvetica Neue','Noto Sans Thai',sans-serif";
const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function addressFor(link: string, origin: string, locale: Locale, code = '') {
  if (!link.startsWith('/')) return link;
  const page = origin + (locale === 'en' ? '' : '/' + locale) + (link === '/' && locale !== 'en' ? '' : link);
  // The site keeps the code and applies it in the cart, so members do not have to type it.
  return code ? page + (page.includes('?') ? '&' : '?') + 'discount=' + code : page;
}
const imageAddress = (image: string, origin: string) => image.startsWith('/') ? origin + encodeURI(image) : image;

function linkify(line: string, color: string) {
  let out = '', last = 0;
  for (const match of line.matchAll(/https?:\/\/[^\s<>"']+/g)) {
    const url = match[0].replace(/[.,;:!?)\]]+$/, ''), start = match.index!;
    out += esc(line.slice(last, start)) + `<a href="${esc(url)}" style="color:${color}">${esc(url)}</a>`;
    last = start + url.length;
  }
  return out + esc(line.slice(last));
}
const paragraphs = (text: string, color: string, style: string) => text.trim().split(/\n{2,}/).filter(Boolean)
  .map(part => `<p style="margin:0 0 14px;${style}">${part.split('\n').map(line => linkify(line, color)).join('<br>')}</p>`).join('');

type RenderInput = { design: Design; locale: Locale; origin: string; products: ProductCard[]; unsubscribeUrl: string };
export function renderDesign({ design, locale, origin, products, unsubscribeUrl }: RenderInput): { html: string; text: string } {
  const p = PALETTES[design.theme], w = WORDS[locale];
  const code = design.blocks.find((block): block is OfferBlock => block.type === 'offer' && !!block.code)?.code ?? '';
  const go = (link: string) => esc(addressFor(link, origin, locale, code));
  const button = (label: string, link: string, bg: string = p.accent, color: string = p.accentText, align = 'center') =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="${align}"${align === 'center' ? ' style="margin:0 auto"' : ''}><tr><td bgcolor="${bg}" style="border-radius:26px"><a href="${go(link)}" style="display:inline-block;padding:14px 30px;font:bold 16px ${SANS};color:${color};text-decoration:none">${esc(label)}</a></td></tr></table>`;
  const picture = (image: string, alt: string, link: string, width: number, style = '') => {
    const img = `<img src="${esc(imageAddress(image, origin))}" alt="${esc(alt)}" width="${width}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;${style}">`;
    return link ? `<a href="${go(link)}">${img}</a>` : img;
  };
  const card = (item: ProductCard) => {
    const link = '/product/' + item.slug;
    const price = item.price === null ? w.ask : (item.from ? w.from + ' ' : '') + item.price;
    return `<td class="dm-card" width="50%" valign="top" style="padding:8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e4dfd6;border-radius:12px;background:#ffffff"><tr><td align="center" bgcolor="#f6f4ef" style="border-radius:12px 12px 0 0;padding:0">${item.image ? picture(item.image, item.name, link, 266, 'border-radius:12px 12px 0 0;margin:0 auto') : ''}</td></tr>`
      + `<tr><td style="padding:14px 14px 16px;font-family:${SANS};color:#222222">${item.badge ? `<div style="font-size:12px;font-weight:bold;color:#8f5b10;margin:0 0 4px">${esc(item.badge)}</div>` : ''}<a href="${go(link)}" style="display:block;font-size:15px;line-height:1.4;color:#222222;text-decoration:none">${esc(item.name)}</a><div style="font-size:18px;font-weight:bold;margin:8px 0 10px">${esc(price)}</div><a href="${go(link)}" style="font-size:14px;font-weight:bold;color:#222222;text-decoration:underline">${esc(w.view)}</a></td></tr></table></td>`;
  };
  const row = (content: string, bg = '#ffffff', padding = '28px 28px') => `<tr><td bgcolor="${bg}" style="padding:${padding}">${content}</td></tr>`;
  const title = (value: string, color: string, size: number, align = 'center') => `<h2 style="margin:0 0 12px;font:normal ${size}px/1.25 ${SERIF};color:${color};text-align:${align}">${esc(value)}</h2>`;
  const lines: string[] = [];
  const say = (...values: string[]) => { const text = values.filter(Boolean).join('\n'); if (text) lines.push(text); };

  const rows = design.blocks.map(block => {
    switch (block.type) {
      case 'hero':
        say(block.title, block.text, block.label && `${block.label}: ${addressFor(block.link, origin, locale, code)}`);
        return (block.image ? row(picture(block.image, block.alt || block.title, block.link, 600), p.panel, '0') : '')
          + row(title(block.title, p.panelText, 36) + paragraphs(block.text, p.panelText, `font:17px/1.6 ${SANS};color:${p.panelText};text-align:center`) + (block.label ? '<div style="height:8px"></div>' + button(block.label, block.link) : ''), p.panel, '34px 32px 38px');
      case 'offer':
        say(block.title, block.text, block.code && `${w.code}: ${block.code}`, block.label && `${block.label}: ${addressFor(block.link, origin, locale, code)}`);
        return row(`<div style="font:bold 40px/1.15 ${SANS};color:${p.offerText};text-align:center;margin:0 0 10px">${esc(block.title)}</div>` + paragraphs(block.text, p.offerText, `font:16px/1.6 ${SANS};color:${p.offerText};text-align:center`)
          + (block.code ? `<div style="text-align:center;font:14px ${SANS};color:${p.offerText};margin:0 0 ${block.label ? 20 : 14}px">${esc(w.code)}<br><span style="display:inline-block;margin-top:8px;padding:10px 24px;border:2px dashed ${p.offerText};border-radius:8px;font:bold 24px ${SANS};letter-spacing:2px">${esc(block.code)}</span></div>` : '')
          + (block.label ? button(block.label, block.link, p.offerText, p.offer) : ''), p.offer, block.label ? '34px 28px' : '34px 28px 20px');
      case 'products': {
        const found = block.slugs.flatMap(slug => products.find(item => item.slug === slug) ?? []);
        if (!found.length) return '';
        say(block.title, ...found.map(item => `${item.name} - ${item.price === null ? w.ask : (item.from ? w.from + ' ' : '') + item.price}\n${addressFor('/product/' + item.slug, origin, locale, code)}`));
        const pairs = Array.from({ length: Math.ceil(found.length / 2) }, (_, i) => found.slice(i * 2, i * 2 + 2));
        return row((block.title ? title(block.title, '#222222', 26) : '') + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${pairs.map(pair => `<tr>${pair.map(card).join('')}${pair.length === 1 ? '<td width="50%"></td>' : ''}</tr>`).join('')}</table>`, '#ffffff', '28px 16px');
      }
      case 'story':
        say(block.title, block.text, block.label && `${block.label}: ${addressFor(block.link, origin, locale, code)}`);
        return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="dm-stack" width="46%" valign="middle">${picture(block.image, block.alt || block.title, block.link, 252, 'border-radius:12px')}</td><td class="dm-stack dm-gap" width="54%" valign="middle" style="padding-left:24px">${title(block.title, '#222222', 24, 'left')}${paragraphs(block.text, '#222222', `font:15px/1.6 ${SANS};color:#444444`)}${block.label ? button(block.label, block.link, p.accent, p.accentText, 'left') : ''}</td></tr></table>`);
      case 'image':
        say(block.alt, block.link && addressFor(block.link, origin, locale, code));
        return row(picture(block.image, block.alt, block.link, 600), '#ffffff', '0');
      case 'text':
        say(block.title, block.text);
        return row((block.title ? title(block.title, '#222222', 26, 'left') : '') + paragraphs(block.text, '#222222', `font:16px/1.7 ${SANS};color:#333333`));
      case 'button':
        say(`${block.label}: ${addressFor(block.link, origin, locale, code)}`);
        return row(button(block.label, block.link), '#ffffff', '14px 28px 30px');
    }
  }).join('');

  const nav = ([[w.shop, '/product'], [w.repair, '/repair-services'], [w.book, '/booking']] as const)
    .map(([label, link]) => `<a href="${go(link)}" style="display:inline-block;padding:4px 10px;font:14px ${SANS};color:${p.headerText};text-decoration:none">${esc(label)}</a>`).join('');
  const footText = p.page === '#19151b' ? '#cfc6cd' : '#5d5a55';
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>@media (max-width:520px){.dm-stack{display:block!important;width:100%!important;padding:0!important}.dm-stack img{max-width:100%!important}.dm-gap{padding-top:18px!important}.dm-card{padding:5px!important}}</style></head>`
    + `<body style="margin:0;padding:0;background:${p.page}">${design.preheader ? `<div style="display:none;max-height:0;overflow:hidden">${esc(design.preheader)}</div>` : ''}`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${p.page}"><tr><td align="center" style="padding:20px 8px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">`
    + `<tr><td align="center" bgcolor="${p.header}" style="padding:24px 16px 16px"><a href="${go('/')}" style="font:normal 28px ${SERIF};letter-spacing:.5px;color:${p.headerText};text-decoration:none">Design Music</a><div style="padding-top:12px">${nav}</div></td></tr>`
    + rows
    + `<tr><td align="center" style="padding:26px 24px;font:13px/1.7 ${SANS};color:${footText}"><strong>Design Music</strong><br>${esc(w.tagline)}<br><a href="tel:+66850915959" style="color:${footText}">085-091-5959</a> · <a href="https://www.facebook.com/DesignmusicInstrumentmusicAccessories" style="color:${footText}">Facebook</a> · <a href="https://www.instagram.com/designmusic_instrument/" style="color:${footText}">Instagram</a><br><br>${esc(w.why)}<br><a href="${esc(unsubscribeUrl)}" style="color:${footText};text-decoration:underline">${esc(w.unsubscribe)}</a></td></tr>`
    + '</table></td></tr></table></body></html>';
  return { html, text: `${lines.join('\n\n')}\n\n--\n${w.why}\n${w.unsubscribe}: ${unsubscribeUrl}` };
}

// The words alone, kept beside the design so a campaign can always be read and listed.
export function designText(design: Design): string {
  return design.blocks.map(block => [('title' in block && block.title) || ('alt' in block && block.alt) || '', 'text' in block ? block.text : ''].filter(Boolean).join('\n')).filter(Boolean).join('\n\n').slice(0, 20000) || 'Design Music';
}
