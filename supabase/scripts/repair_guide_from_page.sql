-- Repair guide details copied from the repair-services page source (en, th, ja, zh-CN).
-- Generated 2026-12-09T10:09:37.262Z by scripts/import-repair-guide-from-page.mjs.
-- Paste into Supabase > SQL Editor and run. Safe to run more than once:
--   * fills only languages that are empty; text an admin already saved is kept
--   * keeps reference prices, service names and show/hide settings of saved rows
--   * services with no saved row get the page's default price
--   * bumps version only on rows it changes, so an open admin tab reloads instead of overwriting
-- Run it after the check-mark list update (commit 6967e0b) is deployed, otherwise customers see raw "- " lines.
begin;

with page (instrument, service, reference_price_thb, details) as (values
  ('soprano', 'basic', 1000, '{"en":"- Pad adjustment\n- Cork replacement","th":"- ปรับแต่งนวม\n- รองก๊อกใหม่และเปลี่ยนสักหลาด","ja":"- タンポ調整\n- コルク交換","zh-CN":"- 垫片调整\n- 软木更换"}'::jsonb),
  ('soprano', 'standard', 3500, '{"en":"- Pad adjustment\n- Cork replacement\n- Pad replacement\n- Body cleaning\n- Spring replacement","th":"- ปรับหน้านวม\n- เปลี่ยนจุกไม้ก๊อก\n- เปลี่ยนนวม\n- ทำความสะอาดตัวเครื่อง\n- เปลี่ยนสปริง","ja":"- タンポ調整\n- コルク交換\n- パッド交換\n- ボディクリーニング\n- バネ交換","zh-CN":"- 垫片调整\n- 软木更换\n- 垫片更换\n- 机身清洁\n- 弹簧更换"}'::jsonb),
  ('soprano', 'overhaul', 5000, '{"en":"- Pad adjustment\n- Cork replacement\n- Pad replacement\n- Body cleaning\n- Spring replacement\n- Felt replacement\n- Dent removal","th":"- ปรับหน้านวม\n- เปลี่ยนจุกไม้ก๊อก\n- เปลี่ยนนวม\n- ทำความสะอาดตัวเครื่อง\n- เปลี่ยนสปริง\n- รองก๊อกใหม่และเปลี่ยนสักหลาด\n- ขึ้นบุบ","ja":"- タンポ調整\n- コルク交換\n- タンポ交換\n- ボディクリーニング\n- バネ交換\n- フェルト交換\n- へこみ修正","zh-CN":"- 垫片调整\n- 软木更换\n- 垫片更换\n- 机身清洁\n- 弹簧更换\n- 毛毡更换\n- 凹陷修复"}'::jsonb),
  ('alto', 'basic', 1000, '{"en":"- Pad adjustment\n- Cork replacement","th":"- ปรับแต่งนวม\n- รองก๊อกใหม่และเปลี่ยนสักหลาด","ja":"- タンポ調整\n- コルク交換","zh-CN":"- 垫片调整\n- 软木更换"}'::jsonb),
  ('alto', 'standard', 3500, '{"en":"- Pad adjustment\n- Cork replacement\n- Pad replacement\n- Body cleaning\n- Spring replacement","th":"- ปรับหน้านวม\n- เปลี่ยนจุกไม้ก๊อก\n- เปลี่ยนนวม\n- ทำความสะอาดตัวเครื่อง\n- เปลี่ยนสปริง","ja":"- タンポ調整\n- コルク交換\n- パッド交換\n- ボディクリーニング\n- バネ交換","zh-CN":"- 垫片调整\n- 软木更换\n- 垫片更换\n- 机身清洁\n- 弹簧更换"}'::jsonb),
  ('alto', 'overhaul', 5000, '{"en":"- Pad adjustment\n- Cork replacement\n- Pad replacement\n- Body cleaning\n- Spring replacement\n- Felt replacement\n- Dent removal","th":"- ปรับหน้านวม\n- เปลี่ยนจุกไม้ก๊อก\n- เปลี่ยนนวม\n- ทำความสะอาดตัวเครื่อง\n- เปลี่ยนสปริง\n- รองก๊อกใหม่และเปลี่ยนสักหลาด\n- ขึ้นบุบ","ja":"- タンポ調整\n- コルク交換\n- タンポ交換\n- ボディクリーニング\n- バネ交換\n- フェルト交換\n- へこみ修正","zh-CN":"- 垫片调整\n- 软木更换\n- 垫片更换\n- 机身清洁\n- 弹簧更换\n- 毛毡更换\n- 凹陷修复"}'::jsonb),
  ('tenor', 'basic', 1200, '{"en":"- Pad adjustment\n- Cork replacement","th":"- ปรับแต่งนวม\n- รองก๊อกใหม่และเปลี่ยนสักหลาด","ja":"- タンポ調整\n- コルク交換","zh-CN":"- 垫片调整\n- 软木更换"}'::jsonb),
  ('tenor', 'standard', 4200, '{"en":"- Pad adjustment\n- Cork replacement\n- Pad replacement\n- Body cleaning\n- Spring replacement","th":"- ปรับหน้านวม\n- เปลี่ยนจุกไม้ก๊อก\n- เปลี่ยนนวม\n- ทำความสะอาดตัวเครื่อง\n- เปลี่ยนสปริง","ja":"- タンポ調整\n- コルク交換\n- パッド交換\n- ボディクリーニング\n- バネ交換","zh-CN":"- 垫片调整\n- 软木更换\n- 垫片更换\n- 机身清洁\n- 弹簧更换"}'::jsonb),
  ('tenor', 'overhaul', 6000, '{"en":"- Pad adjustment\n- Cork replacement\n- Pad replacement\n- Body cleaning\n- Spring replacement\n- Felt replacement\n- Dent removal","th":"- ปรับหน้านวม\n- เปลี่ยนจุกไม้ก๊อก\n- เปลี่ยนนวม\n- ทำความสะอาดตัวเครื่อง\n- เปลี่ยนสปริง\n- รองก๊อกใหม่และเปลี่ยนสักหลาด\n- ขึ้นบุบ","ja":"- タンポ調整\n- コルク交換\n- タンポ交換\n- ボディクリーニング\n- バネ交換\n- フェルト交換\n- へこみ修正","zh-CN":"- 垫片调整\n- 软木更换\n- 垫片更换\n- 机身清洁\n- 弹簧更换\n- 毛毡更换\n- 凹陷修复"}'::jsonb),
  ('baritone', 'basic', 1500, '{"en":"- Pad adjustment\n- Cork replacement","th":"- ปรับแต่งนวม\n- รองก๊อกใหม่และเปลี่ยนสักหลาด","ja":"- タンポ調整\n- コルク交換","zh-CN":"- 垫片调整\n- 软木更换"}'::jsonb),
  ('baritone', 'standard', 5250, '{"en":"- Pad adjustment\n- Cork replacement\n- Pad replacement\n- Body cleaning\n- Spring replacement","th":"- ปรับหน้านวม\n- เปลี่ยนจุกไม้ก๊อก\n- เปลี่ยนนวม\n- ทำความสะอาดตัวเครื่อง\n- เปลี่ยนสปริง","ja":"- タンポ調整\n- コルク交換\n- パッド交換\n- ボディクリーニング\n- バネ交換","zh-CN":"- 垫片调整\n- 软木更换\n- 垫片更换\n- 机身清洁\n- 弹簧更换"}'::jsonb),
  ('baritone', 'overhaul', 7500, '{"en":"- Pad adjustment\n- Cork replacement\n- Pad replacement\n- Body cleaning\n- Spring replacement\n- Felt replacement\n- Dent removal","th":"- ปรับหน้านวม\n- เปลี่ยนจุกไม้ก๊อก\n- เปลี่ยนนวม\n- ทำความสะอาดตัวเครื่อง\n- เปลี่ยนสปริง\n- รองก๊อกใหม่และเปลี่ยนสักหลาด\n- ขึ้นบุบ","ja":"- タンポ調整\n- コルク交換\n- タンポ交換\n- ボディクリーニング\n- バネ交換\n- フェルト交換\n- へこみ修正","zh-CN":"- 垫片调整\n- 软木更换\n- 垫片更换\n- 机身清洁\n- 弹簧更换\n- 毛毡更换\n- 凹陷修复"}'::jsonb),
  ('bassoon', 'standard', 3500, '{"en":"- Pad adjustment\n- Cork replacement\n- Pad replacement\n- Body cleaning\n- Spring replacement","th":"- ปรับหน้านวม\n- เปลี่ยนจุกไม้ก๊อก\n- เปลี่ยนนวม\n- ทำความสะอาดตัวเครื่อง\n- เปลี่ยนสปริง","ja":"- タンポ調整\n- コルク交換\n- タンポ交換\n- ボディクリーニング\n- バネ交換","zh-CN":"- 垫片调整\n- 软木更换\n- 垫片更换\n- 机身清洁\n- 弹簧更换"}'::jsonb),
  ('bassoon', 'overhaul', 5000, '{"en":"- Pad adjustment\n- Cork replacement\n- Pad replacement\n- Body cleaning\n- Spring replacement\n- Felt replacement\n- Dent removal","th":"- ปรับหน้านวม\n- เปลี่ยนจุกไม้ก๊อก\n- เปลี่ยนนวม\n- ทำความสะอาดตัวเครื่อง\n- เปลี่ยนสปริง\n- รองก๊อกใหม่และเปลี่ยนสักหลาด\n- ขึ้นบุบ","ja":"- タンポ調整\n- コルク交換\n- タンポ交換\n- ボディクリーニング\n- バネ交換\n- フェルト交換\n- へこみ修正","zh-CN":"- 垫片调整\n- 软木更换\n- 垫片更换\n- 机身清洁\n- 弹簧更换\n- 毛毡更换\n- 凹陷修复"}'::jsonb)
)
insert into public.repair_guide as current (instrument, service, reference_price_thb, details, version)
select instrument, service, reference_price_thb, details, 1 from page
on conflict (instrument, service) do update
set details = excluded.details || coalesce((
      select jsonb_object_agg(key, value) from jsonb_each(current.details)
      where btrim(value #>> '{}') <> ''), '{}'::jsonb),
    version = current.version + 1
where (excluded.details || coalesce((
      select jsonb_object_agg(key, value) from jsonb_each(current.details)
      where btrim(value #>> '{}') <> ''), '{}'::jsonb)) is distinct from current.details;

-- Result: one row per service, with the languages now filled.
select instrument, service, reference_price_thb, visible, version,
       (select string_agg(key, ', ' order by key) from jsonb_object_keys(details) key) as languages
from public.repair_guide
where service in ('basic', 'standard', 'overhaul')
order by instrument, service;

commit;
