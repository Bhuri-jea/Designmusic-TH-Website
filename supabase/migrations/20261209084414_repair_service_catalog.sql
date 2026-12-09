begin;

alter table public.repair_guide
  add column names jsonb not null default '{}'::jsonb,
  add column visible boolean not null default true,
  drop constraint repair_guide_service_check,
  add constraint repair_guide_service_check check (
    service in ('basic','standard','overhaul') or
    (service ~ '^custom-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' and names <> '{}'::jsonb)
  ),
  add constraint repair_guide_names_check check (
    jsonb_typeof(names) = 'object' and names - array['en','th','ja','zh-CN'] = '{}'::jsonb
    and (not names ? 'en' or (jsonb_typeof(names->'en') = 'string' and length(btrim(names->>'en')) between 1 and 100))
    and (not names ? 'th' or (jsonb_typeof(names->'th') = 'string' and length(btrim(names->>'th')) between 1 and 100))
    and (not names ? 'ja' or (jsonb_typeof(names->'ja') = 'string' and length(btrim(names->>'ja')) between 1 and 100))
    and (not names ? 'zh-CN' or (jsonb_typeof(names->'zh-CN') = 'string' and length(btrim(names->>'zh-CN')) between 1 and 100))
  );

alter table public.bookings
  drop constraint bookings_service_check,
  add constraint bookings_service_check check (
    service in ('basic','standard','overhaul','assessment') or
    service ~ '^custom-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  );

create function public.admin_save_repair_service(
  p_instrument text, p_service text, p_reference_price_thb integer, p_details jsonb,
  p_expected_version bigint, p_names jsonb, p_visible boolean
) returns bigint language plpgsql security invoker set search_path = '' as $$
declare saved_version bigint;
begin
  -- Match the booking operation even before a legacy pair has an override row.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('repair-service:'||p_instrument||':'||p_service,0));
  if p_expected_version = 0 then
    insert into public.repair_guide (instrument,service,reference_price_thb,details,version,names,visible)
    values (p_instrument,p_service,p_reference_price_thb,p_details,1,p_names,p_visible)
    on conflict (instrument,service) do nothing
    returning version into saved_version;
  else
    update public.repair_guide
    set reference_price_thb=p_reference_price_thb,details=p_details,version=version+1,names=p_names,visible=p_visible
    where instrument=p_instrument and service=p_service and version=p_expected_version
    returning version into saved_version;
  end if;
  return coalesce(saved_version,0);
end;
$$;
revoke all on function public.admin_save_repair_service(text,text,integer,jsonb,bigint,jsonb,boolean)
  from public,anon,authenticated;
grant execute on function public.admin_save_repair_service(text,text,integer,jsonb,bigint,jsonb,boolean) to service_role;

create or replace function public.booking_record(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
 select jsonb_build_object(
  'id', id, 'customerId', customer_id, 'requestKey', request_key, 'fingerprint', fingerprint,
  'startAt', start_at, 'endAt', end_at, 'instrument', instrument, 'service', service,
  'notes', notes, 'locale', locale, 'serviceName', customer_snapshot->>'repairServiceName', 'status', status, 'createdAt', created_at,
  'cancelledBy', cancelled_by, 'cancellationReason', cancellation_reason
 ) from public.bookings where id = p_id;
$$;

create or replace function public.create_booking(
 p_customer_id uuid, p_request_key uuid, p_fingerprint text,
 p_start_at timestamptz, p_end_at timestamptz, p_instrument text,
 p_service text, p_contact_name text, p_contact_information text,
 p_notes text, p_locale text default 'en'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare existing public.bookings; created public.bookings; customer public.customers; snapshot jsonb; repair_entry public.repair_guide;
begin
 if p_customer_id is null or p_request_key is null or p_fingerprint !~ '^[0-9a-f]{64}$'
    or p_start_at is null or not isfinite(p_start_at) or p_end_at <> p_start_at + interval '1 hour'
    or p_instrument not in ('soprano','alto','tenor','baritone','bassoon','other')
    or p_service is null or (p_service not in ('basic','standard','overhaul','assessment')
       and p_service !~ '^custom-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') or (p_instrument='bassoon' and p_service='basic')
    or p_contact_name is null or length(btrim(p_contact_name)) not between 1 and 120
    or translate(p_contact_name,chr(9)||chr(10)||chr(13),'') ~ '[[:cntrl:]]'
    or p_contact_information is null or length(btrim(p_contact_information)) not between 1 and 500
    or translate(p_contact_information,chr(9)||chr(10)||chr(13),'') ~ '[[:cntrl:]]'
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
 snapshot:=jsonb_build_object('name',btrim(p_contact_name),'email',customer.email,'contactName',btrim(p_contact_name),'contactInformation',btrim(p_contact_information),'accountEmail',customer.email);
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
revoke all on function public.create_booking(uuid,uuid,text,timestamptz,timestamptz,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.create_booking(uuid,uuid,text,timestamptz,timestamptz,text,text,text,text,text,text) to service_role;

commit;
