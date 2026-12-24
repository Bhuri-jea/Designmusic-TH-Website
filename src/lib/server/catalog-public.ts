import {loadPublicCollections} from './catalog-collections';
import {productOptionDescription} from '../product-option-copy';
import {orderedPublishedProducts} from './catalog-order';
import type {Locale} from '../catalog';import {select} from './supabase';
export async function publishedCatalog(locale:Locale){
 const products=await orderedPublishedProducts({limit:'200'});if(!products.length)return[];
 const ids=products.map(p=>p.id),filter=`in.(${ids.join(',')})`;
 const [translations,images,inventory,groups,collections]=await Promise.all([select<any>('catalog_product_translations',{product_id:filter,locale:`eq.${locale}`}),select<any>('catalog_product_images',{product_id:filter,order:'position'}),select<any>('inventory',{product_id:filter,lifecycle:'eq.active',order:'sku'}),select<any>('catalog_option_groups',{product_id:filter,order:'position'}),loadPublicCollections()]);
 const groupIds=groups.map(g=>g.id),values=groupIds.length?await select<any>('catalog_option_values',{group_id:`in.(${groupIds.join(',')})`,order:'position'}):[];
 const keyOf=(product:any)=>product.original_slug??product.slug,instrument=products.find(product=>keyOf(product)==='shakuhachi');
 return products.map(product=>{const tr=translations.find(t=>t.product_id===product.id);const pics=images.filter(i=>i.product_id===product.id);return{id:product.id,slug:product.slug,productKey:keyOf(product) as string,instrumentSlug:(instrument?.slug??null) as string|null,presentation:product.presentation??{optionStyles:{},reviews:[]},collectionSlug:product.collection_slug,collectionName:collections.find(row=>row.slug===product.collection_slug)?.labels?.[locale]??collections.find(row=>row.slug===product.collection_slug)?.labels?.en??'',name:tr?.name??product.slug,badge:tr?.badge??'',shortDescription:tr?.short_description??'',description:tr?.description??'',thumbnail:pics.find(i=>i.is_primary)?.url??pics[0]?.url??'',images:pics.map(i=>({url:i.url,alt:i.alt,primary:i.is_primary})),optionGroups:groups.filter(g=>g.product_id===product.id).map(g=>({code:g.code,label:g.labels?.[locale]??g.code,values:values.filter(v=>v.group_id===g.id).map(v=>({code:v.code,label:v.labels?.[locale]??v.code,description:productOptionDescription(keyOf(product),g.code,v.code,v.labels,locale)}))})),skus:inventory.filter(row=>row.product_id===product.id).map(row=>({sku:row.sku,optionCodes:row.option_codes,salesMode:row.sales_mode,onHand:row.on_hand,reserved:row.reserved,prices:{usd:row.price_usd_minor,jpy:row.price_jpy,thb:row.price_thb_minor},weightGrams:row.weight_grams}))};});
}
export async function publishedProduct(locale:Locale,slug:string){return (await publishedCatalog(locale)).find(p=>p.slug===slug)??null;}


