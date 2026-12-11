begin;

-- New SKU sales method: "online_inquiry" (ask the shop directly through its online
-- contact channels). It is not purchasable on the website, like reservation_only,
-- so it needs no price or stock to be published.
do $$
declare c record;
begin
 for c in select conname from pg_constraint
  where conrelid='public.inventory'::regclass and contype='c'
    and pg_get_constraintdef(oid) like '%sales_mode%' and pg_get_constraintdef(oid) like '%reservation_only%'
 loop
  execute format('alter table public.inventory drop constraint %I',c.conname);
 end loop;
end $$;

alter table public.inventory add constraint inventory_sales_mode_check
 check(sales_mode in('checkout','reservation_only','online_inquiry'));
alter table public.inventory add constraint inventory_catalog_values
 check(product_lifecycle<>'published' or sales_mode in('reservation_only','online_inquiry') or (price_usd_minor between 1 and 1000000000 and price_jpy between 1 and 1000000000 and price_thb_minor between 1 and 1000000000 and weight_grams between 1 and 30000));

commit;
