import type {APIRoute} from 'astro';
import {stripeAccountStatusResponse} from '../../../lib/server/stripe-account-status.ts';

export const prerender=false;
export const GET:APIRoute=({request})=>stripeAccountStatusResponse(request);
