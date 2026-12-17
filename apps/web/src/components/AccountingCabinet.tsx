import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Row, Select, Space, Statistic, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import BulkImportPanel from './BulkImportPanel';
import IntegrationsPanel from './IntegrationsPanel';
import CabinetWeatherCalendar from './CabinetWeatherCalendar';
import GateCameras from './GateCameras';
import { BUDGET_PERIODS, calculateBudgetPeriod, dataAdapter, type BudgetPeriod, type BudgetPeriodId } from '../lib/dataAdapter';

const { Title, Text } = Typography;
type Line = { id:string; label:string; planRub:number|null; spentRub:number|null; note?:string };
type GirRow = { year:number; receivedRub:number; spentRub:number; cashEndRub:number };
type DocumentRow = { id:string; title:string; category?:string; uploadedAt?:string; fileName?:string };
type BudgetAttachment = {id:string; documentId?:string; periodId:BudgetPeriodId; section:'membershipBudget'|'targetBudget'; fileName:string; mimeType:string; sizeBytes:number; sha256:string; contentBase64?:string; uploadedAt:string};
const periods=Object.values(BUDGET_PERIODS);
function download(name:string,content:string,type:string){const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);}
export default function AccountingCabinet({role='ACCOUNTANT'}:{role?:string}){
 const [periodId,setPeriodId]=useState<BudgetPeriodId>('2025-2026');
 const [section,setSection]=useState<'membershipBudget'|'targetBudget'>('membershipBudget');
 const [period,setPeriod]=useState<BudgetPeriod>(()=>calculateBudgetPeriod('2025-2026',[]));
 const [gir,setGir]=useState<GirRow[]>([]);
 const [documents,setDocuments]=useState<DocumentRow[]>([]);
 const [budgetAttachments,setBudgetAttachments]=useState<BudgetAttachment[]>([]);
 const [uploadFile,setUploadFile]=useState<File|null>(null);
 const [uploading,setUploading]=useState(false);
 const [note,setNote]=useState('Сверка ГИР БО: требуется сопоставление опубликованных годовых показателей с первичными документами.');
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 useEffect(()=>{let live=true;setLoading(true);setError('');
  void (async()=>{try{
   const p=await dataAdapter.getBudgetPeriod(section,periodId);
   let landing:any={};
   if(dataAdapter.isStatic) landing=await dataAdapter.loadFile<any>('landing.json');
   else landing=await dataAdapter.request<any>('public/landing');
   const content=landing?.landing??landing?.content??landing;
   const summary=Array.isArray(content?.accountingSummaryGirBo)?content.accountingSummaryGirBo:[];
   const docs=Array.isArray(content?.documents)?content.documents:[];
   let registry:DocumentRow[]=docs.map((d:any)=>({id:String(d.id),title:String(d.title??d.fileName??'Документ'),category:d.category,uploadedAt:d.uploadedAt,fileName:d.fileName}));
   if(!dataAdapter.isStatic){try{const rows=await dataAdapter.request<any[]>('documents');registry=rows.map((d:any)=>({id:String(d.id),title:String(d.title??d.fileName??'Документ'),category:d.category,uploadedAt:d.uploadedAt,fileName:d.fileName}));}catch{/* read permission can be narrower than accounting dashboard */}}
   if(live){setPeriod(p);setGir(summary);setDocuments(registry);setNote(String(content?.accountingNote??note));}
  }catch(e){if(live)setError(e instanceof Error?e.message:'Не удалось загрузить бухгалтерские данные');}
  finally{if(live)setLoading(false);}})();
  return()=>{live=false;};
 },[periodId,section]);

 const loadBudgetAttachments=async()=>{try{if(dataAdapter.isStatic){const rows=await dataAdapter.list<BudgetAttachment>('budgetAttachments');setBudgetAttachments(rows.filter(row=>row.periodId===periodId&&row.section===section));}else{const rows=await dataAdapter.request<any[]>('documents');setBudgetAttachments(rows.filter(row=>row.category==='BUDGET_ESTIMATE'&&String(row.title??'').includes(periodId)&&String(row.title??'').includes(section)).map(row=>({id:String(row.id),documentId:String(row.id),periodId,section,fileName:String(row.versions?.[0]?.fileName??row.title),mimeType:String(row.versions?.[0]?.mimeType??'application/octet-stream'),sizeBytes:Number(row.versions?.[0]?.sizeBytes??0),sha256:String(row.versions?.[0]?.sha256??''),uploadedAt:String(row.versions?.[0]?.createdAt??'')})));}}catch{setBudgetAttachments([]);}};
 useEffect(()=>{void loadBudgetAttachments();},[periodId,section]);
 async function attachBudgetFile(){if(!uploadFile)return;const file=uploadFile;const ext=file.name.split('.').pop()?.toLowerCase();const mimeByExt:Record<string,string>={pdf:'application/pdf',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv',json:'application/json'};if(file.size>15*1024*1024){message.error('Файл больше 15 МБ');return;}if(!ext||!mimeByExt[ext]||file.type!==mimeByExt[ext]){message.error('Разрешены PDF, XLSX, CSV и JSON с соответствующим MIME-типом');return;}if(!crypto.subtle){message.error('SHA-256 недоступен в этом браузере или контексте.');return;}setUploading(true);try{const bytes=await file.arrayBuffer();const digest=await crypto.subtle.digest('SHA-256',bytes);const sha256=Array.from(new Uint8Array(digest)).map(v=>v.toString(16).padStart(2,'0')).join('');let binary='';new Uint8Array(bytes).forEach(v=>binary+=String.fromCharCode(v));const contentBase64=btoa(binary);const title='Смета '+section+' '+periodId;if(dataAdapter.isStatic){const row:BudgetAttachment={id:globalThis.crypto?.randomUUID?.()??String(Date.now()),periodId,section,fileName:file.name,mimeType:file.type,sizeBytes:file.size,sha256,contentBase64,uploadedAt:new Date().toISOString()};await dataAdapter.save('budgetAttachments',row);}else{await dataAdapter.request('documents/upload',{method:'POST',body:JSON.stringify({title,category:'BUDGET_ESTIMATE',fileName:file.name,mimeType:file.type,contentBase64})});}setUploadFile(null);await loadBudgetAttachments();message.success('Файл сохранён; SHA-256 рассчитан.');}catch(error){const quota=error instanceof DOMException&&['QuotaExceededError','NS_ERROR_DOM_QUOTA_REACHED'].includes(error.name);message.error(quota?'Недостаточно места в хранилище браузера. Освободи место или используй API-режим.':error instanceof Error?error.message:'Не удалось сохранить файл сметы');}finally{setUploading(false);}}
 async function openBudgetAttachment(row:BudgetAttachment,downloadFile=false){const previewWindow=downloadFile?null:window.open('about:blank','_blank');if(!downloadFile&&!previewWindow){message.warning('Браузер заблокировал новую вкладку. Разреши всплывающие окна или нажми «Скачать».');return;}try{let base64=row.contentBase64??'';let mime=row.mimeType;if(!dataAdapter.isStatic){const result=await dataAdapter.request<any>('documents/'+encodeURIComponent(row.documentId??row.id)+'/download');base64=result.contentBase64;mime=result.mimeType;}const binary=atob(base64);const bytes=Uint8Array.from(binary,ch=>ch.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:mime}));if(downloadFile){const a=document.createElement('a');a.href=url;a.download=row.fileName;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),60000);}else if(previewWindow){previewWindow.opener=null;previewWindow.location.href=url;window.setTimeout(()=>URL.revokeObjectURL(url),120000);}}catch(error){message.error(error instanceof Error?error.message:'Не удалось открыть файл');}}
 const columns:ColumnsType<Line>=[{title:'Статья',dataIndex:'label',key:'label'},{title:'План, ₽',dataIndex:'planRub',key:'planRub',render:v=>v===null?'—':Number(v).toLocaleString('ru-RU')},{title:'Факт, ₽',dataIndex:'spentRub',key:'spentRub',render:v=>v===null?'—':Number(v).toLocaleString('ru-RU')},{title:'Отклонение, ₽',key:'delta',render:(_,row)=>row.spentRub===null?'—':(row.spentRub-(row.planRub??0)).toLocaleString('ru-RU')}];
 const exportJson=()=>download('spk-accounting-'+section+'-'+periodId+'.json',JSON.stringify({period,section,gir,documents},null,2),'application/json');
 const exportCsv=()=>{const rows=[['id','label','planRub','spentRub'],...period.lines.map(line=>[line.id,line.label,line.planRub??'',line.spentRub??''])];download('spk-budget-'+section+'-'+periodId+'.csv',rows.map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';')).join('\r\n'),'text/csv;charset=utf-8');};
 return <Space className="portal-content accounting-cabinet" direction="vertical" size="large" style={{width:'100%'}}>
  <div><Title level={2}>Кабинет бухгалтера</Title><Text type="secondary">Сметы, фактическое исполнение, сверка ГИР БО и документы.</Text></div><CabinetWeatherCalendar/><GateCameras/>
  {error&&<Alert type="warning" showIcon message="Часть данных недоступна" description={error}/>}
  <Card title="Смета по периодам" loading={loading}>
   <Space wrap style={{marginBottom:16}}><Select value={section} onChange={setSection} options={[{value:'membershipBudget',label:'Членские взносы'},{value:'targetBudget',label:'Целевые взносы'}]} style={{minWidth:220}}/><Select value={periodId} onChange={setPeriodId} options={periods.map(p=>({value:p.periodId,label:p.label}))} style={{minWidth:220}}/><Button onClick={exportCsv}>Экспорт CSV</Button><Button onClick={exportJson}>Экспорт JSON</Button></Space>
   <Row gutter={[12,12]}><Col xs={12} md={6}><Statistic title="План периода" value={period.periodTotalRub} suffix="₽"/></Col><Col xs={12} md={6}><Statistic title="План за год" value={period.yearTotalRub} suffix="₽"/></Col><Col xs={12} md={6}><Statistic title="В месяц" value={period.monthTotalRub} suffix="₽"/></Col><Col xs={12} md={6}><Statistic title="Участков в расчёте" value={period.ownerPlots}/></Col></Row>
   <Table rowKey="id" size="small" pagination={{pageSize:10}} columns={columns} dataSource={period.lines as Line[]}/>
  </Card>
  <Card title="Файл сметы выбранного периода"><Space wrap><input type="file" accept=".pdf,.xlsx,.csv,.json,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,application/json" onChange={event=>setUploadFile(event.target.files?.[0]??null)}/><Button type="primary" disabled={!uploadFile||uploading} loading={uploading} onClick={()=>void attachBudgetFile()}>Прикрепить файл</Button></Space><Text type="secondary">До 15 МБ · PDF, XLSX, CSV, JSON · SHA-256. В static-файлы сохраняются в IndexedDB; в API — в PostgreSQL с записью аудита.</Text><Table rowKey="id" size="small" pagination={false} dataSource={budgetAttachments} columns={[{title:'Файл',dataIndex:'fileName'},{title:'Размер',dataIndex:'sizeBytes',render:v=>(Number(v)/1024).toFixed(1)+' КБ'},{title:'SHA-256',dataIndex:'sha256',render:v=><Text code>{String(v).slice(0,16)}…</Text>},{title:'Действия',key:'actions',render:(_,row)=><Space><Button size="small" onClick={()=>void openBudgetAttachment(row,false)}>Открыть</Button><Button size="small" onClick={()=>void openBudgetAttachment(row,true)}>Скачать</Button></Space>}]} locale={{emptyText:'Файл для этого периода и раздела ещё не прикреплён'}}/></Card>
  <Card title="Загрузка и авторазбор выгрузок CSV / JSON / XLSX"><BulkImportPanel role={role}/><Text type="secondary">Перед сохранением проверь распознанные строки, период и фактические суммы.</Text></Card>
  <Card title="Сводка ГИР БО и сверка"><ParagraphFallback text={note}/><Table rowKey="year" size="small" pagination={false} dataSource={gir} columns={[{title:'Год',dataIndex:'year'},{title:'Поступления, ₽',dataIndex:'receivedRub'},{title:'Расходы, ₽',dataIndex:'spentRub'},{title:'Остаток, ₽',dataIndex:'cashEndRub'}]}/><Tag color="gold">Сверка требует подтверждения первичными документами</Tag></Card>
  <Card title="Реестр документов"><Table rowKey="id" size="small" dataSource={documents} pagination={{pageSize:8}} columns={[{title:'Документ',dataIndex:'title'},{title:'Категория',dataIndex:'category',render:v=>v??'—'},{title:'Дата загрузки',dataIndex:'uploadedAt',render:v=>v?new Date(v).toLocaleDateString('ru-RU'):'—'}]}/></Card>
  <Card title="Интеграции: 1С и Контур.Экстерн"><IntegrationsPanel role={role}/></Card>
 </Space>;
}
function ParagraphFallback({text}:{text:string}){return <p>{text}</p>}
