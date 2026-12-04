import Stripe from 'stripe';
import {requireAdmin} from './admin.ts';
import {getEnv} from './env.ts';
import {paymentCredentials} from './payments.ts';
import {HttpError,errorResponse,jsonResponse} from './http.ts';

export const expectedStripeAccountId='acct_1USVca1uAoHrvdIe';
export type StripeAccountStatusDependencies={
 admin:(request:Request)=>Promise<unknown>;
 env:(name:string)=>string|undefined;
 readCurrentAccount:(key:string)=>Promise<unknown>;
};
export const stripeAccountStatusDependencies:StripeAccountStatusDependencies={
 admin:requireAdmin,
 env:getEnv,
 readCurrentAccount:key=>new Stripe(key).accounts.retrieveCurrent({}, {timeout:5000,maxNetworkRetries:0}),
};

const object=(value:unknown):Record<string,any>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,any>:null;
function countryCode(value:unknown):string|null{return typeof value==='string'&&/^[A-Za-z]{2}$/.test(value)?value.toUpperCase():null;}
function currencyCode(value:unknown):string|null{return typeof value==='string'&&/^[A-Za-z]{3}$/.test(value)?value.toLowerCase():null;}
function capability(value:unknown):boolean|null{
 if(value==='active')return true;
 if(['inactive','pending','unrequested','rejected'].includes(String(value)))return false;
 return null;
}
function requirementsClear(value:unknown):boolean|null{
 const requirements=object(value);if(!requirements)return null;
 if(typeof requirements.disabled_reason==='string'&&requirements.disabled_reason.length>0)return false;
 if(requirements.disabled_reason!==undefined&&requirements.disabled_reason!==null)return null;
 const keys=['currently_due','past_due','pending_verification'] as const;
 for(const key of keys)if(Array.isArray(requirements[key])&&requirements[key].length>0)return false;
 if(requirements.disabled_reason!==null||keys.some(key=>!Array.isArray(requirements[key])))return null;
 return true;
}
function booleanOrNull(value:unknown):boolean|null{return typeof value==='boolean'?value:null;}
function deploymentModeMatches(mode:'live'|'test',environment:string|undefined):boolean|null{
 if(environment==='production')return mode==='live';
 if(environment==='preview'||environment==='development')return mode==='test';
 return null;
}

export async function stripeAccountStatus(request:Request,deps:StripeAccountStatusDependencies=stripeAccountStatusDependencies){
 await deps.admin(request);
 const credentials=paymentCredentials(deps.env);
 let raw:unknown;
 try{raw=await deps.readCurrentAccount(credentials.key);}catch{throw new HttpError(503,'stripe_account_status_unavailable');}
 const account=object(raw);
 if(!account||typeof account.id!=='string'||!account.id)throw new HttpError(503,'stripe_account_status_unavailable');
 const mode=credentials.live?'live':'test';
 return {
  accountMatches:account.id===expectedStripeAccountId,
  mode,
  modeMatches:deploymentModeMatches(mode,deps.env('VERCEL_ENV')),
  country:countryCode(account.country),
  defaultCurrency:currencyCode(account.default_currency),
  chargesEnabled:booleanOrNull(account.charges_enabled),
  payoutsEnabled:booleanOrNull(account.payouts_enabled),
  cardPaymentsActive:capability(object(account.capabilities)?.card_payments),
  requirementsClear:requirementsClear(account.requirements),
 };
}

export async function stripeAccountStatusResponse(request:Request,deps:StripeAccountStatusDependencies=stripeAccountStatusDependencies):Promise<Response>{
 try{return jsonResponse(await stripeAccountStatus(request,deps));}
 catch(error){return errorResponse(error);}
}
