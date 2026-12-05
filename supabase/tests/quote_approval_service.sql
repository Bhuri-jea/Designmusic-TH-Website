begin;
do $$
declare buyer uuid;q jsonb;saved jsonb;ord jsonb;lines jsonb;v_payload jsonb;
begin
 insert into public.customers(google_subject,email,name) values('quote-service-test','quote@example.test','Quote Buyer') returning id into buyer;
 update public.inventory set on_hand=10,reserved=0,price_usd_minor=1500,price_jpy=2500,price_thb_minor=20000,weight_grams=150 where sku='endplug-plain';
 lines:='[{"sku":"endplug-plain","productId":"saxophone-end-plug","variant":"plain","options":{},"quantity":1,"name":"End plug","unitAmount":1500}]';
 q:=public.create_shipping_quote(buyer,gen_random_uuid(),repeat('a',64),repeat('b',64),'usd','en',lines,1500,2500,'TH','{"line1":"1 Road","city":"Bangkok","postal_code":"10120","country":"TH"}','{"name":"Quote Buyer"}');
 saved:=public.admin_approve_shipping_quote_v2((q->>'id')::uuid,300,10000,'Domestic EMS','test-seller',35,current_date);
 select o.payload into v_payload from public.outbox o where topic='shipping_quote_buyer' and o.payload->>'quoteId'=q->>'id';
 if saved->>'shippingService'<>'ems_local' or v_payload->>'shippingService'<>'ems_local' then raise exception 'domestic quote notification/service mismatch';end if;
 ord:=public.reserve_order(buyer,(q->>'id')::uuid,repeat('c',64),'usd',lines,1800,'en',jsonb_build_object(
  'expiresAt',extract(epoch from now()+interval '1 hour')::bigint,'shippingCountry','TH','fulfillmentMethod','ems_local','shippingAmount',300,'estimatedWeightGrams',2500,
  'shippingQuoteId',q->>'id','shippingQuoteVersion',(saved->>'version')::integer,'shippingQuoteAddress',saved->'address','shippingQuoteRecipient',saved->'recipient','referenceThbRate',35));
 if (select fulfillment_method from public.orders where id=(ord->>'id')::uuid)<>'ems_local' then raise exception 'order does not retain domestic service';end if;
 if (select reserved from public.inventory where sku='endplug-plain')<>1 then raise exception 'approved quote did not reserve expected quantity';end if;
 begin perform public.cancel_shipping_quote((q->>'id')::uuid,buyer);raise exception 'payment-started quote cancellation accepted';exception when check_violation then null;end;
 q:=public.create_shipping_quote(buyer,gen_random_uuid(),repeat('d',64),repeat('e',64),'usd','en',lines,1500,2500,'JP','{"line1":"1 Road","city":"Tokyo","postal_code":"1000001","country":"JP"}','{"name":"Quote Buyer"}');
 saved:=public.admin_approve_shipping_quote_v2((q->>'id')::uuid,300,10000,'World EMS','test-seller',35,current_date);
 select o.payload into v_payload from public.outbox o where topic='shipping_quote_buyer' and o.payload->>'quoteId'=q->>'id';
 if saved->>'shippingService'<>'ems_world' or v_payload->>'shippingService'<>'ems_world' then raise exception 'international quote notification/service mismatch';end if;
end; $$;
rollback;
