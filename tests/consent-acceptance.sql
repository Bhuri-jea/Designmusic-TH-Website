-- Run in the Supabase SQL Editor after migration 20261222000001_member_consent.sql. Everything is rolled back.
begin;
do $$
declare c public.customers; tok uuid; failed boolean;
begin
 insert into public.customers(google_subject,email,name) values('consent-fixture','consent@example.invalid','Fixture') returning * into c;
 assert not c.marketing_opt_in and c.terms_version is null, 'a new member has accepted nothing and is not opted in';
 tok := c.marketing_token;
 assert tok is not null, 'every member has an unsubscribe token';

 c := public.record_customer_consent(c.id, '2026-12-22', true, 'th');
 assert c.terms_version = '2026-12-22' and c.marketing_opt_in and c.marketing_locale = 'th', 'consent recorded';
 assert (select count(*) from public.customer_consent_log where customer_id = c.id) = 2, 'terms and marketing logged';

 c := public.set_customer_marketing(c.id, false, 'en');
 assert not c.marketing_opt_in, 'switched off in the profile';
 c := public.set_customer_marketing(c.id, true, 'en');
 assert c.marketing_opt_in, 'switched on in the profile';

 assert public.unsubscribe_marketing(tok), 'unsubscribe answers true';
 assert not (select marketing_opt_in from public.customers where id = c.id), 'unsubscribed by the email link';
 assert public.unsubscribe_marketing(tok), 'repeating it is harmless';
 assert public.unsubscribe_marketing(gen_random_uuid()), 'an unknown token gives the same answer';
 assert (select count(*) from public.customer_consent_log where customer_id = c.id and source = 'email_link') = 1, 'one email_link entry';

 failed := false;
 begin perform public.record_customer_consent(c.id, '', true, 'th'); exception when sqlstate '22023' then failed := true; end;
 assert failed, 'an empty terms version is refused';
 failed := false;
 begin perform public.set_customer_marketing(c.id, true, 'fr'); exception when sqlstate '22023' then failed := true; end;
 assert failed, 'an unknown language is refused';
end $$;
rollback;
