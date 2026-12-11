begin;

-- New repair service list for saxophones (soprano, alto, tenor, baritone) and bassoon:
--   1 neck cork  2 spring  3 basic balance  4 full balance  5 wash/polish/full balance  6 overhaul
-- plus the built-in assessment, which stays booking-only. Every service starts at 1,000 THB with
-- no details yet, so admins can fill details in under Admin > Repair guide. Existing rows
-- (including any admin edits) are never overwritten.

-- 1) Hide the previous built-in services so only the new list is offered.
insert into public.repair_guide (instrument, service, reference_price_thb, details, version, names, visible)
select instrument, service, null, '{}'::jsonb, 1, '{}'::jsonb, false
from (values
  ('soprano','basic'),('soprano','standard'),('soprano','overhaul'),
  ('alto','basic'),('alto','standard'),('alto','overhaul'),
  ('tenor','basic'),('tenor','standard'),('tenor','overhaul'),
  ('baritone','basic'),('baritone','standard'),('baritone','overhaul'),
  ('bassoon','standard'),('bassoon','overhaul')
) as old_services(instrument, service)
on conflict (instrument, service) do update
  set visible = false, version = public.repair_guide.version + 1;

-- 2) Add the new services (ids sort in list order, which is the order they are shown).
insert into public.repair_guide (instrument, service, reference_price_thb, details, version, names, visible)
select instrument.id, service.id, 1000, '{}'::jsonb, 1, service.names::jsonb, true
from (values ('soprano'),('alto'),('tenor'),('baritone'),('bassoon')) as instrument(id)
cross join (values
  ('custom-7a1e0001-0000-4000-8000-000000000001','{"th": "เปลี่ยนก็อกคอ", "en": "Neck cork replacement", "ja": "ネックコルクの交換", "zh-CN": "更换颈管软木"}'),
  ('custom-7a1e0002-0000-4000-8000-000000000002','{"th": "เปลี่ยนสปริง", "en": "Spring replacement", "ja": "スプリングの交換", "zh-CN": "更换弹簧"}'),
  ('custom-7a1e0003-0000-4000-8000-000000000003','{"th": "ปรับบาลานซ์เบื้องต้น", "en": "Basic balance adjustment", "ja": "基本バランス調整", "zh-CN": "基础平衡调整"}'),
  ('custom-7a1e0004-0000-4000-8000-000000000004','{"th": "ปรับบาลานซ์ทั้งเครื่อง", "en": "Full-instrument balance adjustment", "ja": "全体バランス調整", "zh-CN": "整支乐器平衡调整"}'),
  ('custom-7a1e0005-0000-4000-8000-000000000005','{"th": "ล้างขัดปรับบาลานซ์ทั้งเครื่อง", "en": "Wash, polish and full-instrument balance adjustment", "ja": "洗浄・研磨・全体バランス調整", "zh-CN": "清洗抛光及整支乐器平衡调整"}'),
  ('custom-7a1e0006-0000-4000-8000-000000000006','{"th": "Overhaul", "en": "Overhaul", "ja": "オーバーホール", "zh-CN": "全面翻修"}')
) as service(id, names)
on conflict (instrument, service) do nothing;

commit;
