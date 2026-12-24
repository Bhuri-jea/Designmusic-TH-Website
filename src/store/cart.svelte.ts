import { type CartInput, type Locale } from '../lib/catalog.ts';
import { catalogPricing,displayNameFor,displayPriceFor } from './catalog-pricing.svelte.ts';
import { CART_STORAGE_KEY, emptyCart, restoreCart, addCartItem, removeCartItem, setCartQuantity, cartItems, submitCart, mergeCartSubmission, bindOrder, reconcilePaid, followRenamedProducts, consumeSubmittedCart, retireSubmission, type FulfillmentContext } from '../lib/cart-storage.ts';
class Cart {
 state=$state(emptyCart());
 locale=$state<Locale>('en');
 isOpen=$state(false);
 storageAvailable=$state(true);
 initialized=false;
 init(locale:Locale){this.locale=locale;if(this.initialized)return;this.initialized=true;try{this.state=restoreCart(localStorage.getItem(CART_STORAGE_KEY));}catch{this.storageAvailable=false;}}
 persist(){try{localStorage.setItem(CART_STORAGE_KEY,JSON.stringify($state.snapshot(this.state)));this.storageAvailable=true;}catch{this.storageAvailable=false;}}
 get items(){return cartItems(this.state).map(item=>({...item,name:displayNameFor(item.productId,item.variant)??(item.productId==='shakuhachi'?'Shakuhachi S-1/D':item.productId==='saxophone-end-plug'?'Saxophone End Plug':item.productId),price:displayPriceFor(item.productId,item.variant,this.locale,item.options)??0}));}
 get count(){return this.items.reduce((sum,item)=>sum+item.quantity,0);}
 get total(){return this.items.reduce((sum,item)=>sum+item.price*item.quantity,0);}
 followRenames(){if(!catalogPricing.skus.length)return;const before=$state.snapshot(this.state),next=followRenamedProducts(before,$state.snapshot(catalogPricing.skus));if(next!==before){this.state=next;this.persist();}}
 add(item:CartInput){this.state=addCartItem($state.snapshot(this.state),item);this.persist();}
 remove(item:CartInput){this.state=removeCartItem($state.snapshot(this.state),item);this.persist();}
 setQuantity(item:CartInput,quantity:number){this.state=setCartQuantity($state.snapshot(this.state),item,quantity);this.persist();}
 async submit(locale:Locale,fulfillment?:FulfillmentContext){const submission=await submitCart($state.snapshot(this.state),locale,$state.snapshot(catalogPricing.skus),fulfillment);this.state=mergeCartSubmission($state.snapshot(this.state),submission.state,submission.request.requestKey);this.persist();if(!this.storageAvailable)throw Error('storage_unavailable');return submission.request;}
 retire(key:string){this.state=retireSubmission($state.snapshot(this.state),key);this.persist();if(!this.storageAvailable)throw Error('storage_unavailable');}
 bind(key:string,id:string){this.state=bindOrder($state.snapshot(this.state),key,id);this.persist();if(!this.storageAvailable)throw Error('storage_unavailable');}
 reconcile(order:unknown){this.state=reconcilePaid($state.snapshot(this.state),order);this.persist();}
 consumeSubmission(requestKey:string){this.state=consumeSubmittedCart($state.snapshot(this.state),requestKey);this.persist();}
}
export const cart=new Cart();
