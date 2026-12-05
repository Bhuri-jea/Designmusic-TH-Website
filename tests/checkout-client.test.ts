import test from 'node:test';
import assert from 'node:assert/strict';
import { canResumeOwnedOrder, isCheckoutOrderId, runCheckout, resumeHostedCheckout } from '../src/lib/checkout-client.ts';
import { addCartItem, bindOrder, emptyCart, restoreCart, retireSubmission, submitCart } from '../src/lib/cart-storage.ts';
import {ui} from '../src/i18n/ui.ts';

const orderId='22222222-2222-4222-8222-222222222222';
test('Checkout return permits resume only for an owned pending order with an attached session and no financial exception', () => {
 const pending = { status: 'pending', checkoutSessionId: 'cs_test_open', cancellationStatus: 'none' };
 assert.equal(isCheckoutOrderId(orderId), true);
 assert.equal(isCheckoutOrderId('-'.repeat(36)), false);
 assert.equal(canResumeOwnedOrder(pending), true);
 for (const change of [{ status: 'expired' }, { status: 'paid' }, { checkoutSessionId: null },
  { cancellationStatus: 'review' }, { refundStatus: 'pending' }, { refundedAmount: 100 }]) {
  assert.equal(canResumeOwnedOrder({ ...pending, ...change }), false);
 }
 assert.equal(canResumeOwnedOrder(null), false);
});
function fixture() {
 let state=addCartItem(emptyCart(),{productId:'saxophone-end-plug',variant:'plain',quantity:1});
 const bound:string[]=[];
 const cart={
  async submit(locale:'en'|'ja'|'th'|'zh-CN'){const result=await submitCart(state,locale);state=result.state;return result.request;},
  bind(key:string,id:string){state=bindOrder(state,key,id);bound.push(id);},
 };
 return {cart,bound,state:()=>state};
}
test('checkout sends a canonical submission and binds its owned order before navigation',async()=>{
 const f=fixture();let sent:any;
 const result=await runCheckout(f.cart,'ja',{country:'TH',method:'ems_local'},async(input,init)=>{assert.equal(input,'/api/checkout');sent=JSON.parse(String(init?.body));return new Response(JSON.stringify({orderId,url:'https://checkout.stripe.com/c/pay/test'}),{status:200});});
 assert.equal(result,'https://checkout.stripe.com/c/pay/test');
 assert.deepEqual(Object.keys(sent).sort(),['items','locale','requestKey','shippingCountry','shippingMethod']);
 assert.equal(sent.shippingCountry,'TH');assert.equal(sent.shippingMethod,'ems_local');
 assert.deepEqual(sent.items,[{productId:'saxophone-end-plug',variant:'plain',quantity:1}]);
 assert.equal(sent.locale,'ja');assert.equal(f.bound[0],orderId);assert.equal(f.state().attempts[0].orderId,orderId);
});

test('pending checkout resume accepts only its owned order and a Stripe hosted URL',async()=>{
 let sent:any;
 const url=await resumeHostedCheckout('22222222-2222-4222-8222-222222222222',async(input,init)=>{sent=JSON.parse(String(init?.body));assert.equal(input,'/api/orders/resume-checkout');return new Response(JSON.stringify({orderId:sent.orderId,url:'https://checkout.stripe.com/c/pay/resume'}),{status:200});});
 assert.equal(url,'https://checkout.stripe.com/c/pay/resume');
 assert.deepEqual(sent,{orderId:'22222222-2222-4222-8222-222222222222'});
 await assert.rejects(resumeHostedCheckout(sent.orderId,async()=>new Response(JSON.stringify({orderId:sent.orderId,url:'https://evil.example/pay'}),{status:200})),{code:'checkout_unavailable'});
 await assert.rejects(resumeHostedCheckout(sent.orderId,async()=>new Response(JSON.stringify({error:'checkout_expired'}),{status:409})),{code:'checkout_expired'});
});
test('failed requests preserve a retry key and never bind an order',async()=>{
 const f=fixture();const keys:string[]=[];
 for(let i=0;i<2;i++)await assert.rejects(runCheckout(f.cart,'en',{country:'TH',method:'ems_local'},async(_input,init)=>{keys.push(JSON.parse(String(init?.body)).requestKey);return new Response(JSON.stringify({error:'stock_unavailable'}),{status:409});}),{code:'stock_unavailable'});
 assert.equal(keys[0],keys[1]);assert.deepEqual(f.bound,[]);assert.equal(f.state().items.length,1);
});
test('checkout pause preserves the cart and request key for a later retry',async()=>{
 const f=fixture(),keys:string[]=[];
 for(let i=0;i<2;i++)await assert.rejects(runCheckout(f.cart,'en',{country:'TH',method:'ems_local'},async(_input,init)=>{keys.push(JSON.parse(String(init?.body)).requestKey);return new Response(JSON.stringify({error:'checkout_paused'}),{status:503});}),{code:'checkout_paused'});
 assert.equal(keys[0],keys[1]);assert.equal(f.state().items.length,1);assert.equal(f.state().attempts.length,1);assert.deepEqual(f.bound,[]);
 await assert.rejects(resumeHostedCheckout(orderId,async()=>new Response(JSON.stringify({error:'checkout_paused'}),{status:503})),{code:'checkout_paused'});
});
test('checkout pause notice is localized in all supported storefront languages',()=>{
 const messages=['en','ja','zh-CN','th'].map(locale=>ui[locale as keyof typeof ui]['flow.checkoutPaused']);
 const orderMessages=['en','ja','zh-CN','th'].map(locale=>ui[locale as keyof typeof ui]['flow.checkoutPausedOrder']);
 assert.ok([...messages,...orderMessages].every(message=>typeof message==='string'&&message.trim().length>0));assert.equal(new Set(messages).size,4);assert.equal(new Set(orderMessages).size,4);
});
test('malformed checkout response or failed binding never authorizes navigation',async()=>{
 const f=fixture();
 await assert.rejects(runCheckout(f.cart,'en',{country:'TH',method:'ems_local'},async()=>new Response(JSON.stringify({orderId,url:'https://evil.example/pay'}),{status:200})),{code:'checkout_unavailable'});
 assert.deepEqual(f.bound,[]);
 await assert.rejects(runCheckout({...f.cart,bind(){throw Error('storage_unavailable');}},'en',{country:'TH',method:'ems_local'},async()=>new Response(JSON.stringify({orderId,url:'https://checkout.stripe.com/pay'}),{status:200})),{message:'storage_unavailable'});
});
test('only verified expired checkout retires its key and retries once, preserving history and cart',async()=>{
 const f=fixture();const keys:string[]=[];
 const cart={...f.cart,retire(key:string){const state=f.state();Object.assign(state,retireSubmission(state,key));}};
 const url=await runCheckout(cart,'en',{country:'TH',method:'ems_local',amount:0},async(_input,init)=>{
  keys.push(JSON.parse(String(init?.body)).requestKey);
  return new Response(JSON.stringify(keys.length===1?{error:'checkout_expired'}:{orderId,url:'https://checkout.stripe.com/pay/new'}),{status:keys.length===1?409:200});
 });
 assert.equal(url,'https://checkout.stripe.com/pay/new');assert.notEqual(keys[0],keys[1]);assert.equal(f.state().attempts.length,2);assert.equal(f.state().items.length,1);
 assert.equal(restoreCart(JSON.stringify(f.state())).attempts[0].retired,true);
 for(const code of ['checkout_not_active','payment_confirmation_pending','checkout_requires_review']){
  let calls=0;await assert.rejects(runCheckout(cart,'en',{country:'TH',method:'ems_local'},async()=>{calls++;return new Response(JSON.stringify({error:code}),{status:409});}),{code});assert.equal(calls,1);
 }
 let expiredCalls=0;await assert.rejects(runCheckout(cart,'en',{country:'TH',method:'ems_local'},async()=>{expiredCalls++;return new Response(JSON.stringify({error:'checkout_expired'}),{status:409});}),{code:'checkout_expired'});assert.equal(expiredCalls,2);
});
