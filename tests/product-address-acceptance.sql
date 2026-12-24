-- Run in the Supabase SQL Editor after migration 20261224000001_product_address.sql. Everything is rolled back.
begin;
do $$
declare p uuid; other uuid; payload jsonb; failed boolean; c uuid; o uuid; q uuid; camp uuid; dc uuid;
begin
 p := public.admin_create_catalog_product();
 payload := jsonb_build_object('id',p,'slug','fixture-old','collectionSlug',null,'translations',(select jsonb_agg(jsonb_build_object('locale',l,'name','N','badge','','shortDescription','S','description','D')) from unnest(array['en','th','ja','zh-CN']) l),
  'images','[{"url":"https://x.invalid/a.jpg","alt":"","position":0,"primary":true}]'::jsonb,'optionGroups','[]'::jsonb,
  'skus','[{"sku":"fixture-sku","optionValueCodes":[],"onHand":5,"usd":10,"jpy":1000,"thb":300,"weightKg":0.1,"salesMode":"checkout","lifecycle":"active"}]'::jsonb);
 perform public.admin_save_catalog_product(payload);
 payload := jsonb_set(payload,'{skus,0,id}',(select to_jsonb(catalog_sku_id) from public.inventory where sku='fixture-sku'));
 perform public.admin_save_catalog_product(jsonb_set(payload,'{slug}','"fixture-first"'));
 assert (select original_slug from public.catalog_products where id=p) is null,'before the first publication a change leaves no trace';
 perform public.admin_save_catalog_product(payload);
 perform public.admin_set_catalog_lifecycle(p,'published');
 failed:=false; begin perform public.admin_save_catalog_product(jsonb_set(payload,'{slug}','"fixture-new"')); exception when sqlstate '23514' then failed:=true; end;
 assert failed,'a product on the shop keeps its address';

 insert into public.customers(google_subject,email,name) values('address-fixture','a@example.invalid','A') returning id into c;
 insert into public.orders(customer_id,request_key,fingerprint,currency,locale,amount_total,expires_at,checkout_parameters,fulfillment_method) values(c,gen_random_uuid(),'x','thb','th',30000,now(),'{}','ems_local') returning id into o;
 insert into public.order_items(order_id,sku,product_id,variant,quantity,name,unit_amount) values(o,'fixture-sku','fixture-old','fixture-sku',1,'N',30000);
 perform public.admin_save_royalty_rule(jsonb_build_object('payeeId',(select id from public.royalty_payees limit 1),'productId','fixture-old','active',true,'formula','share * 0.1'),'fixture');
 dc := public.admin_save_discount_code(null,'FIXADDR',10,null,array['shakuhachi','fixture-old'],true,true,null,null,null,true,true,'fixture');
 camp := public.admin_save_marketing_campaign(null,'S','B','all','{"theme":"sale","preheader":"","blocks":[{"type":"text","title":"fixture-old","text":""},{"type":"products","title":"","slugs":["a","fixture-old"]},{"type":"button","label":"x","link":"/product/fixture-old"}]}','fixture');
 insert into public.shipping_quotes(customer_id,request_key,fingerprint,cart_fingerprint,currency,locale,items,subtotal,weight_grams,country,address,recipient)
  values(c,gen_random_uuid(),repeat('a',64),repeat('b',64),'thb','th','[{"sku":"fixture-sku","productId":"fixture-old","quantity":1,"unitAmount":30000}]',30000,3000,'TH','{"line1":"1","city":"B","postal_code":"1","country":"TH"}','{"name":"A"}') returning id into q;

 perform public.admin_set_catalog_lifecycle(p,'archived');
 payload := jsonb_set(jsonb_set(payload,'{slug}','"fixture-new"'),'{skus,0,lifecycle}','"active"');
 failed:=false; begin perform public.admin_save_catalog_product(payload); exception when sqlstate 'SL001' then failed:=true; end;
 assert failed,'an open shipping quote is finished first';
 update public.shipping_quotes set status='cancelled' where id=q;
 perform public.admin_save_catalog_product(payload);
 perform public.admin_set_catalog_lifecycle(p,'draft'); perform public.admin_set_catalog_lifecycle(p,'published');
 assert (select slug='fixture-new' and original_slug='fixture-old' and lifecycle='published' from public.catalog_products where id=p),'published at the new address';
 assert not exists(select 1 from public.catalog_products where slug='fixture-old'),'nothing is left at the old one';
 assert (select product_slug from public.inventory where sku='fixture-sku')='fixture-new','stock follows';
 assert (select product_id from public.order_items where order_id=o)='fixture-new','past orders follow';
 assert exists(select 1 from public.royalty_rules where product_id='fixture-new') and not exists(select 1 from public.royalty_rules where product_id='fixture-old'),'the share formula follows';
 assert (select product_slugs from public.discount_codes where id=dc)=array['shakuhachi','fixture-new'],'the discount code follows';
 assert (select design->'blocks' from public.marketing_campaigns where id=camp)='[{"type":"text","title":"fixture-old","text":""},{"type":"products","title":"","slugs":["a","fixture-new"]},{"type":"button","label":"x","link":"/product/fixture-new"}]'::jsonb,'planned emails follow, typed words stay';
 other := public.admin_create_catalog_product();
 failed:=false; begin perform public.admin_save_catalog_product(jsonb_set(jsonb_set(jsonb_set(payload,'{id}',to_jsonb(other)),'{slug}','"fixture-old"'),'{skus}','[]')); exception when unique_violation then failed:=true; end;
 assert failed,'another product cannot take the first address';
 perform public.admin_set_catalog_lifecycle(p,'draft');
 perform public.admin_save_catalog_product(jsonb_set(payload,'{slug}','"fixture-third"'));
 assert (select original_slug from public.catalog_products where id=p)='fixture-old','the first address is remembered through several changes';
end $$;
rollback;
