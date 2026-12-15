begin;

-- Adds the clarinet as one repair/booking instrument (no soprano/bass split).
-- Apply this migration BEFORE deploying the app version that offers the clarinet.

-- 1) Allow the new instrument in both tables.
do $$
declare c record;
begin
  for c in
    select conrelid::regclass::text as tbl, conname from pg_constraint
    where contype = 'c' and conrelid in ('public.bookings'::regclass, 'public.repair_guide'::regclass)
      and pg_get_constraintdef(oid) like '%instrument%' and pg_get_constraintdef(oid) like '%soprano%'
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;
alter table public.bookings add constraint bookings_instrument_check
  check (instrument in ('soprano','alto','tenor','baritone','bassoon','clarinet','other'));
alter table public.repair_guide add constraint repair_guide_instrument_check
  check (instrument in ('soprano','alto','tenor','baritone','bassoon','clarinet','other'));

-- 2) Let create_booking accept it (same function as before, only the instrument list differs).
create or replace function public.create_booking(
 p_customer_id uuid, p_request_key uuid, p_fingerprint text,
 p_start_at timestamptz, p_end_at timestamptz, p_instrument text,
 p_service text, p_contact_name text, p_contact_information text,
 p_notes text, p_locale text default 'en', p_contact_phone text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare existing public.bookings; created public.bookings; customer public.customers; snapshot jsonb; repair_entry public.repair_guide;
begin
 if p_customer_id is null or p_request_key is null or p_fingerprint !~ '^[0-9a-f]{64}$'
    or p_start_at is null or not isfinite(p_start_at) or p_end_at <> p_start_at + interval '1 hour'
    or p_instrument not in ('soprano','alto','tenor','baritone','bassoon','clarinet','other')
    or p_service is null or (p_service not in ('basic','standard','overhaul','assessment')
       and p_service !~ '^custom-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') or (p_instrument='bassoon' and p_service='basic')
    or p_contact_name is null or length(btrim(p_contact_name)) not between 1 and 120
    or translate(p_contact_name,chr(9)||chr(10)||chr(13),'') ~ '[[:cntrl:]]'
    or p_contact_information is null or length(btrim(p_contact_information)) not between 1 and 500
    or translate(p_contact_information,chr(9)||chr(10)||chr(13),'') ~ '[[:cntrl:]]'
    or (p_contact_phone is not null and (btrim(p_contact_phone) !~ '^[0-9+()./ -]{6,30}$' or btrim(p_contact_phone) !~ '[0-9].*[0-9].*[0-9].*[0-9].*[0-9].*[0-9]'))
    or p_notes is null or length(p_notes)>2000 or translate(p_notes,chr(9)||chr(10)||chr(13),'') ~ '[[:cntrl:]]'
    or p_locale not in ('en','ja','zh-CN','th') then raise exception 'invalid_booking' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_customer_id::text||':'||p_request_key::text,0));
 select * into existing from public.bookings where customer_id=p_customer_id and request_key=p_request_key for update;
 if found then
  if existing.fingerprint<>p_fingerprint then raise exception 'booking_request_key_conflict' using errcode='23505',constraint='bookings_customer_request_key'; end if;
  return public.booking_record(existing.id);
 end if;
 -- Idempotent retries return above even if the service has since been hidden.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('repair-service:'||p_instrument||':'||p_service,0));
 select * into repair_entry from public.repair_guide where instrument=p_instrument and service=p_service;
 if repair_entry.visible = false or (p_service like 'custom-%' and repair_entry.service is null) then
  raise exception 'repair_service_unavailable' using errcode='RPS01';
 end if;
 if not public.booking_slot_allowed(p_start_at,p_end_at) then raise exception 'invalid_booking_slot' using errcode='22023'; end if;
 select * into customer from public.customers where id=p_customer_id for share;
 if not found then raise exception 'customer_not_found' using errcode='P0002'; end if;
 snapshot:=jsonb_build_object('name',btrim(p_contact_name),'email',customer.email,'contactName',btrim(p_contact_name),'contactInformation',btrim(p_contact_information),'contactPhone',coalesce(btrim(p_contact_phone),''),'accountEmail',customer.email);
 if repair_entry.names <> '{}'::jsonb then
  snapshot := snapshot || jsonb_build_object('repairServiceName',coalesce(
   repair_entry.names->>p_locale, repair_entry.names->>'th', repair_entry.names->>'en',
   repair_entry.names->>'ja', repair_entry.names->>'zh-CN'));
 end if;
 insert into public.bookings(customer_id,request_key,fingerprint,start_at,end_at,instrument,service,notes,locale,customer_snapshot)
 values(p_customer_id,p_request_key,p_fingerprint,p_start_at,p_end_at,p_instrument,p_service,p_notes,p_locale,snapshot) returning * into created;
 insert into public.outbox(topic,dedupe_key,payload)
 select topic,'booking:'||created.id||':'||audience,
  jsonb_build_object('bookingId',created.id,'startAt',created.start_at,'endAt',created.end_at,'timeZone','Asia/Bangkok','customer',snapshot,
   'instrument',created.instrument,'service',created.service,'notes',created.notes,'locale',created.locale,
   'recipient',case when audience='buyer' then customer.email else null end)
 from (values ('booking_buyer','buyer'),('booking_seller','seller'),('booking_google','google')) jobs(topic,audience)
 on conflict(dedupe_key) do nothing;
 return public.booking_record(created.id);
end; $$;
revoke all on function public.create_booking(uuid,uuid,text,timestamptz,timestamptz,text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.create_booking(uuid,uuid,text,timestamptz,timestamptz,text,text,text,text,text,text,text) to service_role;

-- 3) Give the clarinet the same repair services the alto saxophone offers today
--    (same names and order, no price and no details yet: fill them in under Admin > Repair guide).
--    Existing clarinet rows are never overwritten.
insert into public.repair_guide (instrument, service, reference_price_thb, details, version, names, visible)
select 'clarinet', service, null, '{}'::jsonb, 1, names, true
from public.repair_guide
where instrument = 'alto' and service like 'custom-%' and visible
on conflict (instrument, service) do nothing;

-- Fallback when the alto list is empty: the standard six services.
insert into public.repair_guide (instrument, service, reference_price_thb, details, version, names, visible)
select 'clarinet', service.id, null, '{}'::jsonb, 1, service.names::jsonb, true
from (values
  ('custom-7a1e0001-0000-4000-8000-000000000001','{"th": "เปลี่ยนก็อกคอ", "en": "Neck cork replacement", "ja": "ネックコルクの交換", "zh-CN": "更换颈管软木"}'),
  ('custom-7a1e0002-0000-4000-8000-000000000002','{"th": "เปลี่ยนสปริง", "en": "Spring replacement", "ja": "スプリングの交換", "zh-CN": "更换弹簧"}'),
  ('custom-7a1e0003-0000-4000-8000-000000000003','{"th": "ปรับบาลานซ์เบื้องต้น", "en": "Basic balance adjustment", "ja": "基本バランス調整", "zh-CN": "基础平衡调整"}'),
  ('custom-7a1e0004-0000-4000-8000-000000000004','{"th": "ปรับบาลานซ์ทั้งเครื่อง", "en": "Full-instrument balance adjustment", "ja": "全体バランス調整", "zh-CN": "整支乐器平衡调整"}'),
  ('custom-7a1e0005-0000-4000-8000-000000000005','{"th": "ล้างขัดปรับบาลานซ์ทั้งเครื่อง", "en": "Wash, polish and full-instrument balance adjustment", "ja": "洗浄・研磨・全体バランス調整", "zh-CN": "清洗抛光及整支乐器平衡调整"}'),
  ('custom-7a1e0006-0000-4000-8000-000000000006','{"th": "Overhaul", "en": "Overhaul", "ja": "オーバーホール", "zh-CN": "全面翻修"}')
) as service(id, names)
where not exists (select 1 from public.repair_guide where instrument = 'clarinet')
on conflict (instrument, service) do nothing;

commit;
