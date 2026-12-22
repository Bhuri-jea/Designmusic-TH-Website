import { consentSummary, isUnsubscribeToken, needsConsent, parseConsentBody, parseMarketingBody, TERMS_VERSION, type ConsentLocale } from '../consent.ts';
import { requireCustomer, type Customer } from './customer.ts';
import { errorResponse, HttpError, jsonResponse, readSameOriginJson } from './http.ts';
import { rpc } from './supabase.ts';
import { resolveCustomerRecord } from './customer.ts';

export type ConsentDependencies = {
  requireCustomer: (request: Request) => Promise<Customer>;
  recordConsent: (customerId: string, termsVersion: string, marketing: boolean, locale: ConsentLocale) => Promise<Customer>;
  setMarketing: (customerId: string, optIn: boolean, locale: ConsentLocale) => Promise<Customer>;
  unsubscribe: (token: string) => Promise<void>;
};

const defaults: ConsentDependencies = {
  requireCustomer,
  recordConsent: async (id, version, marketing, locale) => resolveCustomerRecord(await rpc('record_customer_consent', { p_customer_id: id, p_terms_version: version, p_marketing: marketing, p_locale: locale })),
  setMarketing: async (id, optIn, locale) => resolveCustomerRecord(await rpc('set_customer_marketing', { p_customer_id: id, p_opt_in: optIn, p_locale: locale })),
  unsubscribe: async token => { await rpc('unsubscribe_marketing', { p_token: token }); },
};

export function createConsentHandlers(deps: ConsentDependencies = defaults) {
  return {
    // Gate after sign-in: the member accepts the current terms and chooses whether to get promotions.
    accept: async (request: Request): Promise<Response> => {
      try {
        const customer = await deps.requireCustomer(request);
        const body = parseConsentBody(await readSameOriginJson(request));
        if (!body) throw new HttpError(400, 'invalid_consent');
        if (body.termsVersion !== TERMS_VERSION) throw new HttpError(409, 'terms_changed');
        return jsonResponse({ consent: consentSummary(await deps.recordConsent(customer.id, TERMS_VERSION, body.marketing, body.locale)) });
      } catch (error) { return errorResponse(error); }
    },
    // The switch on the profile page. Promotions can only be turned on by someone who accepted the current terms.
    marketing: async (request: Request): Promise<Response> => {
      try {
        const customer = await deps.requireCustomer(request);
        if (needsConsent(customer)) throw new HttpError(403, 'terms_required');
        const body = parseMarketingBody(await readSameOriginJson(request));
        if (!body) throw new HttpError(400, 'invalid_consent');
        return jsonResponse({ consent: consentSummary(await deps.setMarketing(customer.id, body.marketing, body.locale)) });
      } catch (error) { return errorResponse(error); }
    },
    // Link at the bottom of every promotional email. No sign-in: the token in the link identifies the member.
    unsubscribe: async (request: Request): Promise<Response> => {
      try {
        if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
        const token = new URL(request.url).searchParams.get('token');
        if (!isUnsubscribeToken(token)) throw new HttpError(400, 'invalid_token');
        await deps.unsubscribe(token);
        return jsonResponse({ ok: true });
      } catch (error) { return errorResponse(error); }
    },
  };
}
