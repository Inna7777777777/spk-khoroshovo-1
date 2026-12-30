import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Input, Row, Select, Space, Table, Tag, Typography } from 'antd';
import { api } from '../lib/api';

const { Title, Text } = Typography;
type DocType = 'PAYMENT_NOTICE'|'PRETRIAL_CLAIM';
type RecipientStatus = 'SPK_MEMBER'|'NON_MEMBER_RIGHTHOLDER';
type Channel = 'MAX'|'VK'|'TELEGRAM'|'WHATSAPP'|'EMAIL'|'REGISTERED_MAIL';
type ClaimPreview = { documentType:DocType;recipientStatus:RecipientStatus;documentNumber:string;documentDate:string;period:string;principalRub:string;penaltyRub:string;totalRub:string;dueDate:string;text:string;bankDetailsConfigured:boolean;channel?:Channel;status?:string };
type Recipient = {id:string;fullName:string;phone:string;email?:string|null;recipientStatus:RecipientStatus};
type HistoryRow = {id:string;documentNumber:string;documentType:DocType;recipientStatus:RecipientStatus;principalRub:string;penaltyRub:string;totalRub:string;channel?:Channel|null;status:string;createdAt:string};
const labels:Record<string,string>={SENT:'Отправлено',NOT_CONFIGURED:'Канал не настроен',NOT_LINKED:'Нет добровольной привязки канала',FAILED:'Ошибка отправки',PREPARED_FOR_POST:'Подготовлено для печати'};
const rub=(v:string)=>Number(v.replace(',','.')).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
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
  try{setHistory(await api<HistoryRow[]>('claims/history'));}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить историю');}
 }
 useEffect(()=>{if(staticMode)return;void loadHistory();api<Recipient[]>('claims/recipients').then(setRecipients).catch(()=>setRecipients([]));},[staticMode]);
 async function createPreview(){
  setBusy(true);setError('');setModeNotice('');
  try{
   if(!recipientName.trim()||!principalRub.trim()||!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))throw new Error('Заполни получателя, сумму и период YYYY-MM.');
   if(documentType==='PRETRIAL_CLAIM'&&(!dueDate||!voluntaryDueDate))throw new Error('Для претензии укажи дату наступления просрочки и срок добровольного погашения.');
   setPreview(await api<ClaimPreview>('claims/preview',{method:'POST',body:JSON.stringify(payload)}));
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сформировать документ');}
  finally{setBusy(false);}
 }
 async function send(){
  if(!preview)return;setBusy(true);setError('');
  try{

    const result=await api<ClaimPreview>('claims/send',{method:'POST',body:JSON.stringify({...payload,channel})});
    setPreview(result);await loadHistory();
    setModeNotice('Статус доставки: '+(labels[result.status??'']??result.status??'неизвестен'));
  }catch(e){setError(e instanceof Error?e.message:'Не удалось подготовить отправку');}
  finally{setBusy(false);}
 }
 if(staticMode)return <div className="claims-panel"><Title level={2}>Уведомления и претензии</Title><Alert type="info" showIcon message="Статический режим — только чтение" description="Формирование документов, история и отправка доступны только через подключённый серверный API. В автономном режиме локальные документы и статусы не создаются."/></div>;
 return <div className="claims-panel">
  <Title level={2}>Уведомления и претензии</Title>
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
   <Space wrap style={{marginTop:16}}><Button type="primary" loading={busy} onClick={()=>void createPreview()}>Сформировать предпросмотр</Button><Button disabled={!preview} onClick={()=>window.print()}>Печать / сохранить в PDF</Button><Button disabled={!preview} loading={busy} onClick={()=>void send()}>Отправить / подготовить</Button></Space>
  </Card>
  {error&&<Alert type="error" showIcon message={error} style={{marginTop:16}}/>}
  {modeNotice&&<Alert type="info" showIcon message={modeNotice} style={{marginTop:16}}/>}
  {preview&&<Card title="Предпросмотр документа" style={{marginTop:16}}><div className="claim-document"><div className="claim-document-heading">{preview.documentType==='PAYMENT_NOTICE'?'Уведомление об оплате':'Досудебная претензия о погашении задолженности'}</div><pre>{preview.text}</pre>{preview.status&&<Tag color={preview.status==='SENT'?'gold':'gold'}>{labels[preview.status]??preview.status}</Tag>}</div>{!preview.bankDetailsConfigured&&preview.documentType==='PAYMENT_NOTICE'&&<Alert type="warning" message="Реквизиты расчётного счёта не заполнены в серверных настройках. Значения не подставлялись."/>}</Card>}
  <Card title="История документов" style={{marginTop:16}} extra={<Button onClick={()=>void loadHistory()}>Обновить</Button>}>
   <Table rowKey="id" size="small" dataSource={history} pagination={{pageSize:8}} columns={[{title:'Дата',dataIndex:'createdAt',render:v=>new Date(v).toLocaleString('ru-RU')},{title:'Номер',dataIndex:'documentNumber'},{title:'Тип',dataIndex:'documentType',render:v=>v==='PAYMENT_NOTICE'?'Уведомление':'Претензия'},{title:'Сумма, ₽',dataIndex:'totalRub'},{title:'Канал',dataIndex:'channel'},{title:'Статус',dataIndex:'status',render:v=><Tag color={v==='SENT'?'gold':'gold'}>{labels[v]??v}</Tag>}]}/>
  </Card>
 </div>;
}
