begin;
do $$
declare
  client_role text;
begin
  foreach client_role in array array['anon', 'authenticated'] loop
    if has_table_privilege(client_role, 'public.repair_guide', 'select,insert,update,delete')
      or has_function_privilege(client_role, 'public.admin_set_repair_guide(text,text,integer,jsonb,bigint)', 'execute')
    then raise exception 'unexpected client access for %', client_role; end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.repair_guide'::regclass)
    then raise exception 'RLS disabled'; end if;
end;
$$;

set local role service_role;

do $$
begin
  if public.admin_set_repair_guide('alto','basic',1000,'{"en":"Service"}',0) <> 1
    then raise exception 'first insert failed'; end if;
  if public.admin_set_repair_guide('alto','basic',999,'{}',0) <> 0
    then raise exception 'duplicate insert accepted'; end if;
  if public.admin_set_repair_guide('alto','basic',null,'{"th":"ตรวจเช็ก"}',1) <> 2
    then raise exception 'quote-only update failed'; end if;
  if public.admin_set_repair_guide('alto','basic',999,'{}',1) <> 0
    then raise exception 'stale edit accepted'; end if;
  if not exists (select from public.repair_guide where instrument='alto' and service='basic'
    and version=2 and reference_price_thb is null and details='{"th":"ตรวจเช็ก"}')
    then raise exception 'incorrect saved contents'; end if;
  begin
    perform public.admin_set_repair_guide('bassoon','basic',1000,'{}',0);
    raise exception 'unsupported combination accepted';
  exception when check_violation then null; end;
  begin
    perform public.admin_set_repair_guide('alto','basic',-1,'{}',2);
    raise exception 'negative price accepted';
  exception when check_violation then null; end;
  begin
    perform public.admin_set_repair_guide('alto','basic',1000,'{"unknown":"text"}',2);
    raise exception 'unknown locale accepted';
  exception when check_violation then null; end;
  begin
    perform public.admin_set_repair_guide('alto','basic',1000,'{"en":null}',2);
    raise exception 'invalid detail accepted';
  exception when check_violation then null; end;
end;
$$;
rollback;
