import {withThailand} from '../shipping-countries.ts';
import { SHIPPING_MAX_GRAMS, PACKAGING_GRAMS } from '../shipping-rates.ts';
import { quoteCart, type Currency } from '../catalog.ts';
import { HttpError } from './http.ts';
import { select, rpc } from './supabase.ts';
import { loadExchangeRates, convertPostage, type ExchangeRates } from './exchange-rates.ts';
import {trustedSkusFromInventory} from './catalog-trust.ts';

export type ShippingMethod = 'ems_local'|'ems_world'|'epacket'|'flash'|'pickup';
export type ShippingQuote = { currency:Currency;amount:number;weightGrams:number;method:ShippingMethod;country:string;subtotal:number;total:number;fxMarginApplied:boolean;referenceThbRate?:number|null;referenceFxDate?:string|null };
export type CombinedShipping = { count:number;perItem:number;saved:number;nextPerItem:number|null;picks:{slug:string;from:number;extra:number}[] };
type Parcel = { inventory:any[];lines:{sku:string;quantity:number}[];weightGrams:number;fee:(grams:number)=>number|null };
type ShippingDependencies = { config:()=>Promise<any>; inventory:()=>Promise<any[]>; exchangeRates:()=>Promise<ExchangeRates> };
const dependencies:ShippingDependencies={config:()=>rpc<any>('storefront_config',{}),inventory:()=>select<any>('inventory',{}),exchangeRates:loadExchangeRates};
export function requireShippingAddress(address:unknown,country:string){
 if(!address||typeof address!=='object'||Array.isArray(address))throw new HttpError(400,'shipping_address_required');
 const value=address as Record<string,unknown>;
 if(['line1','city','postal_code','country'].some(key=>typeof value[key]!=='string'||!(value[key] as string).trim()))throw new HttpError(400,'shipping_address_required');
 if(value.country!==country)throw new HttpError(400,'shipping_address_country_mismatch');
 return address as Record<string,string>;
}
export async function quoteShipping(items:unknown,locale:unknown,country:unknown,method:unknown,deps:ShippingDependencies=dependencies,address?:unknown):Promise<ShippingQuote>{
 return (await priceParcel(items,locale,country,method,deps,address)).quote;
}
// The cart also learns what sharing the parcel is worth. Payments use quoteShipping and never see this.
export async function quoteShippingWithOffers(items:unknown,locale:unknown,country:unknown,method:unknown,deps:ShippingDependencies=dependencies,address?:unknown):Promise<ShippingQuote&{combine:CombinedShipping|null}>{
 const {quote,parcel}=await priceParcel(items,locale,country,method,deps,address);
 return{...quote,combine:parcel&&combinedShipping(quote,parcel)};
}
function combinedShipping(quote:ShippingQuote,parcel:Parcel):CombinedShipping{
 const {inventory,lines,weightGrams,fee}=parcel,rows=new Map(inventory.map(row=>[row.sku,row]));
 const count=lines.reduce((sum,line)=>sum+line.quantity,0),inCart=new Set(lines.map(line=>rows.get(line.sku)?.product_slug));
 const apart=lines.map(line=>[fee(PACKAGING_GRAMS+rows.get(line.sku).weight_grams),line.quantity] as const);
 const saved=count>1&&apart.every(([amount])=>amount!==null)?Math.max(0,apart.reduce((sum,[amount,quantity])=>sum+amount!*quantity,0)-quote.amount):0;
 // An addition is only worth suggesting when it really lowers shipping per item.
 const extraFor=(grams:number)=>{const next=fee(weightGrams+grams);return next!==null&&next/(count+1)<quote.amount/count?next-quote.amount:null;};
 const priceOf=(row:any)=>quote.currency==='usd'?row.price_usd_minor:quote.currency==='jpy'?row.price_jpy:row.price_thb_minor;
 const products=new Map<string,any[]>();
 for(const row of inventory)if(row.product_slug&&!inCart.has(row.product_slug)&&row.product_lifecycle==='published'&&row.lifecycle==='active'&&row.sales_mode==='checkout'
  &&row.on_hand-row.reserved>0&&Number.isInteger(row.weight_grams)&&row.weight_grams>0&&Number.isInteger(priceOf(row))&&priceOf(row)>0)products.set(row.product_slug,[...products.get(row.product_slug)??[],row]);
 // The heaviest option sets the promise, so it holds whichever option the customer picks.
 const picks=[...products].flatMap(([slug,options])=>{const extra=extraFor(Math.max(...options.map(row=>row.weight_grams)));return extra===null?[]:[{slug,from:Math.min(...options.map(priceOf)),extra}];})
  .sort((a,b)=>a.extra-b.extra||a.from-b.from||a.slug.localeCompare(b.slug)).slice(0,4);
 const again=lines.filter(line=>{const row=rows.get(line.sku);return line.quantity<10&&row.on_hand-row.reserved>line.quantity;}).map(line=>extraFor(rows.get(line.sku).weight_grams)).filter((extra):extra is number=>extra!==null);
 const extras=[...picks.map(pick=>pick.extra),...again];
 return{count,perItem:Math.ceil(quote.amount/count),saved,nextPerItem:extras.length?Math.ceil((quote.amount+Math.min(...extras))/(count+1)):null,picks};
}
async function priceParcel(items:unknown,locale:unknown,country:unknown,method:unknown,deps:ShippingDependencies,address:unknown):Promise<{quote:ShippingQuote;parcel:Parcel|null}>{
 if(typeof locale!=='string'||!['en','ja','zh-CN','th'].includes(locale)||typeof country!=='string'||!/^[A-Z]{2}$/.test(country)||!['ems_local','ems_world','epacket','flash','pickup'].includes(String(method)))throw new HttpError(400,'invalid_shipping');
 const cfg=await deps.config();
 const allowed:string[]=withThailand(cfg?.allowed_countries);
 if(!allowed.includes(country))throw new HttpError(400,'shipping_destination_unavailable');
 if(country!=='TH')requireShippingAddress(address,country);
 if(method==='pickup'&&(country!=='TH'||cfg.pickup_enabled!==true)||method==='ems_local'&&country!=='TH'||method==='flash'&&country!=='TH'||(method==='ems_world'||method==='epacket')&&country==='TH')throw new HttpError(400,'shipping_service_unavailable');
 const inventory=await deps.inventory();
 const prices:any={};for(const row of inventory){const price:any={};if(Number.isInteger(row.price_usd_minor))price.usd=row.price_usd_minor;if(Number.isInteger(row.price_jpy))price.jpy=row.price_jpy;if(Number.isInteger(row.price_thb_minor))price.thb=row.price_thb_minor;prices[row.sku]=price;}
 const quote=await quoteCart({items,locale,prices,catalogSkus:trustedSkusFromInventory(inventory,locale as any)});
 const unavailable=quote.lines.filter(item=>{const stock=inventory.find(row=>row.sku===item.sku);return !stock||!Number.isInteger(stock.on_hand)||!Number.isInteger(stock.reserved)||stock.on_hand-stock.reserved<item.quantity;}).map(item=>item.name);
 if(unavailable.length)throw new HttpError(409,'stock_unavailable',{items:unavailable});
 if(method==='pickup')return{quote:{currency:quote.currency,amount:0,weightGrams:0,method:'pickup' as const,country,subtotal:quote.totalAmount,total:quote.totalAmount,fxMarginApplied:false},parcel:null};
 const weights=new Map(inventory.map(row=>[row.sku,row.weight_grams]));
 let weightGrams=PACKAGING_GRAMS;
 for(const item of quote.lines){const weight=weights.get(item.sku);if(!Number.isInteger(weight)||weight<=0)throw new HttpError(400,'product_weight_unconfigured');weightGrams+=weight*item.quantity;}
 if(weightGrams>SHIPPING_MAX_GRAMS)throw new HttpError(400,'shipping_contact_required');
 const bands=cfg.shipping_rates?.[`${country}:${method}`];
 if(!Array.isArray(bands)||!bands.length)throw new HttpError(400,'shipping_rate_unconfigured');
 const valid=bands.every((band:any)=>Number.isInteger(band.maxGrams)&&band.maxGrams>0&&band.maxGrams<=30000&&(band.thbMinor===null||Number.isSafeInteger(band.thbMinor)&&band.thbMinor>0));
 if(!valid)throw new HttpError(503,'shipping_rate_unconfigured');
 const ordered=[...bands].sort((a:any,b:any)=>a.maxGrams-b.maxGrams);
 if(new Set(ordered.map((b:any)=>b.maxGrams)).size!==ordered.length||ordered.some((b:any,i:number)=>i&&b.maxGrams<=ordered[i-1].maxGrams))throw new HttpError(503,'shipping_rate_unconfigured');
 const band=ordered.find((value:any)=>weightGrams<=value.maxGrams);if(!band)throw new HttpError(400,'shipping_weight_uncovered');
 if(band.thbMinor===null)throw new HttpError(400,'shipping_service_unavailable');
 const charge=(thbMinor:number)=>convertPostage(country==='TH'?thbMinor:Math.max(50000,thbMinor),quote.currency,fx);
 const fx=quote.currency==='thb'?undefined:await deps.exchangeRates();
 const amount=charge(band.thbMinor);
 const fee=(grams:number)=>{const next=grams<=SHIPPING_MAX_GRAMS?ordered.find((value:any)=>grams<=value.maxGrams)?.thbMinor??null:null;return next===null?null:charge(next);};
 return{parcel:{inventory,lines:quote.lines,weightGrams,fee},quote:{currency:quote.currency,amount,weightGrams,method:method as ShippingMethod,country,subtotal:quote.totalAmount,total:quote.totalAmount+amount,fxMarginApplied:quote.currency!=='thb',referenceThbRate:quote.currency==='thb'?1:quote.currency==='usd'?fx!.usdThb:fx!.jpyThb,referenceFxDate:fx?.date??null}};
}
