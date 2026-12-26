import type { Locale } from '../lib/catalog.ts';
// Every amount comes from the shop's own rate table for this cart; never add a claim the rates cannot back.
const words = {
  en: { shared: 'One box, one shipping fee, shared across everything you order.', next: 'Add 1 more item and shipping can drop from {from} to {to} per item.', each: 'Shipping is only {each} per item.', saved: 'You save {saved} on shipping by ordering together.', see: 'See what fits', title: 'Fits in the same box', free: 'No extra shipping', extra: '+{extra} shipping', price: 'From {price}' },
  th: { shared: 'ส่งรวมกล่องเดียว จ่ายค่าส่งครั้งเดียว หารเฉลี่ยทุกชิ้น', next: 'เพิ่มอีก 1 ชิ้น ค่าส่งเฉลี่ยลดจากชิ้นละ {from} เหลือได้ถึงชิ้นละ {to}', each: 'ค่าส่งเฉลี่ยเพียงชิ้นละ {each}', saved: 'สั่งรวมกันประหยัดค่าส่งไป {saved}', see: 'ดูสินค้าที่ส่งรวมได้', title: 'ใส่กล่องเดียวกันได้เลย', free: 'ไม่เสียค่าส่งเพิ่ม', extra: 'ค่าส่งเพิ่ม {extra}', price: 'เริ่มต้น {price}' },
  ja: { shared: '1箱にまとめて発送。送料は1回分だけです。', next: 'もう1点追加すると、1点あたりの送料が{from}から最安{to}になります。', each: '1点あたりの送料は{each}です。', saved: 'まとめ買いで送料が{saved}お得です。', see: '同梱できる商品を見る', title: '同じ箱で送れます', free: '追加送料なし', extra: '送料 +{extra}', price: '{price}から' },
  'zh-CN': { shared: '一箱合并发货，运费只付一次，由所有商品分摊。', next: '再加1件，每件运费可从{from}降至{to}。', each: '平均每件运费仅{each}。', saved: '合并下单已为您节省运费{saved}。', see: '查看可合并发货的商品', title: '可放入同一箱', free: '无需加运费', extra: '运费 +{extra}', price: '{price}起' },
} as const;
export function combinedShippingText(locale: Locale, key: keyof typeof words.en, values: Record<string, string> = {}): string {
  return words[locale][key].replace(/\{(\w+)\}/g, (_match, name) => values[name] ?? '');
}
