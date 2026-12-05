begin;
create or replace function public.admin_approve_shipping_quote(
 p_id uuid,p_shipping_amount bigint,p_shipping_thb_minor bigint,p_note text,p_actor text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare q public.shipping_quotes;
begin
 if p_shipping_amount is null or p_shipping_amount<=0 or p_shipping_thb_minor is null or p_shipping_thb_minor<=0
    or p_shipping_thb_minor>100000000 or p_note is null or length(p_note)>1000 or coalesce(btrim(p_actor),'')='' then
  raise exception 'invalid_shipping_quote' using errcode='22023';
 end if;
 select * into q from public.shipping_quotes where id=p_id for update;
 if not found or q.order_id is not null or q.status='cancelled' or q.expires_at<=now() then
  raise exception 'shipping_quote_not_editable' using errcode='23514';
 end if;
 update public.shipping_quotes set status='quoted',shipping_amount=p_shipping_amount,shipping_thb_minor=p_shipping_thb_minor,
 seller_note=btrim(p_note),approved_by=p_actor,version=version+1,expires_at=now()+interval '7 days' where id=p_id returning * into q;
 insert into public.outbox(topic,dedupe_key,payload)
 select 'shipping_quote_buyer','shipping-quote:'||q.id||':approved:'||q.version,
 jsonb_build_object('quoteId',q.id,'version',q.version,'recipient',c.email,'customer',jsonb_build_object('name',q.recipient->>'name','email',c.email),
 'locale',q.locale,'currency',q.currency,'amountTotal',q.subtotal+q.shipping_amount,'shippingAmount',q.shipping_amount,
 'shippingService',public.shipping_quote_record(q.id)->>'shippingService','expiresAt',q.expires_at)
 from public.customers c where c.id=q.customer_id;
 return public.shipping_quote_record(p_id);
end;
$$;
revoke all on function public.admin_approve_shipping_quote(uuid,bigint,bigint,text,text) from public,anon,authenticated;
grant execute on function public.admin_approve_shipping_quote(uuid,bigint,bigint,text,text) to service_role;
commit;
