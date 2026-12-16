import { useState } from 'react';
import { Alert, Button, Card, Checkbox, Space, Typography, Upload, message } from 'antd';
import { UploadOutlined, DownloadOutlined } from '@ant-design/icons';
import { parseBulkFile, type BulkImportResult } from '../utils/bulkImport';
import type { RoleCode } from '@spk/permissions';
const { Text, Paragraph }=Typography;
const STORAGE_KEY='spk-imported-public-data-v1';
const labels:Record<string,string>={infrastructure:'Инфраструктура',announcements:'Объявления',meetings:'Собрания',agendaProjects:'Повестка',accessPoints:'Точки доступа',revisionNotes:'Ревизия',membershipBudget:'Членская смета',targetBudget:'Целевая смета',documents:'Открытые документы'};
const apiEnabled=import.meta.env.VITE_USE_API!=='false';
export default function BulkImportPanel({role}:{role:RoleCode|string}) {
 const [result,setResult]=useState<BulkImportResult|null>(null); const [selected,setSelected]=useState<string[]>([]); const [busy,setBusy]=useState(false); const [publishDocument,setPublishDocument]=useState(false);
 async function load(file:File){try{const parsed=await parseBulkFile(file,String(role));setResult(parsed);setSelected(Object.keys(parsed.sections));if(parsed.warnings.length)message.warning('Файл разобран с предупреждениями');else message.success('Файл разобран');}catch(e){message.error(e instanceof Error?e.message:'Ошибка чтения файла');}return false;}
 async function apply(){if(!result)return;setBusy(true);try{
  const payload=Object.fromEntries(selected.filter(k=>result.sections[k]!==undefined).map(k=>[k,k==='documents'?{items:((result.sections[k] as {items?:Array<Record<string,unknown>>}).items??[]).map(doc=>({...doc,isPublic:publishDocument}))}:result.sections[k]]));
  if(apiEnabled){for(const [section,content] of Object.entries(payload)){await fetch('/api/admin/landing/'+encodeURIComponent(section),{method:'PATCH',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({content})}).then(r=>{if(!r.ok)throw new Error('PATCH '+section+': HTTP '+r.status);});}}
  else {let current:Record<string,unknown>={};try{current=JSON.parse(localStorage.getItem(STORAGE_KEY)??'{}') as Record<string,unknown>}catch{};Object.assign(current,payload);localStorage.setItem(STORAGE_KEY,JSON.stringify(current));window.dispatchEvent(new CustomEvent('spk-imported-data-changed',{detail:current}));}
  message.success(apiEnabled?'Выбранные разделы отправлены на сервер':'Изменения сохранены в localStorage');
 }catch(e){message.error(e instanceof Error?e.message:'Не удалось применить импорт');}finally{setBusy(false);}}
 function download(){if(!result)return;const data=Object.fromEntries(selected.map(k=>[k,result.sections[k]]));const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='spk-imported-sections.json';a.click();URL.revokeObjectURL(url);}
 return <Card title="Импорт из файла" style={{marginBottom:16}}>
  <Upload accept=".xlsx,.csv,.docx,.txt,.md,.pdf,.json" maxCount={1} showUploadList={false} beforeUpload={load}><Button icon={<UploadOutlined/>}>Выбрать файл</Button></Upload>
  {result&&<Space direction="vertical" style={{width:'100%',marginTop:12}}>
   <Text strong>{result.sourceName}</Text>
   <Paragraph type="secondary">Предпросмотр: слева — текущее содержимое, справа — импортируемое. Отметь разделы, которые нужно применить.</Paragraph>
   {Object.entries(result.sections).map(([key,value])=><Card size="small" key={key} title={<Checkbox checked={selected.includes(key)} onChange={e=>setSelected(v=>e.target.checked?[...v,key]:v.filter(x=>x!==key))}>{labels[key]??key}</Checkbox>}>
    <Space align="start" style={{width:'100%'}}><div style={{flex:1,minWidth:0}}><Text type="secondary">Было</Text><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:160,overflow:'auto'}}>{JSON.stringify((JSON.parse(localStorage.getItem(STORAGE_KEY)??'{}') as Record<string,unknown>)[key]??null,null,2)}</pre></div><div style={{flex:1,minWidth:0}}><Text type="secondary">Станет</Text><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:160,overflow:'auto'}}>{JSON.stringify(value,null,2)}</pre></div></Space>
   </Card>)}
   {result.document && <Checkbox checked={publishDocument} onChange={e=>setPublishDocument(e.target.checked)}>Опубликовать текст документа на открытой главной (перед публикацией проверь персональные данные)</Checkbox>}{result.warnings.map((w,i)=><Alert key={w.code+i} type="warning" showIcon message={w.message}/>)}
   <Space wrap><Button type="primary" loading={busy} disabled={!selected.length} onClick={()=>void apply()}>Применить выбранные разделы</Button><Button icon={<DownloadOutlined/>} onClick={download}>Скачать обновлённые JSON</Button></Space>
  </Space>}
 </Card>;
}
