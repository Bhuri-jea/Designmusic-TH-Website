begin;

do $$
declare
  customer_id uuid;
  request_id uuid := gen_random_uuid();
  service_id text := 'custom-9a7c4b2e-1b65-4755-a64c-23592fd3fcd1';
  start_time timestamptz := (date_trunc('week', now() at time zone 'Asia/Bangkok') + interval '7 days 10 hours') at time zone 'Asia/Bangkok';
  booking jsonb;
begin
  if has_function_privilege('authenticated', 'public.admin_save_repair_service(text,text,integer,jsonb,bigint,jsonb,boolean)', 'execute') then
    raise exception 'customer must not have catalog write access';
  end if;
  insert into public.customers(google_subject,email,name)
    values ('repair-catalog-sql-test', 'repair@example.test', 'Test customer') returning id into customer_id;

  if public.admin_save_repair_service('alto',service_id,900,'{}',0,'{"th":"เปลี่ยนนวม"}',true) <> 1 then
    raise exception 'unable to create a custom service';
  end if;
  booking := public.create_booking(customer_id,request_id,repeat('1',64),start_time,start_time+interval '1 hour',
    'alto',service_id,'Test customer','Contact','', 'th');
  if booking->>'serviceName' <> 'เปลี่ยนนวม' then raise exception 'booking lacks the historical service name'; end if;

  if public.admin_save_repair_service('alto',service_id,950,'{}',1,'{"th":"เปลี่ยนนวมใหม่"}',false) <> 2
     or public.admin_save_repair_service('alto',service_id,950,'{}',1,'{"th":"แก้ไขเก่า"}',true) <> 0 then
    raise exception 'visibility or stale write check failed';
  end if;
  if public.create_booking(customer_id,request_id,repeat('1',64),start_time,start_time+interval '1 hour',
     'alto',service_id,'Test customer','Contact','','th')->>'id' <> booking->>'id' then
    raise exception 'the original booking was lost after hiding the service';
  end if;

  begin
    perform public.create_booking(customer_id,gen_random_uuid(),repeat('2',64),start_time+interval '1 hour',
      start_time+interval '2 hours','alto',service_id,'Test customer','Contact','','th');
    raise exception 'hidden service was bookable';
  exception when sqlstate 'RPS01' then null;
  end;
  begin
    perform public.create_booking(customer_id,gen_random_uuid(),repeat('3',64),start_time+interval '1 hour',
      start_time+interval '2 hours','tenor',service_id,'Test customer','Contact','','th');
    raise exception 'service was bookable for the wrong instrument';
  exception when sqlstate 'RPS01' then null;
  end;

  perform public.admin_save_repair_service('alto','standard',3500,'{}',0,'{}',false);
  begin
    perform public.create_booking(customer_id,gen_random_uuid(),repeat('4',64),start_time+interval '1 hour',
      start_time+interval '2 hours','alto','standard','Test customer','Contact','','th');
    raise exception 'hidden built-in service was bookable';
  exception when sqlstate 'RPS01' then null;
  end;
end $$;

rollback;
