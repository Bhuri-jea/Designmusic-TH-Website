begin;

-- Only explicit overrides are stored. An absent row uses the booking guide's version-zero defaults.
create table public.repair_guide (
  instrument text not null check (instrument in ('soprano','alto','tenor','baritone','bassoon','other')),
  service text not null check (service in ('basic','standard','overhaul')),
  reference_price_thb integer check (reference_price_thb between 1 and 10000000),
  details jsonb not null check (
    jsonb_typeof(details) = 'object'
    and details - array['en','th','ja','zh-CN'] = '{}'::jsonb
    and (not details ? 'en' or (jsonb_typeof(details->'en') = 'string' and length(details->>'en') <= 2000))
    and (not details ? 'th' or (jsonb_typeof(details->'th') = 'string' and length(details->>'th') <= 2000))
    and (not details ? 'ja' or (jsonb_typeof(details->'ja') = 'string' and length(details->>'ja') <= 2000))
    and (not details ? 'zh-CN' or (jsonb_typeof(details->'zh-CN') = 'string' and length(details->>'zh-CN') <= 2000))
  ),
  version bigint not null check (version between 1 and 9007199254740991),
  primary key (instrument,service),
  check (instrument <> 'bassoon' or service <> 'basic')
);
alter table public.repair_guide enable row level security;
revoke all on public.repair_guide from public, anon, authenticated, service_role;
grant select, insert, update on public.repair_guide to service_role;

-- A conditional write checks the caller's version under PostgreSQL's row lock.
-- A conflicting insert or stale update returns zero. Neither can overwrite a newer edit.
create function public.admin_set_repair_guide(
  p_instrument text, p_service text, p_reference_price_thb integer, p_details jsonb, p_expected_version bigint
) returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  saved_version bigint;
begin
  if p_expected_version = 0 then
    insert into public.repair_guide (instrument, service, reference_price_thb, details, version)
    values (p_instrument, p_service, p_reference_price_thb, p_details, 1)
    on conflict (instrument, service) do nothing
    returning version into saved_version;
  else
    update public.repair_guide
    set reference_price_thb = p_reference_price_thb, details = p_details, version = version + 1
    where instrument = p_instrument and service = p_service and version = p_expected_version
    returning version into saved_version;
  end if;
  return coalesce(saved_version, 0);
end;
$$;
revoke all on function public.admin_set_repair_guide(text,text,integer,jsonb,bigint) from public, anon, authenticated;
grant execute on function public.admin_set_repair_guide(text,text,integer,jsonb,bigint) to service_role;

commit;
