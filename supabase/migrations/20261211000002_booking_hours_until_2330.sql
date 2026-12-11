begin;

-- Opening hours can now be adjusted from 08:00 up to 23:30 (previously 08:00-19:30).
create or replace function public.admin_set_booking_hours(p_weekly_hours jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare day_entry record; slot_entry record;
begin
  if jsonb_typeof(p_weekly_hours) is distinct from 'object' then
    raise exception 'invalid_booking_hours' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_weekly_hours)) <> 7 then
    raise exception 'invalid_booking_hours' using errcode = '22023';
  end if;
  for day_entry in select key, value from jsonb_each(p_weekly_hours) loop
    if day_entry.key !~ '^[0-6]$' or jsonb_typeof(day_entry.value) is distinct from 'object' then
      raise exception 'invalid_booking_hours' using errcode = '22023';
    end if;
    for slot_entry in select key, value from jsonb_each(day_entry.value) loop
      if slot_entry.key !~ '^(0[8-9]|1[0-9]|2[0-3]):(00|30)$'
         or slot_entry.value not in ('"available"'::jsonb, '"contact_directly"'::jsonb) then
        raise exception 'invalid_booking_hours' using errcode = '22023';
      end if;
    end loop;
  end loop;
  insert into public.booking_settings(singleton, weekly_hours, updated_at)
  values (true, p_weekly_hours, now())
  on conflict (singleton) do update set weekly_hours = excluded.weekly_hours, updated_at = now();
  return p_weekly_hours;
end;
$$;

create or replace function public.admin_set_booking_date(p_date date, p_hours jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare entry record;
begin
 if p_date is null
    or p_date < (now() at time zone 'Asia/Bangkok')::date
    or p_date > ((now() at time zone 'Asia/Bangkok')::date + interval '2 months')::date then
  raise exception 'invalid_booking_date' using errcode='22023';
 end if;
 if p_hours is null then
  delete from public.booking_day_overrides where booking_date=p_date;
 else
  if jsonb_typeof(p_hours) is distinct from 'object' then raise exception 'invalid_booking_hours' using errcode='22023'; end if;
  for entry in select key, value from jsonb_each(p_hours) loop
   if entry.key !~ '^(0[8-9]|1[0-9]|2[0-3]):(00|30)$'
      or entry.value not in ('"available"'::jsonb, '"contact_directly"'::jsonb) then
    raise exception 'invalid_booking_hours' using errcode='22023';
   end if;
  end loop;
  insert into public.booking_day_overrides(booking_date, hours) values(p_date, p_hours)
  on conflict(booking_date) do update set hours=excluded.hours, updated_at=now();
 end if;
 return public.booking_date_hours();
end;
$$;

commit;
