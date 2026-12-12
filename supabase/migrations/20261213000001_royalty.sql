begin;

-- Royalty rules (editable in the admin page), settlement ledger and its order rows.
-- Product ids match order_items.product_id, which is the catalog slug.
create table if not exists public.royalty_rules (
  product_id text primary key check (product_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  active boolean not null default true,
  deduction_thb_minor bigint not null check (deduction_thb_minor >= 0),
  rate_numerator integer not null check (rate_numerator >= 0),
  rate_denominator integer not null check (rate_denominator >= 1),
  bonus_thb_minor bigint not null check (bonus_thb_minor >= 0),
  updated_at timestamptz not null default now(),
  updated_by text,
  check (rate_numerator <= rate_denominator)
);
create table if not exists public.royalty_settlements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  total_thb_minor bigint not null check (total_thb_minor >= 0),
  note text check (note is null or char_length(note) <= 200),
  created_by text not null
);
create table if not exists public.royalty_settlement_orders (
  settlement_id uuid not null references public.royalty_settlements(id),
  order_id uuid not null unique references public.orders(id),
  royalty_thb_minor bigint not null check (royalty_thb_minor >= 0),
  rules_snapshot jsonb not null
);

alter table public.royalty_rules enable row level security;
alter table public.royalty_settlements enable row level security;
alter table public.royalty_settlement_orders enable row level security;
revoke all on public.royalty_rules, public.royalty_settlements, public.royalty_settlement_orders from public, anon, authenticated;
grant all on public.royalty_rules, public.royalty_settlements, public.royalty_settlement_orders to service_role;

insert into public.royalty_rules (product_id, active, deduction_thb_minor, rate_numerator, rate_denominator, bonus_thb_minor, updated_by) values
 ('shakuhachi', true, 150000, 13, 30, 40000, 'migration'),
 ('shakuhachi-mouthpiece', true, 15000, 13, 30, 0, 'migration')
on conflict (product_id) do nothing;

create or replace function public.admin_save_royalty_rule(p_rule jsonb, p_actor text)
returns void language plpgsql security definer set search_path='' as $$
begin
  insert into public.royalty_rules (product_id, active, deduction_thb_minor, rate_numerator, rate_denominator, bonus_thb_minor, updated_at, updated_by)
  values (p_rule->>'productId', (p_rule->>'active')::boolean, (p_rule->>'deductionMinor')::bigint,
          (p_rule->>'numerator')::int, (p_rule->>'denominator')::int, (p_rule->>'bonusMinor')::bigint, now(), p_actor)
  on conflict (product_id) do update set active = excluded.active, deduction_thb_minor = excluded.deduction_thb_minor,
    rate_numerator = excluded.rate_numerator, rate_denominator = excluded.rate_denominator,
    bonus_thb_minor = excluded.bonus_thb_minor, updated_at = now(), updated_by = excluded.updated_by;
end $$;

create or replace function public.admin_delete_royalty_rule(p_product_id text)
returns void language sql security definer set search_path='' as $$
  delete from public.royalty_rules where product_id = p_product_id;
$$;

-- p_orders: [{"orderId": uuid, "royaltyMinor": bigint, "rules": jsonb}]
-- Raises 23505 when an order is already settled (unique order_id) and 23514 when an order is not paid.
create or replace function public.admin_record_royalty_settlement(p_orders jsonb, p_note text, p_actor text)
returns uuid language plpgsql security definer set search_path='' as $$
declare sid uuid; item jsonb; total bigint := 0;
begin
  if jsonb_typeof(p_orders) <> 'array' or jsonb_array_length(p_orders) = 0 then
    raise exception 'no_orders' using errcode = '22023';
  end if;
  for item in select value from jsonb_array_elements(p_orders) loop
    total := total + (item->>'royaltyMinor')::bigint;
  end loop;
  insert into public.royalty_settlements (total_thb_minor, note, created_by) values (total, nullif(btrim(p_note), ''), p_actor)
    returning id into sid;
  for item in select value from jsonb_array_elements(p_orders) loop
    perform 1 from public.orders where id = (item->>'orderId')::uuid and status = 'paid' for share;
    if not found then raise exception 'order_not_paid' using errcode = '23514'; end if;
    insert into public.royalty_settlement_orders (settlement_id, order_id, royalty_thb_minor, rules_snapshot)
      values (sid, (item->>'orderId')::uuid, (item->>'royaltyMinor')::bigint, coalesce(item->'rules', '[]'::jsonb));
  end loop;
  return sid;
end $$;

revoke all on function public.admin_save_royalty_rule(jsonb, text), public.admin_delete_royalty_rule(text),
  public.admin_record_royalty_settlement(jsonb, text, text) from public, anon, authenticated;
grant execute on function public.admin_save_royalty_rule(jsonb, text), public.admin_delete_royalty_rule(text),
  public.admin_record_royalty_settlement(jsonb, text, text) to service_role;

notify pgrst, 'reload schema';

commit;
