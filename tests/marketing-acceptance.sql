-- Run in the Supabase SQL Editor after migration 20261223000001_marketing_design.sql. Everything is rolled back.
begin;
do $$
declare a uuid; b uuid; c uuid; campaign uuid; total integer; failed boolean; tok uuid; v text := 'fixture-terms';
begin
 insert into public.customers(google_subject,email,name) values('mkt-a','same@example.invalid','A') returning id,marketing_token into a,tok;
 insert into public.customers(google_subject,email,name) values('mkt-b','SAME@example.invalid','B') returning id into b;
 insert into public.customers(google_subject,email,name) values('mkt-c','c@example.invalid','C') returning id into c;
 perform public.record_customer_consent(a,v,true,'th'); perform public.record_customer_consent(b,v,true,'th'); perform public.record_customer_consent(c,v,false,'th');
 assert (public.marketing_recipient_counts(v)->>'all')::int=1,'one mail per address, only members who agreed';
 campaign := public.admin_save_marketing_campaign(null,'Hi','Words','all','{"theme":"sale"}','fixture');
 failed:=false; begin perform public.admin_schedule_marketing_campaign(campaign,null,5,v,'fixture'); exception when sqlstate '40001' then failed:=true; end;
 assert failed,'a wrong recipient count stops the send';
 perform public.admin_schedule_marketing_campaign(campaign,null,1,v,'fixture');
 total := public.enqueue_due_marketing_campaigns(v);
 assert total=1 and public.enqueue_due_marketing_campaigns(v)=0,'queued once';
 assert (select payload->'design'->>'theme' from public.outbox where topic='marketing_email' and dedupe_key like 'campaign:'||campaign||'%')='sale','the design travels with the email';
 failed:=false; begin perform public.admin_save_marketing_campaign(campaign,'x','y','all',null,'fixture'); exception when sqlstate '23514' then failed:=true; end;
 assert failed,'a sent campaign is locked';
 select c2.marketing_token into tok from public.outbox o2 join public.customers c2 on c2.marketing_token=(o2.payload->>'unsubscribeToken')::uuid where o2.dedupe_key like 'campaign:'||campaign||'%';
 assert public.marketing_token_opted_in(tok,campaign,v),'still wanted';
 perform public.unsubscribe_marketing(tok);
 assert not public.marketing_token_opted_in(tok,campaign,v),'skipped after unsubscribing';
 assert (select waiting from public.marketing_campaign_progress() p where p.campaign_id=campaign)=1,'progress';
 perform public.admin_cancel_marketing_campaign(campaign,'fixture');
end $$;
rollback;
