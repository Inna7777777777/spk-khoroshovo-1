import { useState } from 'react';
import { Alert, Button, Card, Checkbox, Select, Space, Typography, Upload, message } from 'antd';
import { UploadOutlined, DownloadOutlined } from '@ant-design/icons';
import { parseBulkFile, type BulkImportResult } from '../utils/bulkImport';
import { dataAdapter } from '../lib/dataAdapter';
import type { RoleCode } from '@spk/permissions';
const { Text, Paragraph }=Typography;
const STORAGE_KEY='spk-imported-public-data-v1';
const labels:Record<string,string>={infrastructure:'Инфраструктура',announcements:'Объявления',meetings:'Собрания',agendaProjects:'Повестка',accessPoints:'Точки доступа',revisionNotes:'Ревизия',membershipBudget:'Членская смета',targetBudget:'Целевая смета',documents:'Открытые документы'};
const apiEnabled=dataAdapter.mode==='api';
const sectionAccess:Record<string,string[]>={ADMIN:Object.keys(labels),CHAIRMAN:['infrastructure','announcements','meetings','agendaProjects','accessPoints','membershipBudget','targetBudget','documents'],BOARD:['infrastructure','announcements','meetings','agendaProjects','accessPoints','membershipBudget','targetBudget','documents'],ACCOUNTANT:['membershipBudget','targetBudget'],AUDITOR:['revisionNotes']};

async function preserveAccountantActuals(section:string, content:unknown, role:string):Promise<unknown> {
 if(!['membershipBudget','targetBudget'].includes(section)||['ACCOUNTANT','ADMIN'].includes(role))return content;
 const next=content as {lines?:Array<Record<string,unknown>>};
 if(!Array.isArray(next?.lines))return content;
 let previous:Record<string,unknown>={lines:[]};
 if(apiEnabled) {
  const json=await dataAdapter.request<{content?:Record<string,unknown>}>('public/landing');
  previous=(json.content?.[section]??{lines:[]}) as Record<string,unknown>;
 } else {
  const local=JSON.parse(localStorage.getItem(STORAGE_KEY)??'{}') as Record<string,unknown>;
  previous=(local[section]??{}) as Record<string,unknown>;
  if(!Array.isArray(previous.lines)) {
   const file=section==='membershipBudget'?'budget-membership.json':'budget-target.json';
   const response=await fetch(import.meta.env.BASE_URL+'data/'+file);
   if(!response.ok)throw new Error('Не удалось прочитать текущую смету: фактические суммы не будут затронуты.');
   previous={lines:await response.json()};
  }
 }
 const old=Array.isArray(previous.lines)?previous.lines as Array<Record<string,unknown>>:[];
 const byLabel=new Map<string,Record<string,unknown>>(old.map(line=>[String(line.label??'').trim().toLocaleLowerCase('ru-RU'),line] as [string,Record<string,unknown>]));
 const used=new Set<string>();
 const lines:Array<Record<string,unknown>>=next.lines.map(line=>{
  const key=String(line.label??'').trim().toLocaleLowerCase('ru-RU');
  const prior:Record<string,unknown>|undefined=old.find(x=>String(x.id)===String(line.id))??byLabel.get(key);
  if(prior)used.add(String(prior.id));
  return {...line,id:prior?.id??line.id,spentRub:prior?.spentRub??null};
 });
 for(const prior of old)if(prior.spentRub!==null&&prior.spentRub!==undefined&&!used.has(String(prior.id)))lines.push(prior);
 return {...next,lines};
}
export default function BulkImportPanel({role}:{role:RoleCode|string}) {
 const [result,setResult]=useState<BulkImportResult|null>(null); const [selected,setSelected]=useState<string[]>([]); const [busy,setBusy]=useState(false); const [ocrStatus,setOcrStatus]=useState(''); const [publishDocument,setPublishDocument]=useState(false); const [documentCategory,setDocumentCategory]=useState('other'); const [existing,setExisting]=useState<Record<string,unknown>>({});
 async function load(file:File){try{const parsed=await parseBulkFile(file,String(role),async source=>{if(!apiEnabled)throw new Error('Серверное распознавание доступно только при подключённом API.');setOcrStatus('Распознаём скан на сервере...');const bytes=new Uint8Array(await source.arrayBuffer());let binary='';for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+0x8000,bytes.length)));const contentBase64=btoa(binary);try{return await dataAdapter.request<{text:string;pagesCount:number;engine:string}>('documents/ocr',{method:'POST',body:JSON.stringify({fileName:source.name,mimeType:source.type,contentBase64})});}finally{setOcrStatus('');}});setPublishDocument(false);setDocumentCategory('other');setResult(parsed);setSelected(Object.keys(parsed.sections).filter(key=>key!=='membershipBudget'&&key!=='targetBudget'));let snapshot:Record<string,unknown>={};if(apiEnabled){const json=await dataAdapter.request<{content?:Record<string,unknown>}>('public/landing');snapshot=json.content??{};}else{try{snapshot=JSON.parse(localStorage.getItem(STORAGE_KEY)??'{}') as Record<string,unknown>;}catch{snapshot={};}}setExisting(snapshot);if(parsed.warnings.length)message.warning('Файл разобран с предупреждениями');else message.success('Файл разобран');}catch(e){setOcrStatus('');message.error(e instanceof Error?e.message:'Ошибка чтения файла');}return false;}
 async function apply(){if(!result)return;setBusy(true);try{
  const payload:Record<string,unknown>={};
  for(const key of selected){if(result.sections[key]===undefined)continue;let value:unknown=result.sections[key];if(key==='documents')value={items:((value as {items?:Array<Record<string,unknown>>}).items??[]).map(doc=>({...doc,category:documentCategory,isPublic:publishDocument,showTextPreview:true}))};payload[key]=await preserveAccountantActuals(key,value,String(role));}
  if(apiEnabled){for(const [section,content] of Object.entries(payload)){await dataAdapter.request('admin/landing/'+encodeURIComponent(section),{method:'PATCH',body:JSON.stringify({content})});}}
  else {let current:Record<string,unknown>={};try{current=JSON.parse(localStorage.getItem(STORAGE_KEY)??'{}') as Record<string,unknown>}catch{};Object.assign(current,payload);localStorage.setItem(STORAGE_KEY,JSON.stringify(current));window.dispatchEvent(new CustomEvent('spk-imported-data-changed',{detail:current}));}
  message.success(apiEnabled?'Выбранные разделы отправлены на сервер':'Изменения сохранены в localStorage');
 }catch(e){message.error(e instanceof Error?e.message:'Не удалось применить импорт');}finally{setBusy(false);}}
 function download(){if(!result)return;const data=Object.fromEntries(selected.map(k=>[k,result.sections[k]]));const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='spk-imported-sections.json';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),60000);}
 function downloadText(){if(!result?.document)return;const blob=new Blob([result.document.extractedText],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=(result.sourceName.replace(/\.[^.]+$/,'')||'recognized-document')+'.txt';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),60000);}
 function printText(){if(!result?.document)return;const target=window.open('','_blank');if(!target){message.warning('Разреши всплывающее окно для печати.');return;}const pre=target.document.createElement('pre');pre.style.whiteSpace='pre-wrap';pre.style.fontFamily='serif';pre.textContent=result.document.extractedText;target.document.body.appendChild(pre);target.document.title=result.sourceName;target.focus();target.print();}
 return <Card title="Импорт из файла" style={{marginBottom:16}}>
  <Upload.Dragger accept=".xlsx,.csv,.tsv,.docx,.txt,.md,.pdf,.json,.jpg,.jpeg,.png,.webp" maxCount={1} showUploadList={false} beforeUpload={load} style={{padding:12}}><p className="ant-upload-drag-icon"><UploadOutlined/></p><p className="ant-upload-text">Перетащи таблицу или документ сюда либо нажми для выбора</p><p className="ant-upload-hint">XLSX, CSV, TSV, JSON, DOCX, TXT, MD, PDF или сканы JPG/PNG/WEBP · до 15 МБ</p></Upload.Dragger>
  {ocrStatus&&<Alert type="info" showIcon message={ocrStatus} style={{marginTop:12}}/>}
  {result&&<Space direction="vertical" style={{width:'100%',marginTop:12}}>
   <Text strong>{result.sourceName}</Text>
   {result.document&&<Card size="small" title="Распознанный текст — предпросмотр"><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:360,overflow:"auto",margin:0}}>{result.document.extractedText}</pre></Card>}
   <Paragraph type="secondary">Предпросмотр: слева — текущее содержимое, справа — импортируемое. Отметь разделы, которые нужно применить. Сметы импортируются отдельно в разделе «Интеграции» с обязательным выбором периода.</Paragraph>
   {Object.entries(result.sections).map(([key,value])=><Card size="small" key={key} title={<Checkbox checked={selected.includes(key)} disabled={((key==='membershipBudget'||key==='targetBudget')&&!['ACCOUNTANT','ADMIN'].includes(String(role)))||!(sectionAccess[String(role)]??[]).includes(key)||(key==='accessPoints'&&result.warnings.some(w=>w.code==='ACCESS_POINTS_COUNT'))} onChange={e=>setSelected(v=>e.target.checked?[...v,key]:v.filter(x=>x!==key))}>{labels[key]??key}</Checkbox>}>
    <Space align="start" style={{width:'100%'}}><div style={{flex:1,minWidth:0}}><Text type="secondary">Было</Text><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:160,overflow:'auto'}}>{JSON.stringify(existing[key]??null,null,2)}</pre></div><div style={{flex:1,minWidth:0}}><Text type="secondary">Станет</Text><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:160,overflow:'auto'}}>{JSON.stringify(value,null,2)}</pre></div></Space>
   </Card>)}
   {result.document && <Space wrap><Select aria-label="Категория открытого документа" value={documentCategory} onChange={setDocumentCategory} style={{minWidth:210}} options={[{value:'charter',label:'Устав и положения'},{value:'meetings',label:'Собрания и протоколы'},{value:'finance',label:'Сметы и финансы'},{value:'revision',label:'Ревизия'},{value:'infrastructure',label:'Инфраструктура'},{value:'other',label:'Прочее'}]}/><Checkbox checked={publishDocument} onChange={e=>setPublishDocument(e.target.checked)}>Опубликовать текст документа на открытой главной (перед публикацией проверь персональные данные)</Checkbox></Space>}{result.warnings.map((w,i)=><Alert key={w.code+i} type="warning" showIcon message={w.message}/>)}
   <Space wrap><Button type="primary" loading={busy} disabled={!selected.length} onClick={()=>void apply()}>Применить выбранные разделы</Button><Button icon={<DownloadOutlined/>} onClick={download}>Скачать обновлённые JSON</Button>{result.document&&<><Button onClick={downloadText}>Скачать TXT</Button><Button onClick={printText}>Печать</Button></>}</Space>
  </Space>}
 </Card>;
}
