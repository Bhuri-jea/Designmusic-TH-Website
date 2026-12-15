-- The owner chooses, service by service, which repair services carry the Popular badge on the
-- Repair Services page. The saxophone Standard services had the badge hard-coded, so they start marked.
alter table public.repair_guide add column popular boolean not null default false;
update public.repair_guide set popular = true where service = 'standard' and instrument in ('soprano','alto','tenor','baritone');

drop function public.admin_save_repair_service(text,text,integer,jsonb,bigint,jsonb,boolean);
create function public.admin_save_repair_service(
  p_instrument text, p_service text, p_reference_price_thb integer, p_details jsonb,
  p_expected_version bigint, p_names jsonb, p_visible boolean, p_popular boolean
) returns bigint language plpgsql security invoker set search_path = '' as $$
declare saved_version bigint;
begin
  -- Match the booking operation even before a legacy pair has an override row.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('repair-service:'||p_instrument||':'||p_service,0));
  if p_expected_version = 0 then
    insert into public.repair_guide (instrument,service,reference_price_thb,details,version,names,visible,popular)
    values (p_instrument,p_service,p_reference_price_thb,p_details,1,p_names,p_visible,p_popular)
    on conflict (instrument,service) do nothing
    returning version into saved_version;
  else
    update public.repair_guide
    set reference_price_thb=p_reference_price_thb,details=p_details,version=version+1,names=p_names,visible=p_visible,popular=p_popular
    where instrument=p_instrument and service=p_service and version=p_expected_version
    returning version into saved_version;
  end if;
  return coalesce(saved_version,0);
end;
$$;
revoke all on function public.admin_save_repair_service(text,text,integer,jsonb,bigint,jsonb,boolean,boolean)
  from public,anon,authenticated;
grant execute on function public.admin_save_repair_service(text,text,integer,jsonb,bigint,jsonb,boolean,boolean) to service_role;

notify pgrst, 'reload schema';
