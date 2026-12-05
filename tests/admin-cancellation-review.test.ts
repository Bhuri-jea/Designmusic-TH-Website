import test from 'node:test';import assert from 'node:assert/strict';
import {cancellationReviewAllowsSubmit,cancellationReviewMessage,cancellationReviewPayload,cancellationReviewStatusChanged,resolveCancellationReview} from '../src/lib/admin-cancellation-review.ts';

const id='22222222-2222-4222-8222-222222222222';
test('paid transition review reads status and operation together and requires fresh shipment when queue omits it',()=>{
 const queue=[{id,status:'paid',cancellation:{restock_review_required:true,reason:'Original'}}];
 const review=resolveCancellationReview(id,queue,{order_id:id,status:'pending'});
 assert.equal(review.mode,'restock');assert.equal(review.status,'paid');assert.equal(cancellationReviewAllowsSubmit(review),true);
 const noQueue=resolveCancellationReview(id,[],null);
 assert.equal(noQueue.mode,'unavailable');assert.equal(cancellationReviewAllowsSubmit(noQueue),false);
 const shipment=resolveCancellationReview(id,[],{order_id:id,status:'paid'});
 assert.equal(shipment.mode,'ordinary');assert.equal(shipment.status,'paid');assert.equal(cancellationReviewAllowsSubmit(shipment),true);
});

test('a status change invalidates the snapshot and prevents stale seller consent',()=>{
 const review=resolveCancellationReview(id,[{id,status:'pending',cancellation:null}],null);
 assert.equal(cancellationReviewStatusChanged(review,'paid'),true);
 assert.equal(cancellationReviewPayload(review,true,{orderId:id,reason:'Stock',restock:{sku:0}}).confirmRestockReview,false);
});

test('only a loaded flagged paid operation can produce review consent',()=>{
 const review=resolveCancellationReview(id,[{id,status:'paid',cancellation:{restock_review_required:true}}],null);
 assert.deepEqual(cancellationReviewPayload(review,true,{orderId:id,reason:'Original',restock:{sku:1}}),{orderId:id,reason:'Original',restock:{sku:1},expectedStatus:'paid',confirmRestockReview:true});
 const stale=resolveCancellationReview(id,[{id,status:'paid',cancellation:null}],null);
 assert.equal(cancellationReviewPayload(stale,true,{orderId:id,reason:'Stock',restock:{sku:1}}).confirmRestockReview,false);
 assert.equal(cancellationReviewStatusChanged(review,'pending'),true);
});

test('recovery and unavailable-order guidance is present in English and Thai',()=>{
 for(const locale of ['en','th'] as const){
  assert.ok(cancellationReviewMessage(locale,'restock').length>20);
  assert.ok(cancellationReviewMessage(locale,'unavailable').length>20);
  assert.ok(cancellationReviewMessage(locale,'stale').length>20);
  assert.ok(cancellationReviewMessage(locale,'refreshFailed').length>20);
 }
});
