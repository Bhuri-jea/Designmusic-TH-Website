begin;

-- Replace the old RPC signature so every caller must opt in explicitly to
-- amending a paid cancellation whose restock selection was made while pending.
drop function public.begin_order_cancellation(uuid,text,jsonb,text,text);
create function public.begin_order_cancellation(
 p_order_id uuid,p_reason text,p_restock jsonb,p_actor text,p_expected_status text default null,
 p_confirm_restock_review boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders;s public.shipments;c public.order_cancellations;r record;qty integer;amendable boolean;
begin
 if coalesce(btrim(p_reason),'')='' or length(p_reason)>1000 or coalesce(btrim(p_actor),'')=''
  or jsonb_typeof(p_restock)<>'object' or p_restock is null then raise exception 'invalid_cancellation' using errcode='22023';end if;
 select * into o from public.orders where id=p_order_id for update;
 if not found then raise exception 'order_not_found' using errcode='P0002';end if;
 if p_expected_status in ('pending','failed') and o.status in ('paid','review') then
  return jsonb_build_object('restockReviewRequired',true,'order',public.order_record(p_order_id));
 end if;
 select * into c from public.order_cancellations where order_id=p_order_id for update;
 select * into s from public.shipments where order_id=p_order_id for update;
 amendable:=c.id is not null and c.restock_review_required and o.status='paid' and s.status is distinct from 'shipped'
  and o.cancellation_status in ('requested','review') and c.refund_amount is null and c.refund_id is null and not c.restock_applied;
 if amendable and (p_confirm_restock_review is distinct from true or p_expected_status is distinct from 'paid') then
  return jsonb_build_object('restockReviewRequired',true,'order',public.order_record(p_order_id));
 end if;
 if c.id is not null then
  if c.reason<>btrim(p_reason) or c.restock<>p_restock and not amendable then
   raise exception 'cancellation_changed' using errcode='23514';end if;
  if not amendable then return to_jsonb(c)||jsonb_build_object('order',public.order_record(p_order_id));end if;
 else
  if s.status='shipped' or not (
   o.status in ('paid','pending','failed') and o.cancellation_status='none'
   or o.status='paid' and o.cancellation_status in ('requested','review')
     and exists(select 1 from public.order_refunds where order_id=p_order_id)
   or o.status='review' and o.paid_at is not null and o.cancellation_status='review'
  ) then raise exception 'order_not_cancellable' using errcode='23514';end if;
 end if;
 for r in select key,value from jsonb_each(p_restock) loop
  if r.value::text !~ '^[0-9]+$' then raise exception 'invalid_restock' using errcode='22023';end if;
  select quantity into qty from public.order_items where order_id=p_order_id and sku=r.key;
  if qty is null or (r.value::text)::integer>qty or o.status<>'paid' and (r.value::text)::integer>0 then
   raise exception 'invalid_restock' using errcode='22023';end if;
 end loop;
 if c.id is not null then
  update public.order_cancellations set restock=p_restock,restock_review_required=false,actor=p_actor,updated_at=now()
   where order_id=p_order_id returning * into c;
 else
  insert into public.order_cancellations(order_id,reason,restock,actor,restock_review_required)
   values(p_order_id,btrim(p_reason),p_restock,p_actor,o.status in ('pending','failed')) returning * into c;
 end if;
 update public.orders set cancellation_status='requested',cancellation_reason=btrim(p_reason) where id=p_order_id;
 update public.shipments set hold=true,hold_reason=btrim(p_reason) where order_id=p_order_id;
 return to_jsonb(c)||jsonb_build_object('order',public.order_record(p_order_id));
end $$;

revoke all on function public.begin_order_cancellation(uuid,text,jsonb,text,text,boolean) from public,anon,authenticated;
grant execute on function public.begin_order_cancellation(uuid,text,jsonb,text,text,boolean) to service_role;
notify pgrst,'reload schema';
commit;
