import test from 'node:test';import assert from 'node:assert/strict';
import {stripeAccountStatusResponse,expectedStripeAccountId,type StripeAccountStatusDependencies} from '../src/lib/server/stripe-account-status.ts';
import { HttpError } from '../src/lib/server/http.ts';

const completeAccount:any={id:expectedStripeAccountId,country:'TH',default_currency:'thb',charges_enabled:true,payouts_enabled:true,capabilities:{card_payments:'active'},requirements:{disabled_reason:null,currently_due:[],past_due:[],pending_verification:[]},business_profile:{name:'Do not expose'},external_accounts:{data:[{id:'ba_secret'}]}};
function fixture(){
 let account:any=structuredClone(completeAccount),adminMode='ok',providerError:Error|null=null;const calls:any[]=[];let envReads=0,providerReads=0;
 const envValues:Record<string,string|undefined>={STRIPE_SECRET_KEY:'sk_live_dummy_secret',STRIPE_WEBHOOK_SECRET:'whsec_dummy_secret',PAYMENT_LIVE_ENABLED:'true',PAYMENT_CHECKOUT_ENABLED:'false',VERCEL_ENV:'production'};
 const deps:StripeAccountStatusDependencies={admin:async()=>{calls.push(['admin']);if(adminMode!=='ok')throw new HttpError(adminMode==='unauthenticated'?401:403,adminMode);},env:name=>{envReads++;return envValues[name];},readCurrentAccount:async(key)=>{providerReads++;calls.push(['account',key]);if(providerError)throw providerError;return account;}};
 return {deps,calls,envValues,get envReads(){return envReads;},get providerReads(){return providerReads;},set account(value:any){account=value;},set adminMode(value:string){adminMode=value;},set providerError(value:Error|null){providerError=value;}};
}
const request=(suffix='')=>new Request(`https://shop.example.test/api/admin/stripe-account-status${suffix}`,{headers:{'Stripe-Account':'acct_untrusted','Stripe-Version':'1900-01-01'}});
const keys=['accountMatches','mode','modeMatches','country','defaultCurrency','chargesEnabled','payoutsEnabled','cardPaymentsActive','requirementsClear'];

test('admin authorization precedes credentials and provider reads',async()=>{
 for(const [status,message] of [[401,'unauthenticated'],[403,'forbidden']] as const){
  const f=fixture();f.adminMode=message;const response=await stripeAccountStatusResponse(request(),f.deps);
  assert.equal(response.status,status);assert.deepEqual(await response.json(),{error:message});assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal(f.envReads,0);assert.equal(f.providerReads,0);
 }
});

test('success response has only the approved projection and is private no-store while checkout is paused',async()=>{
 const f=fixture();const response=await stripeAccountStatusResponse(request('?account=attacker&api_key=attacker'),f.deps);
 const value=await response.json();assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');
 assert.deepEqual(Object.keys(value).sort(),[...keys].sort());
 assert.deepEqual(value,{accountMatches:true,mode:'live',modeMatches:true,country:'TH',defaultCurrency:'thb',chargesEnabled:true,payoutsEnabled:true,cardPaymentsActive:true,requirementsClear:true});
 assert.equal(f.calls[1][0],'account');assert.equal(f.calls[1][1],'sk_live_dummy_secret');
 assert.equal(JSON.stringify(value).includes('acct_'),false);assert.equal(JSON.stringify(value).includes('ba_secret'),false);assert.equal(JSON.stringify(value).includes('business_profile'),false);
});

test('wrong account and country are reported without exposing provider identifiers',async()=>{
 const f=fixture();f.account={...completeAccount,id:'acct_other',country:'JP'};const response=await stripeAccountStatusResponse(request(),f.deps);const value=await response.json();
 assert.equal(value.accountMatches,false);assert.equal(value.country,'JP');assert.equal('id' in value,false);
});

test('credential mode is compared with deployment environment',async()=>{
 const cases=[
  ['sk_test_dummy','production',false],['sk_live_dummy','preview',false],['sk_test_dummy','development',true],['sk_live_dummy','unknown',null],['rk_test_dummy','preview',true],
 ] as const;
 for(const [key,environment,expected] of cases){const f=fixture();f.envValues.STRIPE_SECRET_KEY=key;f.envValues.PAYMENT_LIVE_ENABLED='true';f.envValues.VERCEL_ENV=environment;const response=await stripeAccountStatusResponse(request(),f.deps);assert.equal((await response.json()).modeMatches,expected);}
});

test('malformed credentials return sanitized private errors without provider access',async()=>{
 const f=fixture();delete f.envValues.STRIPE_WEBHOOK_SECRET;const response=await stripeAccountStatusResponse(request(),f.deps);
 assert.equal(response.status,503);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.deepEqual(await response.json(),{error:'payment_configuration_unavailable'});assert.equal(f.providerReads,0);
});

test('provider exceptions and malformed accounts share a generic sanitized failure',async()=>{
 const f=fixture();f.providerError=new Error('stripe-secret-provider-text');let response=await stripeAccountStatusResponse(request(),f.deps);
 assert.equal(response.status,503);const malformedBody=await response.json();assert.deepEqual(malformedBody,{error:'stripe_account_status_unavailable'});
 f.providerError=null;f.account={country:'TH'};response=await stripeAccountStatusResponse(request(),f.deps);
 assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'stripe_account_status_unavailable'});
 assert.equal(JSON.stringify(malformedBody).includes('stripe-secret-provider-text'),false);
});

test('optional capability and requirement evidence stays unknown or reports known restrictions',async()=>{
 const f=fixture();f.account={...completeAccount,capabilities:{},requirements:{}};let response=await stripeAccountStatusResponse(request(),f.deps);let value=await response.json();
 assert.equal(value.cardPaymentsActive,null);assert.equal(value.requirementsClear,null);
 for(const status of ['inactive','pending','unrequested','rejected']){f.account={...completeAccount,capabilities:{card_payments:status}};response=await stripeAccountStatusResponse(request(),f.deps);assert.equal((await response.json()).cardPaymentsActive,false);}
 for(const requirements of [
  {...completeAccount.requirements,disabled_reason:'requirements.past_due'},
  {...completeAccount.requirements,currently_due:['individual.verification.document']},
  {...completeAccount.requirements,past_due:['company.tax_id']},
  {...completeAccount.requirements,pending_verification:['individual.verification.document']},
 ]){f.account={...completeAccount,requirements};response=await stripeAccountStatusResponse(request(),f.deps);assert.equal((await response.json()).requirementsClear,false);}
});

test('invalid provider ISO fields and missing booleans return null',async()=>{
 const f=fixture();f.account={...completeAccount,country:'Thailand',default_currency:'thailand',charges_enabled:'yes',payouts_enabled:null};const response=await stripeAccountStatusResponse(request(),f.deps);const value=await response.json();
 assert.equal(value.country,null);assert.equal(value.defaultCurrency,null);assert.equal(value.chargesEnabled,null);assert.equal(value.payoutsEnabled,null);
});

test('request headers and query parameters cannot influence the fixed account read',async()=>{
 const f=fixture();const response=await stripeAccountStatusResponse(request('?stripe_account=acct_wrong&key=sk_live_wrong'),f.deps);
 assert.equal((await response.json()).accountMatches,true);assert.equal(f.providerReads,1);assert.deepEqual(f.calls[1],['account','sk_live_dummy_secret']);
});
