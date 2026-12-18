import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, List, Select, Spin, Tag, Typography } from 'antd';
import { api } from '../lib/api';

const { Title, Text } = Typography;
type Charge = { id:string; category:string; principalRub:string|number; plot:{plotNumber:string}; allocations?:Array<{amountRub:string|number}> };
type Payment = { id:string; status:string; amountRub:string|number; fiscalUrl?:string|null; fiscalReceiptId?:string|null };
const finalStatuses = new Set(['SUCCEEDED','FAILED','REFUNDED','AWAITING_MANUAL_REVIEW']);
export default function PaymentsPage() {
 const [charges,setCharges]=useState<Charge[]>([]);
 const [loading,setLoading]=useState(true);
 const [plot,setPlot]=useState('');
 const [chargeId,setChargeId]=useState('');
 const [method,setMethod]=useState<'SBP'|'CARD'|'GOST_QR_RECEIPT'>('SBP');
 const [paymentId,setPaymentId]=useState(()=>sessionStorage.getItem('spk-pending-payment')??'');
 const [payment,setPayment]=useState<Payment|null>(null);
 const [qr,setQr]=useState('');
 const [busy,setBusy]=useState(false);
 const [idempotencyKey,setIdempotencyKey]=useState('');
 const [error,setError]=useState('');
 const [copied,setCopied]=useState(false);
 const qrImageUrl=useMemo(()=>qr?'https://api.qrserver.com/v1/create-qr-code/?format=svg&size=320x320&ecc=M&data='+encodeURIComponent(qr):'',[qr]);
 useEffect(()=>{let active=true;api<Charge[]>('billing/charges').then(data=>{if(active){setCharges(data);setPlot(data[0]?.plot.plotNumber??'');}}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Не удалось загрузить начисления');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
 const plots=useMemo(()=>Array.from(new Set(charges.map(c=>c.plot.plotNumber))).sort((a,b)=>a.localeCompare(b,'ru',{numeric:true})),[charges]);
 const due=useMemo(()=>charges.filter(c=>c.plot.plotNumber===plot&&['MEMBERSHIP_FEE','ADDITIONAL_FEE','ELECTRICITY'].includes(c.category)).map(c=>({...c,outstanding:Math.max(0,Number(c.principalRub)-(c.allocations??[]).reduce((n,a)=>n+Number(a.amountRub),0))})).filter(c=>c.outstanding>0),[charges,plot]);
 useEffect(()=>{if(!due.some(c=>c.id===chargeId))setChargeId(due[0]?.id??'');},[due,chargeId]);
 useEffect(()=>{setIdempotencyKey('');},[chargeId]);
 useEffect(()=>{if(!paymentId)return;let active=true;let timer:ReturnType<typeof setTimeout>;const poll=async()=>{try{const next=await api<Payment>('payments/'+encodeURIComponent(paymentId)+'/status');if(!active)return;setPayment(next);if(finalStatuses.has(next.status)){sessionStorage.removeItem('spk-pending-payment');return;}}catch(e){if(active)setError(e instanceof Error?e.message:'Не удалось проверить оплату');}if(active)timer=setTimeout(poll,2500);};void poll();return()=>{active=false;clearTimeout(timer);};},[paymentId]);
 async function downloadQr(){try{const response=await fetch(qrImageUrl);if(!response.ok)throw new Error('QR_DOWNLOAD_FAILED');const blob=await response.blob();const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='spk-payment-qr.svg';document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);}catch{window.open(qrImageUrl,'_blank','noopener,noreferrer');setError('Не удалось скачать SVG автоматически. QR-код открыт в отдельной вкладке.');}}\n async function pay(){const selected=due.find(c=>c.id===chargeId);if(!selected||busy)return;setBusy(true);setError('');setQr('');try{const requestKey=idempotencyKey||crypto.randomUUID().replace(/-/g,'');setIdempotencyKey(requestKey);const purposeKind=selected.category==='MEMBERSHIP_FEE'?'MEMBERSHIP_FEE':selected.category==='ELECTRICITY'?'ELECTRICITY':'TARGET_FEE';const result=await api<any>('payments/receipts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({amountRub:selected.outstanding.toFixed(2),method,idempotencyKey:requestKey,plotNumber:plot,chargeId:selected.id,purposeKind})});if(result.status==='DIRECT_MOSENERGO_CONTRACT')throw new Error('Электричество оплачивается напрямую в Мосэнерго.');if(result.payment?.id){sessionStorage.setItem('spk-pending-payment',result.payment.id);setPaymentId(result.payment.id);}if(result.qrString)setQr(result.qrString);if(result.providerUrl)window.location.assign(result.providerUrl);}catch(e){setError(e instanceof Error?e.message:'Не удалось создать платёж');}finally{setBusy(false);}}
 return <><Title level={2}>Начисления и оплата</Title>{error&&<Alert type="error" showIcon message={error} style={{marginBottom:12}}/>}
 <Card title="Начисления по участку" style={{marginBottom:16}}>{loading?<Spin/>:<><Text>Участок</Text><Select style={{width:'100%',margin:'8px 0 16px'}} value={plot||undefined} placeholder="Выбери участок" options={plots.map(v=>({value:v,label:'Участок №'+v}))} onChange={setPlot}/><List dataSource={due} locale={{emptyText:'Открытых начислений нет'}} renderItem={c=><List.Item onClick={()=>setChargeId(c.id)} style={{cursor:'pointer',background:chargeId===c.id?'#f6f2e9':undefined,padding:12}}><div><Text strong>{c.category==='MEMBERSHIP_FEE'?'Членские взносы':c.category==='ELECTRICITY'?'Электричество':'Целевой взнос'}</Text><div><Text type="secondary">К оплате: {c.outstanding.toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})} ₽</Text></div></div><Tag color={chargeId===c.id?'green':'default'}>{chargeId===c.id?'Выбрано':'Выбрать'}</Tag></List.Item>}/>{due.some(c=>c.category==='ELECTRICITY')&&<Alert type="info" showIcon message="Электричество через СПК оплачивается только при отсутствии прямого договора с Мосэнерго." style={{marginTop:12}}/>}</>}</Card>
 <Card title="Способ оплаты"><Select style={{width:'100%',marginBottom:16}} value={method} onChange={value=>setMethod(value as 'SBP'|'CARD'|'GOST_QR_RECEIPT')} options={[{value:'SBP',label:'СБП'},{value:'CARD',label:'Банковская карта'},{value:'GOST_QR_RECEIPT',label:'Запасной QR-код по реквизитам СПК'}]}/><Button type="primary" block disabled={!chargeId||busy} loading={busy} onClick={()=>void pay()}>Оплатить</Button></Card>
 {qr&&<Card title="QR-код для оплаты по реквизитам РСХБ" style={{marginTop:16}}>
 <div style={{display:'flex',justifyContent:'center',padding:12}}><img src={qrImageUrl} alt="QR-код платёжного поручения СПК" width={280} height={280} style={{maxWidth:'100%',height:'auto',imageRendering:'pixelated'}}/></div>
 <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:12}}>
 <Button onClick={()=>{void navigator.clipboard.writeText(qr).then(()=>setCopied(true)).catch(()=>setError('Не удалось скопировать строку QR.'));}}>{copied?'Скопировано':'Копировать платёжную строку'}</Button>
 <Button onClick={()=>void downloadQr()}>Скачать QR (SVG)</Button>
 </div>
 <Text type="secondary">Получатель: СПК «Хорошово-1». РСХБ. Назначение включает номер участка. Перед оплатой проверь сумму и назначение. Поступление проверяется вручную по выписке банка.</Text>
 <details style={{marginTop:12}}><summary>Показать платёжную строку</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{qr}</pre></details>
 </Card>}
 {paymentId&&<Card title="Проверка оплаты" style={{marginTop:16}}><Text>Платёж: {paymentId}</Text><div style={{marginTop:8}}>{payment?<><Tag color={payment.status==='SUCCEEDED'?'success':payment.status==='FAILED'?'error':'processing'}>{payment.status}</Tag><Text> {Number(payment.amountRub).toLocaleString('ru-RU',{minimumFractionDigits:2})} ₽</Text>{payment.fiscalUrl&&<div><a href={payment.fiscalUrl} target="_blank" rel="noreferrer">Фискальный чек</a></div>}</>:<><Spin size="small"/> Проверяем статус у сервера…</>}</div></Card>}
 </>;
}
