begin;

-- Hard-delete a SKU only when nothing has ever used it: no order lines, no stock
-- reservations and no reserved units. Anything else must be archived instead so that
-- order history stays intact. A published product must keep at least one active SKU.
create or replace function public.admin_delete_catalog_sku(p_catalog_sku_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare inv public.inventory%rowtype;
begin
  select * into inv from public.inventory where catalog_sku_id = p_catalog_sku_id for update;
  if not found then raise exception 'sku_not_found' using errcode = 'P0002'; end if;
  if inv.reserved > 0
     or exists (select 1 from public.order_items where sku = inv.sku)
     or exists (select 1 from public.stock_reservations where sku = inv.sku) then
    raise exception 'sku_in_use' using errcode = '23503';
  end if;
  if inv.product_id is not null
     and inv.lifecycle = 'active'
     and exists (select 1 from public.catalog_products where id = inv.product_id and lifecycle = 'published')
     and not exists (select 1 from public.inventory
                     where product_id = inv.product_id and lifecycle = 'active' and catalog_sku_id <> p_catalog_sku_id) then
    raise exception 'last_active_sku' using errcode = '23514';
  end if;
  delete from public.inventory where catalog_sku_id = p_catalog_sku_id;
end $$;

revoke all on function public.admin_delete_catalog_sku(uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_catalog_sku(uuid) to service_role;

-- Make the new function visible to the API immediately.
notify pgrst, 'reload schema';

commit;
