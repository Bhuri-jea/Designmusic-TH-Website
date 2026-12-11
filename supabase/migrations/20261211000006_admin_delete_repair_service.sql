begin;

-- Permanently remove a custom repair service. Built-in services (basic/standard/overhaul)
-- cannot be deleted because the site always shows them by default; hide them instead.
-- Existing bookings keep the service name in their own snapshot, so history is unaffected.
create function public.admin_delete_repair_service(
  p_instrument text, p_service text, p_expected_version bigint
) returns bigint language plpgsql security invoker set search_path = '' as $$
declare deleted_version bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('repair-service:'||p_instrument||':'||p_service,0));
  if p_service not like 'custom-%' then raise exception 'repair_service_not_deletable' using errcode='22023'; end if;
  delete from public.repair_guide
  where instrument=p_instrument and service=p_service and version=p_expected_version
  returning version into deleted_version;
  return coalesce(deleted_version,0);
end;
$$;
revoke all on function public.admin_delete_repair_service(text,text,bigint) from public,anon,authenticated;
grant execute on function public.admin_delete_repair_service(text,text,bigint) to service_role;

-- Make the new function visible to the API immediately.
notify pgrst, 'reload schema';

commit;
