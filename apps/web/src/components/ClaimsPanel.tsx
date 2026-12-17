import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Input, Row, Select, Space, Table, Tag, Typography } from 'antd';
import { api } from '../lib/api';
import { dataAdapter } from '../lib/dataAdapter';

const { Title, Text } = Typography;
type DocType = 'PAYMENT_NOTICE'|'PRETRIAL_CLAIM';
type RecipientStatus = 'SPK_MEMBER'|'NON_MEMBER_RIGHTHOLDER';
type Channel = 'MAX'|'VK'|'TELEGRAM'|'WHATSAPP'|'EMAIL'|'REGISTERED_MAIL';
type ClaimPreview = { documentType:DocType;recipientStatus:RecipientStatus;documentNumber:string;documentDate:string;period:string;principalRub:string;penaltyRub:string;totalRub:string;dueDate:string;text:string;bankDetailsConfigured:boolean;channel?:Channel;status?:string };
type Recipient = {id:string;fullName:string;phone:string;email?:string|null;recipientStatus:RecipientStatus};
type HistoryRow = {id:string;documentNumber:string;documentType:DocType;recipientStatus:RecipientStatus;principalRub:string;penaltyRub:string;totalRub:string;channel?:Channel|null;status:string;createdAt:string};
const labels:Record<string,string>={SENT:'Отправлено',NOT_CONFIGURED:'Канал не настроен',NOT_LINKED:'Нет добровольной привязки канала',FAILED:'Ошибка отправки',PREPARED_FOR_POST:'Подготовлено для печати'};
const rub=(v:string)=>Number(v.replace(',','.')).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
function makeLocalPreview(input:{documentType:DocType;recipientStatus:RecipientStatus;recipientName:string;recipientAddress:string;period:string;principalRub:string;dueDate?:string;voluntaryDueDate?:string;documentNumber:string}):ClaimPreview{
 const date=new Date();const [y,m]=input.period.split('-').map(Number);const due=input.documentType==='PAYMENT_NOTICE'?new Date(y,m,10):new Date(input.dueDate ?? '');
 const number=input.documentNumber.trim()||'ЛОК-'+date.toISOString().slice(0,10).replace(/-/g,'')+'-'+Math.random().toString(36).slice(2,7).toUpperCase();
 const member=input.recipientStatus==='SPK_MEMBER';
 const penalty='0.00';const principal=Number(input.principalRub.replace(',','.'));const total=principal;
 const legal=member?'Член СПК: ст. 14 Федерального закона № 217-ФЗ и п. 6.3 Устава. Уставные пени возможны только при наличии подтверждённого расчёта.':'Правообладатель, не являющийся членом СПК: ч. 3 ст. 5 Федерального закона № 217-ФЗ. Уставные пени не начисляются.';
 const text=input.documentType==='PAYMENT_NOTICE'
 ? ['УВЕДОМЛЕНИЕ ОБ ОПЛАТЕ',`№ ${number} от ${date.toLocaleDateString('ru-RU')}`,'',`Получатель: ${input.recipientName}`,input.recipientAddress?`Адрес: ${input.recipientAddress}`:'',`Период начисления: ${input.period}`,`Сумма взноса / платы: ${rub(input.principalRub)} руб.`,`Срок оплаты: не позднее 10-го числа следующего месяца (${due.toLocaleDateString('ru-RU')}).`,legal,'','Реквизиты расчётного счёта не настроены. Запросите их у бухгалтерии СПК.'].filter(Boolean).join('\n')
 : ['ДОСУДЕБНАЯ ПРЕТЕНЗИЯ О ПОГАШЕНИИ ЗАДОЛЖЕННОСТИ',`№ ${number} от ${date.toLocaleDateString('ru-RU')}`,'',`Получатель: ${input.recipientName}`,input.recipientAddress?`Адрес: ${input.recipientAddress}`:'',`Период просрочки: ${input.period}`,`Основной долг: ${rub(input.principalRub)} руб.`,`Пени: ${penalty} руб. (в автономном режиме не рассчитываются)`,`Итого: ${rub(input.principalRub)} руб.`,legal,'',`Просим добровольно погасить задолженность не позднее ${input.voluntaryDueDate||'срока, указанного в подписанном документе'}.`,'При непогашении СПК вправе обратиться в суд за защитой своих прав.'].filter(Boolean).join('\n');
 return {documentType:input.documentType,recipientStatus:input.recipientStatus,documentNumber:number,documentDate:date.toISOString(),period:input.period,principalRub:principal.toFixed(2),penaltyRub:penalty,totalRub:total.toFixed(2),dueDate:due.toISOString(),text,bankDetailsConfigured:false};
}
export default function ClaimsPanel({staticMode=false}:{staticMode?:boolean}){
 const [documentType,setDocumentType]=useState<DocType>('PAYMENT_NOTICE');
 const [recipientStatus,setRecipientStatus]=useState<RecipientStatus>('SPK_MEMBER');
 const [recipientUserId,setRecipientUserId]=useState('');
 const [recipientName,setRecipientName]=useState('');
 const [recipientAddress,setRecipientAddress]=useState('');
 const [recipientEmail,setRecipientEmail]=useState('');
 const [period,setPeriod]=useState(new Date().toISOString().slice(0,7));
 const [principalRub,setPrincipalRub]=useState('');
 const [dueDate,setDueDate]=useState('');
 const [voluntaryDueDate,setVoluntaryDueDate]=useState('');
 const [documentNumber,setDocumentNumber]=useState('');
 const [channel,setChannel]=useState<Channel>('REGISTERED_MAIL');
 const [recipients,setRecipients]=useState<Recipient[]>([]);
 const [preview,setPreview]=useState<ClaimPreview|null>(null);
 const [history,setHistory]=useState<HistoryRow[]>([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [modeNotice,setModeNotice]=useState('');
 const payload=useMemo(()=>({documentType,recipientStatus,recipientUserId:recipientUserId||undefined,recipientName,recipientEmail,recipientAddress,period,principalRub,dueDate:dueDate||undefined,voluntaryDueDate:voluntaryDueDate||undefined,documentNumber:documentNumber||undefined}),[documentType,recipientStatus,recipientUserId,recipientName,recipientEmail,recipientAddress,period,principalRub,dueDate,voluntaryDueDate,documentNumber]);
 async function loadHistory(){
  if(staticMode){setHistory((await dataAdapter.readSnapshot<HistoryRow[]>('claims-history-local'))??[]);return;}
  try{setHistory(await api<HistoryRow[]>('claims/history'));}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить историю');}
 }
 useEffect(()=>{void loadHistory();if(staticMode)return;api<Recipient[]>('claims/recipients').then(setRecipients).catch(()=>setRecipients([]));},[staticMode]);
 async function createPreview(){
  setBusy(true);setError('');setModeNotice('');
  try{
   if(!recipientName.trim()||!principalRub.trim()||!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))throw new Error('Заполни получателя, сумму и период YYYY-MM.');
   if(documentType==='PRETRIAL_CLAIM'&&(!dueDate||!voluntaryDueDate))throw new Error('Для претензии укажи дату наступления просрочки и срок добровольного погашения.');
   if(staticMode){setPreview(makeLocalPreview({...payload,recipientName,recipientAddress,documentNumber}));setModeNotice('Автономный режим: предпросмотр и печатная форма локальные. Пени автоматически не рассчитываются, сообщения не отправляются.');}
   else setPreview(await api<ClaimPreview>('claims/preview',{method:'POST',body:JSON.stringify(payload)}));
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сформировать документ');}
  finally{setBusy(false);}
 }
 async function send(){
  if(!preview)return;setBusy(true);setError('');
  try{
   if(staticMode){
    const row:HistoryRow={id:preview.documentNumber,documentNumber:preview.documentNumber,documentType,recipientStatus,principalRub:preview.principalRub,penaltyRub:preview.penaltyRub,totalRub:preview.totalRub,channel,status:channel==='REGISTERED_MAIL'?'PREPARED_FOR_POST':'NOT_CONFIGURED',createdAt:new Date().toISOString()};
    const rows=[row,...((await dataAdapter.readSnapshot<HistoryRow[]>('claims-history-local'))??[])];
    await dataAdapter.saveSnapshot('claims-history-local',rows);setHistory(rows);setPreview({...preview,channel,status:row.status});
    setModeNotice('Сохранено только в браузере. Реальная отправка сообщений в автономном режиме не выполняется.');
   }else{
    const result=await api<ClaimPreview>('claims/send',{method:'POST',body:JSON.stringify({...payload,channel})});
    setPreview(result);await loadHistory();
    setModeNotice('Статус доставки: '+(labels[result.status??'']??result.status??'неизвестен'));
   }
  }catch(e){setError(e instanceof Error?e.message:'Не удалось подготовить отправку');}
  finally{setBusy(false);}
 }
 return <div className="claims-panel">
  <Title level={2}>Уведомления и претензии</Title>
  {staticMode&&<Alert type="warning" showIcon message="Локальный режим" description="Документы и история сохраняются только в IndexedDB / localStorage этого браузера. Отправка сообщений без серверного API не выполняется." style={{marginBottom:16}}/>}
  <Card title="Формирование документа">
   <Row gutter={[12,12]}>
    <Col xs={24} md={12}><Text strong>Тип документа</Text><Select style={{width:'100%'}} value={documentType} onChange={v=>{setDocumentType(v);setPreview(null);}} options={[{value:'PAYMENT_NOTICE',label:'Уведомление об оплате'},{value:'PRETRIAL_CLAIM',label:'Досудебная претензия о погашении задолженности'}]}/></Col>
    <Col xs={24} md={12}><Text strong>Статус получателя</Text><Select style={{width:'100%'}} value={recipientStatus} onChange={v=>{setRecipientStatus(v);setPreview(null);}} options={[{value:'SPK_MEMBER',label:'Член СПК'},{value:'NON_MEMBER_RIGHTHOLDER',label:'Правообладатель, не являющийся членом СПК'}]}/></Col>
    {!staticMode&&<Col span={24}><Text strong>Получатель из реестра (необязательно)</Text><Select showSearch allowClear style={{width:'100%'}} optionFilterProp="label" value={recipientUserId||undefined} placeholder="Выбрать получателя" options={recipients.map(r=>({value:r.id,label:r.fullName+' · '+r.phone,recipientStatus:r.recipientStatus}))} onChange={id=>{setRecipientUserId(id??'');const selected=recipients.find(r=>r.id===id);if(selected){setRecipientName(selected.fullName);setRecipientEmail(selected.email??'');setRecipientStatus(selected.recipientStatus);}}}/></Col>}
    <Col xs={24} md={12}><Text strong>ФИО / наименование получателя</Text><Input value={recipientName} onChange={e=>{setRecipientName(e.target.value);setRecipientUserId('');}} maxLength={240}/></Col>
    <Col xs={24} md={12}><Text strong>E-mail получателя (для отправки по почте)</Text><Input type="email" value={recipientEmail} onChange={e=>setRecipientEmail(e.target.value)} maxLength={254}/></Col>
    <Col xs={24} md={12}><Text strong>Почтовый адрес</Text><Input value={recipientAddress} onChange={e=>setRecipientAddress(e.target.value)} maxLength={500}/></Col>
    <Col xs={24} md={8}><Text strong>Период начисления / просрочки</Text><Input placeholder="YYYY-MM" value={period} onChange={e=>setPeriod(e.target.value)}/></Col>
    <Col xs={24} md={8}><Text strong>Основной долг / сумма, ₽</Text><Input inputMode="decimal" value={principalRub} onChange={e=>setPrincipalRub(e.target.value)}/></Col>
    <Col xs={24} md={8}><Text strong>Номер документа (необязательно)</Text><Input value={documentNumber} onChange={e=>setDocumentNumber(e.target.value)}/></Col>
    {documentType==='PRETRIAL_CLAIM'&&<><Col xs={24} md={12}><Text strong>Дата наступления просрочки</Text><Input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></Col><Col xs={24} md={12}><Text strong>Срок добровольного погашения</Text><Input type="date" value={voluntaryDueDate} onChange={e=>setVoluntaryDueDate(e.target.value)}/></Col></>}
    <Col xs={24} md={12}><Text strong>Канал</Text><Select style={{width:'100%'}} value={channel} onChange={setChannel} options={[{value:'MAX',label:'MAX'},{value:'VK',label:'VK'},{value:'TELEGRAM',label:'Telegram'},{value:'WHATSAPP',label:'WhatsApp'},{value:'EMAIL',label:'E-mail'},{value:'REGISTERED_MAIL',label:'Заказное письмо / печать'}]}/></Col>
   </Row>
   <Space wrap style={{marginTop:16}}><Button type="primary" loading={busy} onClick={()=>void createPreview()}>Сформировать предпросмотр</Button><Button disabled={!preview} onClick={()=>window.print()}>Печать / сохранить в PDF</Button><Button disabled={!preview} loading={busy} onClick={()=>void send()}>{staticMode?'Сохранить локальный статус':'Отправить / подготовить'}</Button></Space>
  </Card>
  {error&&<Alert type="error" showIcon message={error} style={{marginTop:16}}/>}
  {modeNotice&&<Alert type="info" showIcon message={modeNotice} style={{marginTop:16}}/>}
  {preview&&<Card title="Предпросмотр документа" style={{marginTop:16}}><div className="claim-document"><div className="claim-document-heading">{preview.documentType==='PAYMENT_NOTICE'?'Уведомление об оплате':'Досудебная претензия о погашении задолженности'}</div><pre>{preview.text}</pre>{preview.status&&<Tag color={preview.status==='SENT'?'green':'gold'}>{labels[preview.status]??preview.status}</Tag>}</div>{!preview.bankDetailsConfigured&&preview.documentType==='PAYMENT_NOTICE'&&<Alert type="warning" message="Реквизиты расчётного счёта не заполнены в серверных настройках. Значения не подставлялись."/>}</Card>}
  <Card title="История документов" style={{marginTop:16}} extra={<Button onClick={()=>void loadHistory()}>Обновить</Button>}>
   <Table rowKey="id" size="small" dataSource={history} pagination={{pageSize:8}} columns={[{title:'Дата',dataIndex:'createdAt',render:v=>new Date(v).toLocaleString('ru-RU')},{title:'Номер',dataIndex:'documentNumber'},{title:'Тип',dataIndex:'documentType',render:v=>v==='PAYMENT_NOTICE'?'Уведомление':'Претензия'},{title:'Сумма, ₽',dataIndex:'totalRub'},{title:'Канал',dataIndex:'channel'},{title:'Статус',dataIndex:'status',render:v=><Tag color={v==='SENT'?'green':'gold'}>{labels[v]??v}</Tag>}]}/>
  </Card>
 </div>;
}
