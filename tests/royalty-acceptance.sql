-- Run in the Supabase SQL Editor after migration 20261213000001_royalty.sql. Everything is rolled back.
begin;
do $$
declare customer uuid; paid uuid; unpaid uuid; sid uuid; failed boolean;
begin
 insert into public.customers(google_subject,email,name) values('royalty-fixture','royalty@example.invalid','Fixture') returning id into customer;
 insert into public.orders(customer_id,request_key,fingerprint,currency,locale,amount_total,shipping_minor,status,fulfillment_method,expires_at,checkout_parameters)
  values(customer,gen_random_uuid(),'royalty-paid','thb','th',1000,0,'paid','ems_local',now()+interval '1 day','{}') returning id into paid;
 insert into public.orders(customer_id,request_key,fingerprint,currency,locale,amount_total,shipping_minor,status,fulfillment_method,expires_at,checkout_parameters)
  values(customer,gen_random_uuid(),'royalty-pending','thb','th',1000,0,'pending','ems_local',now()+interval '1 day','{}') returning id into unpaid;

 sid := public.admin_record_royalty_settlement(jsonb_build_array(jsonb_build_object('orderId',paid,'royaltyMinor',4000,'rules','[]'::jsonb)),'fixture','acceptance');
 assert (select total_thb_minor from public.royalty_settlements where id=sid) = 4000, 'settlement total';

 failed := false;
 begin perform public.admin_record_royalty_settlement(jsonb_build_array(jsonb_build_object('orderId',paid,'royaltyMinor',4000)),null,'acceptance');
 exception when unique_violation then failed := true; end;
 assert failed, 'second settlement of the same order must raise 23505';

 failed := false;
 begin perform public.admin_record_royalty_settlement(jsonb_build_array(jsonb_build_object('orderId',unpaid,'royaltyMinor',1)),null,'acceptance');
 exception when sqlstate '23514' then failed := true; end;
 assert failed, 'unpaid order must raise 23514';

 perform public.admin_save_royalty_rule('{"productId":"fixture-product","active":true,"deductionMinor":100,"numerator":1,"denominator":2,"bonusMinor":5}','acceptance');
 assert (select rate_denominator from public.royalty_rules where product_id='fixture-product') = 2, 'rule saved';
 perform public.admin_save_royalty_rule('{"productId":"fixture-product","active":false,"deductionMinor":100,"numerator":1,"denominator":2,"bonusMinor":5}','acceptance');
 assert (select active from public.royalty_rules where product_id='fixture-product') = false, 'rule updated';
 perform public.admin_delete_royalty_rule('fixture-product');
 assert not exists (select 1 from public.royalty_rules where product_id='fixture-product'), 'rule deleted';
 assert (select count(*) from public.royalty_rules where product_id in ('shakuhachi','shakuhachi-mouthpiece')) = 2, 'seed rules present';
end $$;
rollback;
