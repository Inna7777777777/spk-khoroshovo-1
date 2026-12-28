import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, List, Select, Spin, Tag, Typography } from 'antd';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../lib/api';

const { Title, Text } = Typography;
type Charge = { id:string; category:string; principalRub:string|number; plot:{plotNumber:string}; allocations?:Array<{amountRub:string|number}> };
type Payment = { id:string; status:string; amountRub:string|number; fiscalUrl?:string|null; fiscalReceiptId?:string|null };
const finalStatuses = new Set(['SUCCEEDED','FAILED','REFUNDED','AWAITING_MANUAL_REVIEW']);
type PaymentCapabilities = { qrAvailable: boolean; acquiringAvailable: boolean; canCreate: boolean };
const paymentStatusLabels: Record<string,string> = { PENDING:'Обрабатывается', SUCCEEDED:'Зачислен', FAILED:'Ошибка', REFUNDED:'Возвращён', AWAITING_MANUAL_REVIEW:'Ожидает сверки по выписке' };
const paymentStatusColors: Record<string,string> = { PENDING:'gold', SUCCEEDED:'gold', FAILED:'orange', REFUNDED:'default', AWAITING_MANUAL_REVIEW:'gold' };
export default function PaymentsPage() {
 const [charges,setCharges]=useState<Charge[]>([]);
 const [loading,setLoading]=useState(true);
 const [plot,setPlot]=useState('');
 const [chargeId,setChargeId]=useState('');
 const [method,setMethod]=useState<'SBP'|'CARD'|'GOST_QR_RECEIPT'>('GOST_QR_RECEIPT');
 const [capabilities,setCapabilities]=useState<PaymentCapabilities>({qrAvailable:false,acquiringAvailable:false,canCreate:false});
 const [paymentId,setPaymentId]=useState(()=>sessionStorage.getItem('spk-pending-payment')??'');
 const [payment,setPayment]=useState<Payment|null>(null);
 const [qr,setQr]=useState('');
 const [busy,setBusy]=useState(false);
 const [idempotencyKey,setIdempotencyKey]=useState('');
 const [error,setError]=useState('');
 const [copied,setCopied]=useState(false);
 const qrSvgRef=useRef<SVGSVGElement|null>(null);
 useEffect(()=>{let active=true;api<Charge[]>('billing/charges').then(data=>{if(active){setCharges(data);setPlot(data[0]?.plot.plotNumber??'');}}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Не удалось загрузить начисления');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
 useEffect(()=>{let active=true;api<PaymentCapabilities>('payments/capabilities').then(value=>{if(!active)return;setCapabilities(value);setMethod(value.qrAvailable?'GOST_QR_RECEIPT':value.acquiringAvailable?'SBP':'GOST_QR_RECEIPT');}).catch(()=>{if(active)setCapabilities({qrAvailable:false,acquiringAvailable:false,canCreate:false});});return()=>{active=false;};},[]);
 const plots=useMemo(()=>Array.from(new Set(charges.map(c=>c.plot.plotNumber))).sort((a,b)=>a.localeCompare(b,'ru',{numeric:true})),[charges]);
 const due=useMemo(()=>charges.filter(c=>c.plot.plotNumber===plot&&['MEMBERSHIP_FEE','ADDITIONAL_FEE','ELECTRICITY'].includes(c.category)).map(c=>({...c,outstanding:Math.max(0,Number(c.principalRub)-(c.allocations??[]).reduce((n,a)=>n+Number(a.amountRub),0))})).filter(c=>c.outstanding>0),[charges,plot]);
 useEffect(()=>{if(!due.some(c=>c.id===chargeId))setChargeId(due[0]?.id??'');},[due,chargeId]);
 useEffect(()=>{setIdempotencyKey('');},[chargeId]);
 useEffect(()=>{if(!paymentId)return;let active=true;let timer:ReturnType<typeof setTimeout>;const poll=async()=>{try{const next=await api<Payment>('payments/'+encodeURIComponent(paymentId)+'/status');if(!active)return;setPayment(next);if(finalStatuses.has(next.status)){sessionStorage.removeItem('spk-pending-payment');return;}}catch(e){if(active)setError(e instanceof Error?e.message:'Не удалось проверить оплату');}if(active)timer=setTimeout(poll,2500);};void poll();return()=>{active=false;clearTimeout(timer);};},[paymentId]);
 async function downloadQr(){try{if(!qrSvgRef.current)throw new Error('QR_NOT_RENDERED');const svg=new XMLSerializer().serializeToString(qrSvgRef.current);const blob=new Blob([svg],{type:'image/svg+xml;charset=utf-8'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='spk-payment-qr.svg';document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);}catch{setError('Не удалось скачать QR-код. Попробуй ещё раз.');}}
 async function pay(){const selected=due.find(c=>c.id===chargeId);if(!selected||busy)return;setBusy(true);setError('');setQr('');try{const requestKey=idempotencyKey||crypto.randomUUID().replace(/-/g,'');setIdempotencyKey(requestKey);const purposeKind=selected.category==='MEMBERSHIP_FEE'?'MEMBERSHIP_FEE':selected.category==='ELECTRICITY'?'ELECTRICITY':'TARGET_FEE';const result=await api<any>('payments/receipts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({amountRub:selected.outstanding.toFixed(2),method,idempotencyKey:requestKey,plotNumber:plot,chargeId:selected.id,purposeKind})});if(result.status==='DIRECT_MOSENERGO_CONTRACT')throw new Error('Электричество оплачивается напрямую в Мосэнерго.');if(result.payment?.id){sessionStorage.setItem('spk-pending-payment',result.payment.id);setPaymentId(result.payment.id);}if(result.qrString)setQr(result.qrString);if(result.providerUrl)window.location.assign(result.providerUrl);}catch(e){setError(e instanceof Error?e.message:'Не удалось создать платёж');}finally{setBusy(false);}}
 return <div className="payment-page spk-cabinet-premium"><Title level={2}>Начисления и оплата</Title>{error&&<Alert type="error" showIcon message={error} style={{marginBottom:12}}/>}
 <Card className="payment-charges-card" title="Начисления по участку" style={{marginBottom:16}}>{loading?<Spin/>:<><Text>Участок</Text><Select aria-label="Участок для оплаты" style={{width:'100%',margin:'8px 0 16px'}} value={plot||undefined} placeholder="Выбери участок" options={plots.map(v=>({value:v,label:'Участок №'+v}))} onChange={setPlot}/><List dataSource={due} locale={{emptyText:charges.length===0?'Начисления не опубликованы':'Открытых начислений нет'}} renderItem={c=><List.Item className={`payment-charge-item ${chargeId===c.id?'is-selected':''}`} role="button" tabIndex={0} aria-pressed={chargeId===c.id} onClick={()=>setChargeId(c.id)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setChargeId(c.id);}}}><div className="payment-charge-main"><Text strong>{c.category==='MEMBERSHIP_FEE'?'Членские взносы':c.category==='ELECTRICITY'?'Электричество':'Целевой взнос'}</Text><div><Text type="secondary">К оплате</Text><strong className="payment-amount">{c.outstanding.toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})} ₽</strong></div></div><Tag color={chargeId===c.id?'gold':'default'}>{chargeId===c.id?'Выбрано':'Выбрать'}</Tag></List.Item>}/>{due.some(c=>c.category==='ELECTRICITY')&&<Alert type="info" showIcon message="Электричество через СПК оплачивается только при отсутствии прямого договора с Мосэнерго." style={{marginTop:12}}/>}</>}</Card>
 <Card className="payment-method-card" title="Способ оплаты"><Select aria-label="Способ оплаты" className="payment-method-select" style={{width:'100%',marginBottom:16}} value={method} onChange={value=>setMethod(value as 'SBP'|'CARD'|'GOST_QR_RECEIPT')} options={[{value:'SBP',label:'СБП',disabled:!capabilities.acquiringAvailable},{value:'CARD',label:'Банковская карта',disabled:!capabilities.acquiringAvailable},{value:'GOST_QR_RECEIPT',label:'QR-код по реквизитам СПК',disabled:!capabilities.qrAvailable}]}/>{!capabilities.qrAvailable&&!capabilities.acquiringAvailable&&<Alert type="info" showIcon message="Сервис оплаты настраивается" description="Начисления доступны для просмотра. Создание платежа станет доступно после настройки банковских реквизитов или эквайринга." style={{marginBottom:12}}/>}<Button type="primary" block disabled={!chargeId||busy||!capabilities.canCreate||(method==='GOST_QR_RECEIPT'?!capabilities.qrAvailable:!capabilities.acquiringAvailable)} loading={busy} onClick={()=>void pay()}>Оплатить</Button></Card>
 {qr&&<Card className="payment-qr-card" title="QR-код для оплаты по реквизитам РСХБ" style={{marginTop:16}}>
 <div className="payment-qr-wrap"><QRCodeSVG ref={qrSvgRef} value={qr} size={280} level="M" includeMargin aria-label="QR-код платёжного поручения СПК"/></div>
 <div className="payment-actions" style={{marginBottom:12}}>
 <Button onClick={()=>{void navigator.clipboard.writeText(qr).then(()=>setCopied(true)).catch(()=>setError('Не удалось скопировать строку QR.'));}}>{copied?'Скопировано':'Копировать платёжную строку'}</Button>
 <Button onClick={()=>void downloadQr()}>Скачать QR (SVG)</Button>
 </div>
 <Text type="secondary">Получатель: СПК «Хорошово-1». РСХБ. Назначение включает номер участка. Перед оплатой проверь сумму и назначение. Поступление проверяется вручную по выписке банка.</Text>
 <details style={{marginTop:12}}><summary>Показать платёжную строку</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{qr}</pre></details>
 </Card>}
 {paymentId&&<Card title="Проверка оплаты" style={{marginTop:16}}><Text>Платёж: {paymentId}</Text><div style={{marginTop:8}}>{payment?<><Tag color={paymentStatusColors[payment.status]??'gold'}>{paymentStatusLabels[payment.status]??'Статус уточняется'}</Tag><Text> {Number(payment.amountRub).toLocaleString('ru-RU',{minimumFractionDigits:2})} ₽</Text>{payment.fiscalUrl&&<div><a href={payment.fiscalUrl} target="_blank" rel="noreferrer">Фискальный чек</a></div>}</>:<><Spin size="small"/> Проверяем статус у сервера…</>}</div></Card>}
 </div>;
}
