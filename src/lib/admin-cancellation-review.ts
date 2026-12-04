export type CancellationReviewMode = 'unloaded'|'ordinary'|'existing'|'restock'|'unavailable'|'stale';
export type CancellationReview = { mode:CancellationReviewMode; status:string|null; operation:any|null; source:'queue'|'shipment'|'none' };

const statusOf=(order:any):string|null=>typeof (order?.payment_status??order?.status)==='string'?(order.payment_status??order.status):null;
const operationOf=(order:any)=>order?.cancellation??null;

function snapshot(order:any,source:'queue'|'shipment'):CancellationReview{
 const status=statusOf(order),operation=operationOf(order);
 const mode=operation?.restock_review_required&&status==='paid'?'restock':operation?'existing':'ordinary';
 return {mode,status,operation,source};
}

export function resolveCancellationReview(orderId:string,rows:any[],shipment:any|null):CancellationReview{
 const row=rows.find((candidate:any)=>(candidate.id??candidate.order_id)===orderId);
 if(row)return snapshot(row,'queue');
 if(shipment?.order_id!=null&&(shipment.order_id===orderId||shipment.id===orderId))return snapshot(shipment,'shipment');
 return {mode:'unavailable',status:null,operation:null,source:'none'};
}

export function cancellationReviewStatusChanged(review:CancellationReview,currentStatus:string|null):boolean{
 return review.mode!=='unloaded'&&review.mode!=='unavailable'&&review.mode!=='stale'&&review.status!==currentStatus;
}

export function cancellationReviewPayload(review:CancellationReview,confirmed:boolean,fields:{orderId:string;reason:string;restock:Record<string,number>}){
 return {...fields,expectedStatus:review.status,confirmRestockReview:review.mode==='restock'&&review.status==='paid'&&confirmed};
}

export function cancellationReviewAllowsSubmit(review:CancellationReview):boolean{
 return review.status!==null&&['ordinary','existing','restock'].includes(review.mode);
}

export function cancellationReviewMessage(lang:'en'|'th',mode:CancellationReviewMode|'refreshFailed'):string{
 const messages={
  en:{restock:'Payment is confirmed. Review the restock quantities and confirm again before refunding.',unavailable:'This paid order is no longer in the cancellation queue. Reload it from Shipments and start a fresh cancellation there.',stale:'The payment state changed. Reload the order and review it again before continuing.',refreshFailed:'Could not refresh payment and cancellation state. Reload the order before trying again.'},
  th:{restock:'รับชำระเงินแล้ว โปรดตรวจสอบจำนวนคืนสต๊อกและยืนยันอีกครั้งก่อนคืนเงิน',unavailable:'คำสั่งซื้อที่ชำระแล้วไม่อยู่ในรายการยกเลิกแล้ว โปรดโหลดใหม่จากรายการจัดส่งและเริ่มยกเลิกใหม่ที่นั่น',stale:'สถานะการชำระเงินเปลี่ยนแล้ว โปรดโหลดคำสั่งซื้อและตรวจสอบอีกครั้งก่อนดำเนินการต่อ',refreshFailed:'โหลดสถานะการชำระเงินและการยกเลิกไม่ได้ โปรดโหลดคำสั่งซื้อใหม่ก่อนลองอีกครั้ง'}
 };
 if(mode==='restock'||mode==='unavailable'||mode==='stale')return messages[lang][mode];
 return messages[lang].refreshFailed;
}
