import test from 'node:test';import assert from 'node:assert/strict';
import {cancelOrder,reconcileRefunds,syncRefundEvent,type RefundDependencies} from '../src/lib/server/refunds.ts';
const id='22222222-2222-4222-8222-222222222222',operation='33333333-3333-4333-8333-333333333333';
function fixture(){
 const order:any={id,customerId:'buyer',requestKey:id,fingerprint:'hash',status:'paid',currency:'usd',amountTotal:2000,items:[{sku:'endplug-plain',quantity:1}],checkoutSessionId:'cs_test_order',checkoutParameters:{shippingAmount:500},shippingAmount:500};
 const calls:any[]=[];let creates=0,refunds:any[]=[],providerError=false,admin=true,recoverables:any[]=[];
 const charge:any={id:'ch_order',paid:true,status:'succeeded',amount:2000,amount_refunded:0,currency:'usd',disputed:false};
 const session:any={id:'cs_test_order',object:'checkout.session',mode:'payment',payment_status:'paid',livemode:false,status:'complete',currency:'usd',amount_total:2000,metadata:{order_id:id,customer_id:'buyer'},client_reference_id:id,payment_intent:{id:'pi_order',status:'succeeded',latest_charge:charge},created:Math.floor(Date.now()/1000)};
 const deps:RefundDependencies={admin:async()=>{if(!admin)throw Error('forbidden');return 'seller';},env:key=>({STRIPE_SECRET_KEY:'sk_test_example',STRIPE_WEBHOOK_SECRET:'whsec_example'}[key]),now:Date.now,select:async()=>[] as any,rpc:async(name,args)=>{calls.push([name,args]);if(name==='begin_order_cancellation')return {id:operation,created_at:new Date().toISOString(),order} as any;if(name==='recoverable_order_cancellations')return recoverables as any;if(name==='prepare_order_refund')return {refund_amount:2000} as any;if(name==='record_order_refund'){order.refundStatus=args.p_status;order.cancellationStatus=args.p_status==='succeeded'?'cancelled':'requested';return {...order} as any;}if(name==='order_record')return {...order} as any;return true as any;},stripe:()=>({checkout:{sessions:{retrieve:async()=>session,expire:async()=>({...session,status:'expired'}),list:async()=>({data:[session]})}},refunds:{list:async()=>({data:refunds,has_more:false}),create:async(params:any,options:any)=>{creates++;calls.push(['stripe.refund',params,options]);if(providerError)throw Error('provider-secret-message');const refund={id:'re_order',payment_intent:'pi_order',amount:2000,currency:'usd',status:'succeeded',created:Math.floor(Date.now()/1000),metadata:{cancellation_id:operation}};refunds=[refund];return refund;},retrieve:async()=>refunds[0]}} as any)};
 return {deps,order,session,charge,calls,get creates(){return creates;},set providerError(value:boolean){providerError=value;},set admin(value:boolean){admin=value;},set refunds(value:any[]){refunds=value;},set recoverables(value:any[]){recoverables=value;}};
}
const request=(origin='https://shop.test')=>new Request('https://shop.test/api/admin/order-cancellations',{method:'POST',headers:{origin}});
const body={orderId:id,reason:'Stock shortage',restock:{'endplug-plain':0}};
test('full cancellation freezes total, uses stable Stripe key, and retry does not refund again',async()=>{
 const f=fixture();assert.equal((await cancelOrder(request(),body,f.deps)).order.cancellationStatus,'cancelled');
 assert.equal(f.creates,1);const call=f.calls.find(call=>call[0]==='stripe.refund');assert.equal(call[1].amount,2000);assert.equal(call[2].idempotencyKey,'cancel-refund:'+operation);
 await cancelOrder(request(),body,f.deps);assert.equal(f.creates,1);
 assert.deepEqual(f.calls.find(call=>call[0]==='prepare_order_refund')[1],{p_order_id:id,p_amount:2000,p_merchandise:1500,p_shipping:500});
});
test('verified payment held for stock review can be refunded without restocking',async()=>{
 const f=fixture();f.order.status='review';f.order.cancellationStatus='requested';
 const result=await cancelOrder(request(),body,f.deps);
 assert.equal(result.order.refundStatus,'succeeded');
 assert.equal(f.creates,1);
 assert.equal(f.calls.filter(call=>call[0]==='apply_stripe_event').length,0);
});
test('paused customer checkout does not block an authorized seller refund',async()=>{
 const f=fixture();const originalEnv=f.deps.env;f.deps.env=(key:string)=>key==='PAYMENT_CHECKOUT_ENABLED'?'false':originalEnv(key);
 const result=await cancelOrder(request(),body,f.deps);
 assert.equal(result.order.refundStatus,'succeeded');assert.equal(f.creates,1);
 assert.ok(f.calls.some(call=>call[0]==='prepare_order_refund'));
});
test('auth, same-origin and reason validation run before money movement',async()=>{
 const f=fixture();f.admin=false;await assert.rejects(cancelOrder(request(),body,f.deps));f.admin=true;
 await assert.rejects(cancelOrder(request('https://evil.test'),body,f.deps));
 await assert.rejects(cancelOrder(request(),{...body,reason:''},f.deps));
 await assert.rejects(cancelOrder(request(),{...body,restock:{'endplug-plain':-1}},f.deps));assert.equal(f.creates,0);
});
test('uncertain provider failure keeps cancellation held and returns a redacted review error',async()=>{
 const f=fixture();f.providerError=true;await assert.rejects(cancelOrder(request(),body,f.deps),error=>(error as any).code==='cancellation_needs_review');
 assert.ok(f.calls.some(call=>call[0]==='review_order_cancellation'));assert.ok(!JSON.stringify(f.calls).includes('provider-secret-message'));
});
test('unattached payment cannot release stock or issue a refund',async()=>{
 const f=fixture();f.order.checkoutSessionId=null;const result=await cancelOrder(request(),body,f.deps);assert.equal(result.needsReview,true);assert.equal(f.creates,0);assert.ok(!f.calls.some(call=>call[0]==='finish_unpaid_cancellation'));
});
test('refund event verifies latest provider state before recording it',async()=>{
 const f=fixture();f.refunds=[{id:'re_external',payment_intent:'pi_order',amount:500,currency:'usd',status:'succeeded',created:Math.floor(Date.now()/1000),metadata:{}}];
 await syncRefundEvent({type:'refund.updated',data:{object:{id:'re_external',payment_intent:'pi_order',status:'pending'}}} as any,f.deps);
 assert.equal(f.calls.find(call=>call[0]==='record_order_refund')[1].p_status,'succeeded');
});
test('unpaid session is verified expired before reservations are released',async()=>{
 const f=fixture();f.order.status='pending';f.session.payment_status='unpaid';f.session.status='open';
 await cancelOrder(request(),body,f.deps);assert.equal(f.creates,0);assert.ok(f.calls.some(call=>call[0]==='apply_stripe_event'));assert.ok(f.calls.some(call=>call[0]==='finish_unpaid_cancellation'));
});

test('a seller-created SKU can be cancelled without another refund or restock',async()=>{
 const f=fixture();const dynamic={...body,restock:{'custom-sku-2026':0}};
 await cancelOrder(request(),dynamic,f.deps);
 assert.equal(f.creates,1);
 await cancelOrder(request(),dynamic,f.deps);
 assert.equal(f.creates,1);
});

test('a locally pending order with a verified charge requires a fresh restock review before cancellation',async()=>{
 const f=fixture();f.order.status='pending';
 const original=f.deps.rpc;f.deps.rpc=(async(name:string,args:Record<string,unknown>)=>{const result=await original(name,args);if(name==='apply_stripe_event')f.order.status='paid';return result;}) as typeof f.deps.rpc;
 await assert.rejects(cancelOrder(request(),body,f.deps),error=>(error as any).code==='cancellation_restock_review_required');
 assert.equal(f.order.status,'paid');assert.equal(f.creates,0);
 assert.ok(!f.calls.some(call=>call[0]==='begin_order_cancellation'));
 await cancelOrder(request(),{...body,restock:{'endplug-plain':1}},f.deps);
 assert.equal(f.calls.find(call=>call[0]==='begin_order_cancellation')[1].p_restock['endplug-plain'],1);
 assert.equal(f.creates,1);
});

test('an unverified pending charge cannot create a cancellation or commit inventory',async()=>{
 const f=fixture();f.order.status='pending';f.charge.disputed=true;
 await assert.rejects(cancelOrder(request(),body,f.deps),error=>(error as any).code==='cancellation_payment_unavailable');
 assert.equal(f.creates,0);assert.ok(!f.calls.some(call=>['begin_order_cancellation','apply_stripe_event'].includes(call[0])));
});

test('a provider read failure before cancellation leaves the order available for retry',async()=>{
 const f=fixture();f.order.status='pending';f.deps.stripe=()=>({checkout:{sessions:{retrieve:async()=>{throw Error('timeout');}}}} as any);
 await assert.rejects(cancelOrder(request(),body,f.deps),error=>(error as any).code==='cancellation_payment_unavailable');
 assert.ok(!f.calls.some(call=>['begin_order_cancellation','review_order_cancellation'].includes(call[0])));assert.equal(f.creates,0);
});

test('the database can reject a paid transition after an unpaid provider preflight without refunding',async()=>{
 const f=fixture();f.order.status='pending';f.session.payment_status='unpaid';f.session.status='open';
 const original=f.deps.rpc;f.deps.rpc=(async(name:string,args:Record<string,unknown>)=>{if(name==='begin_order_cancellation'){assert.equal(args.p_expected_status,'pending');return {restockReviewRequired:true,order:{...f.order,status:'paid'}};}return original(name,args);}) as typeof f.deps.rpc;
 await assert.rejects(cancelOrder(request(),body,f.deps),error=>(error as any).code==='cancellation_restock_review_required');assert.equal(f.creates,0);
});

test('seller review is explicit, paid-only, and passed as the sixth RPC argument',async()=>{
 const f=fixture();
 await cancelOrder(request(),body,f.deps);
 assert.equal(f.calls.find(call=>call[0]==='begin_order_cancellation')[1].p_confirm_restock_review,false);
 const approved={...body,expectedStatus:'paid',confirmRestockReview:true};
 await cancelOrder(request(),approved,f.deps);
 assert.equal(f.calls.filter(call=>call[0]==='begin_order_cancellation').at(-1)[1].p_confirm_restock_review,true);
 await assert.rejects(cancelOrder(request(),{...body,confirmRestockReview:'true'} as any,f.deps),error=>(error as any).code==='invalid_cancellation');
 await assert.rejects(cancelOrder(request(),{...body,confirmRestockReview:true} as any,f.deps),error=>(error as any).code==='invalid_cancellation');
});

test('scheduler stale paid read cannot approve restock review or count recovery',async()=>{
 const f=fixture();f.order.cancellationStatus='requested';
 f.recoverables=[{order_id:id,reason:'Old pending choice',restock:{'endplug-plain':0},actor:'original-seller'}];
 const original=f.deps.rpc;f.deps.rpc=(async(name:string,args:Record<string,unknown>)=>{
  if(name==='begin_order_cancellation'){f.calls.push([name,args]);return {restockReviewRequired:true,order:{...f.order}} as any;}
  return original(name,args);
 }) as typeof f.deps.rpc;
 const result=await reconcileRefunds(f.deps);
 assert.equal(result.recovered,0);
 const args=f.calls.find(call=>call[0]==='begin_order_cancellation')[1];
 assert.equal(args.p_actor,'original-seller');assert.equal(args.p_confirm_restock_review,false);
 assert.equal(f.creates,0);assert.ok(!f.calls.some(call=>call[0]==='prepare_order_refund'));
});

test('scheduler recovers a legitimate pending cancellation with stored actor and stable retry',async()=>{
 const f=fixture();f.order.status='pending';f.order.cancellationStatus='requested';
 f.recoverables=[{order_id:id,reason:'Original pending reason',restock:{'endplug-plain':0},actor:'pending-seller'}];
 const original=f.deps.rpc;f.deps.rpc=(async(name:string,args:Record<string,unknown>)=>{
  if(name==='apply_stripe_event')f.order.status='paid';
  return original(name,args);
 }) as typeof f.deps.rpc;
 const first=await reconcileRefunds(f.deps);
 const begin=f.calls.find(call=>call[0]==='begin_order_cancellation')[1];
 assert.equal(first.recovered,1);assert.equal(begin.p_expected_status,'pending');assert.equal(begin.p_actor,'pending-seller');assert.equal(begin.p_confirm_restock_review,false);
 assert.equal(f.creates,1);assert.equal(f.calls.filter(call=>call[0]==='prepare_order_refund').length,1);
 const second=await reconcileRefunds(f.deps);
 assert.equal(second.recovered,0);assert.equal(f.creates,1);
});

test('scheduler retries an already-approved paid cancellation without changing attribution or refunding twice',async()=>{
 const f=fixture();f.order.cancellationStatus='requested';
 f.recoverables=[{order_id:id,reason:'Approved reason',restock:{'endplug-plain':0},actor:'approved-seller'}];
 const first=await reconcileRefunds(f.deps);
 const begin=f.calls.find(call=>call[0]==='begin_order_cancellation')[1];
 assert.equal(first.recovered,1);assert.equal(begin.p_expected_status,'paid');assert.equal(begin.p_actor,'approved-seller');assert.equal(begin.p_confirm_restock_review,false);
 assert.equal(f.creates,1);
 const second=await reconcileRefunds(f.deps);
 assert.equal(second.recovered,0);assert.equal(f.creates,1);
});
