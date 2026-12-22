-- Run in the Supabase SQL Editor after migrations 20261213000001_royalty.sql and 20261217000001_share_payees.sql. Everything is rolled back.
begin;
do $$
declare customer uuid; paid uuid; unpaid uuid; sid uuid; failed boolean; first_person constant uuid := '00000000-0000-4000-8000-000000000001'; other uuid := gen_random_uuid();
begin
 insert into public.customers(google_subject,email,name) values('royalty-fixture','royalty@example.invalid','Fixture') returning id into customer;
 insert into public.orders(customer_id,request_key,fingerprint,currency,locale,amount_total,shipping_minor,status,fulfillment_method,expires_at,checkout_parameters)
  values(customer,gen_random_uuid(),'royalty-paid','thb','th',1000,0,'paid','ems_local',now()+interval '1 day','{}') returning id into paid;
 insert into public.orders(customer_id,request_key,fingerprint,currency,locale,amount_total,shipping_minor,status,fulfillment_method,expires_at,checkout_parameters)
  values(customer,gen_random_uuid(),'royalty-pending','thb','th',1000,0,'pending','ems_local',now()+interval '1 day','{}') returning id into unpaid;

 assert exists (select 1 from public.royalty_payees where id = first_person and name = 'ภูรี'), 'first person present';
 perform public.admin_save_royalty_payee(jsonb_build_object('id', other, 'name', 'Fixture person', 'active', true), 'acceptance');
 assert (select name from public.royalty_payees where id = other) = 'Fixture person', 'person saved';

 sid := public.admin_record_royalty_settlement(first_person, jsonb_build_array(jsonb_build_object('orderId',paid,'royaltyMinor',4000,'rules','[]'::jsonb)),'fixture','acceptance');
 assert (select total_thb_minor from public.royalty_settlements where id=sid) = 4000, 'settlement total';
 assert (select payee_id from public.royalty_settlement_orders where settlement_id=sid) = first_person, 'settlement belongs to the person';

 failed := false;
 begin perform public.admin_record_royalty_settlement(first_person, jsonb_build_array(jsonb_build_object('orderId',paid,'royaltyMinor',4000)),null,'acceptance');
 exception when unique_violation then failed := true; end;
 assert failed, 'second settlement of the same order for the same person must raise 23505';

 perform public.admin_record_royalty_settlement(other, jsonb_build_array(jsonb_build_object('orderId',paid,'royaltyMinor',100)),null,'acceptance');
 assert (select count(*) from public.royalty_settlement_orders where order_id = paid) = 2, 'the same order can be settled once per person';

 failed := false;
 begin perform public.admin_record_royalty_settlement(first_person, jsonb_build_array(jsonb_build_object('orderId',unpaid,'royaltyMinor',1)),null,'acceptance');
 exception when sqlstate '23514' then failed := true; end;
 assert failed, 'unpaid order must raise 23514';

 perform public.admin_save_royalty_rule(jsonb_build_object('payeeId', other, 'productId','fixture-product','active',true,'formula','share * 0.1'),'acceptance');
 assert (select formula from public.royalty_rules where payee_id = other and product_id='fixture-product') = 'share * 0.1', 'rule saved';
 perform public.admin_save_royalty_rule(jsonb_build_object('payeeId', other, 'productId','fixture-product','active',false,'formula','share * 0.2'),'acceptance');
 assert (select active from public.royalty_rules where payee_id = other and product_id='fixture-product') = false, 'rule updated';
 perform public.admin_delete_royalty_rule(other, 'fixture-product');
 assert not exists (select 1 from public.royalty_rules where product_id='fixture-product'), 'rule deleted';
 assert (select count(*) from public.royalty_rules where payee_id = first_person and product_id in ('shakuhachi','shakuhachi-mouthpiece')) = 2, 'old rules moved to the first person';
 assert (select formula from public.royalty_rules where payee_id = first_person and product_id = 'shakuhachi') like '%share%', 'old shakuhachi rule became a typed formula';

 failed := false;
 begin perform public.admin_delete_royalty_payee(other);
 exception when foreign_key_violation then failed := true; end;
 assert failed, 'a person with settlements cannot be deleted (23503)';
end $$;
rollback;
