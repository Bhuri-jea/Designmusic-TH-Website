begin;

-- Built-in services (basic/standard/overhaul) always exist as defaults in the site code, so
-- "deleting" one is recorded as a tombstone row: deleted = true and visible = false. Deleted
-- services disappear from the admin list and the public pages and can no longer be booked.
-- Custom services are still removed from the table outright.
alter table public.repair_guide add column deleted boolean not null default false;

drop function if exists public.admin_delete_repair_service(text,text,bigint);
create function public.admin_delete_repair_service(
  p_instrument text, p_service text, p_expected_version bigint
) returns bigint language plpgsql security invoker set search_path = '' as $$
declare result_version bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('repair-service:'||p_instrument||':'||p_service,0));
  if p_service like 'custom-%' then
    delete from public.repair_guide
    where instrument=p_instrument and service=p_service and version=p_expected_version
    returning version into result_version;
  elsif p_expected_version = 0 then
    insert into public.repair_guide (instrument,service,reference_price_thb,details,version,names,visible,deleted)
    values (p_instrument,p_service,null,'{}'::jsonb,1,'{}'::jsonb,false,true)
    on conflict (instrument,service) do nothing
    returning version into result_version;
  else
    update public.repair_guide
    set deleted=true,visible=false,version=version+1
    where instrument=p_instrument and service=p_service and version=p_expected_version
    returning version into result_version;
  end if;
  return coalesce(result_version,0);
end;
$$;
revoke all on function public.admin_delete_repair_service(text,text,bigint) from public,anon,authenticated;
grant execute on function public.admin_delete_repair_service(text,text,bigint) to service_role;

-- Deleting custom services needs the delete privilege that the table never granted.
grant delete on public.repair_guide to service_role;

notify pgrst, 'reload schema';

commit;
