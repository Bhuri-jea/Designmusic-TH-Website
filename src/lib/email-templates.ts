// Ready-made starting points. The admin changes the words and pictures; every one is complete enough to send as it is.
import type { Locale } from './catalog.ts';
import type { Block, BlockType, Design } from './email-design.ts';

export const TEMPLATE_IDS = ['sale', 'arrivals', 'repair', 'blank'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export function emptyBlock(type: BlockType): Block {
  const base = { title: '', text: '', label: '', link: '' };
  if (type === 'hero' || type === 'story') return { type, image: '', alt: '', ...base };
  if (type === 'offer') return { type, ...base, code: '' };
  if (type === 'products') return { type, title: '', slugs: [] };
  if (type === 'image') return { type, image: '', alt: '', link: '' };
  if (type === 'text') return { type, title: '', text: '' };
  return { type: 'button', label: '', link: '/product' };
}

const COPY = {
  en: {
    shop: 'Shop now', all: 'See all products', book: 'Book a repair', services: 'See repair services',
    sale: ['Special prices this week', 'A treat for your instrument', 'Special prices on selected woodwind accessories, for a short time.', 'Special price', 'Selected items, while stock lasts', 'Picked for you'],
    arrivals: ['New at Design Music', 'Just arrived', 'Fresh from our workshop. Be the first to try them.', 'New in the shop', 'Made with care in Bangkok', 'Every piece is checked by hand before it leaves our workshop.'],
    repair: ['Is your instrument due for a check?', 'Give your sound a fresh start', 'Sticky pads or a leak? Our repair team will bring your instrument back to its best.', 'Choose your time online', 'See free times and book in a few minutes.'],
    blank: ['News from Design Music', 'Write your news here', 'Add blocks for pictures, products and buttons.'],
  },
  th: {
    shop: 'ช้อปเลย', all: 'ดูสินค้าทั้งหมด', book: 'จองคิวซ่อม', services: 'ดูบริการซ่อม',
    sale: ['ราคาพิเศษสัปดาห์นี้', 'ของขวัญสำหรับเครื่องดนตรีของคุณ', 'อุปกรณ์เครื่องเป่าลมไม้ที่คัดมาแล้ว ในราคาพิเศษช่วงเวลาจำกัด', 'ราคาพิเศษ', 'เฉพาะสินค้าที่ร่วมรายการ จนกว่าสินค้าจะหมด', 'คัดมาให้คุณ'],
    arrivals: ['สินค้าใหม่จาก Design Music', 'มาใหม่ล่าสุด', 'ส่งตรงจากเวิร์กช็อปของเรา มาลองก่อนใคร', 'สินค้าใหม่ในร้าน', 'ทำด้วยความใส่ใจในกรุงเทพฯ', 'ทุกชิ้นผ่านการตรวจด้วยมือก่อนออกจากเวิร์กช็อป'],
    repair: ['ถึงเวลาตรวจเช็กเครื่องดนตรีหรือยัง', 'ให้เสียงของคุณกลับมาสดใส', 'นวมติดหรือลมรั่ว? ทีมช่างของเราพร้อมดูแลให้เครื่องกลับมาสมบูรณ์', 'เลือกเวลาได้เองออนไลน์', 'ดูเวลาว่างและจองได้ในไม่กี่นาที'],
    blank: ['ข่าวจาก Design Music', 'เขียนข่าวของคุณที่นี่', 'เพิ่มบล็อกรูปภาพ สินค้า และปุ่มได้ตามต้องการ'],
  },
  ja: {
    shop: '今すぐ見る', all: 'すべての商品を見る', book: '修理を予約', services: '修理サービスを見る',
    sale: ['今週の特別価格', '楽器への贈りもの', '厳選した木管アクセサリーを期間限定の特別価格で。', '特別価格', '対象商品のみ・在庫限り', 'おすすめ商品'],
    arrivals: ['Design Music の新商品', '新着商品', '工房から届いたばかりの新商品をご覧ください。', '新着アイテム', 'バンコクで丁寧に製作', 'すべての商品を手作業で確認してからお届けします。'],
    repair: ['楽器の点検はお済みですか', '本来の響きをもう一度', 'タンポの張り付きや空気漏れは、修理スタッフにお任せください。', 'オンラインで日時を選べます', '空き時間を確認して、数分で予約できます。'],
    blank: ['Design Music からのお知らせ', 'お知らせを入力してください', '写真、商品、ボタンのブロックを追加できます。'],
  },
  'zh-CN': {
    shop: '立即选购', all: '查看全部商品', book: '预约维修', services: '查看维修服务',
    sale: ['本周特惠', '送给爱琴的礼物', '精选木管配件，限时特惠。', '特惠价格', '仅限指定商品，售完即止', '为您精选'],
    arrivals: ['Design Music 新品', '新品上架', '来自我们工坊的新品，欢迎抢先体验。', '店内新品', '曼谷用心制作', '每件商品出厂前都经过手工检查。'],
    repair: ['您的乐器该检查了吗？', '让音色焕然一新', '按键粘滞或漏气？我们的维修团队帮您恢复最佳状态。', '在线选择时间', '查看空闲时间，几分钟即可预约。'],
    blank: ['Design Music 资讯', '在此填写您的资讯', '可以添加图片、商品和按钮。'],
  },
} as const;

export function buildTemplate(id: TemplateId, locale: Locale, slugs: string[]): { subject: string; design: Design } {
  const c = COPY[locale];
  const products = (title: string): Block[] => slugs.length ? [{ type: 'products', title, slugs: slugs.slice(0, 4) }] : [];
  if (id === 'sale') {
    const [subject, title, text, offer, terms, picks] = c.sale;
    return { subject, design: { theme: 'sale', preheader: text, blocks: [{ type: 'hero', image: '/images/about6.jpg', alt: title, title, text, label: c.shop, link: '/product' }, { type: 'offer', title: offer, text: terms, label: '', link: '', code: '' }, ...products(picks), { type: 'button', label: c.all, link: '/product' }] } };
  }
  if (id === 'arrivals') {
    const [subject, title, text, fresh, madeTitle, made] = c.arrivals;
    return { subject, design: { theme: 'classic', preheader: text, blocks: [{ type: 'hero', image: '/images/about8.jpg', alt: title, title, text, label: c.shop, link: '/product' }, ...products(fresh), { type: 'story', image: '/images/about5.jpg', alt: madeTitle, title: madeTitle, text: made, label: c.all, link: '/product' }] } };
  }
  if (id === 'repair') {
    const [subject, title, text, onlineTitle, online] = c.repair;
    return { subject, design: { theme: 'night', preheader: text, blocks: [{ type: 'hero', image: '/images/about4.jpg', alt: title, title, text, label: c.book, link: '/booking' }, { type: 'text', title: onlineTitle, text: online }, { type: 'button', label: c.services, link: '/repair-services' }] } };
  }
  const [subject, title, text] = c.blank;
  return { subject, design: { theme: 'classic', preheader: '', blocks: [{ type: 'hero', image: '', alt: '', title, text, label: '', link: '' }] } };
}
