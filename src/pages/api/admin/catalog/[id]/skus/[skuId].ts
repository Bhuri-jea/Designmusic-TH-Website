import type {APIRoute} from 'astro';import {deleteCatalogSku} from '../../../../../../lib/server/catalog-admin';import {errorResponse,jsonResponse,readSameOriginJson} from '../../../../../../lib/server/http';
export const prerender=false;
export const DELETE:APIRoute=async({request,params})=>{try{await readSameOriginJson(request,256);return jsonResponse(await deleteCatalogSku(request,params.id??'',params.skuId??''));}catch(error){return errorResponse(error);}};
