import { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, List, Space, Typography, message } from 'antd';
import { api } from '../lib/api';

const { Text, Paragraph } = Typography;
type ApplicationDocument = { id:string; title:string; workflowStatus:string; plotNumber:string|null; versions:Array<{fileName:string;sizeBytes:number;createdAt:string}> };
const statusLabels:Record<string,string>={DRAFT:'Отправлен на проверку',IN_REVIEW:'На рассмотрении',APPROVED:'Проверен',SIGNED:'Подписан',ARCHIVED:'В архиве'};
const mimeByExtension:Record<string,string>={pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};

export default function VerificationDocumentsPanel(){
 const [items,setItems]=useState<ApplicationDocument[]>([]);
 const [title,setTitle]=useState('');
 const [plotNumber,setPlotNumber]=useState('');
 const [file,setFile]=useState<File|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 async function refresh(){try{setItems(await api<ApplicationDocument[]>('documents?category=APPLICATION'));}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить документы.');}}
 useEffect(()=>{void refresh();},[]);
 async function upload(){
  if(!title.trim()||!plotNumber.trim()||!file){setError('Укажи название документа, номер участка и выбери файл.');return;}
  if(file.size>15*1024*1024){setError('Размер файла не должен превышать 15 МБ.');return;}
  const ext=file.name.split('.').pop()?.toLowerCase()??'';
  const mimeType=mimeByExtension[ext];
  if(!mimeType){setError('Разрешены PDF, DOC, DOCX, XLS и XLSX.');return;}
  setBusy(true);setError('');
  try{
   const dataUrl=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('FILE_READ_FAILED'));reader.onerror=()=>reject(new Error('FILE_READ_FAILED'));reader.readAsDataURL(file);});
   const contentBase64=dataUrl.slice(dataUrl.indexOf(',')+1);
   await api('documents/upload',{method:'POST',body:JSON.stringify({title:title.trim(),category:'APPLICATION',fileName:file.name,mimeType,contentBase64,plotNumber:plotNumber.trim()})});
   setTitle('');setFile(null);message.success('Документ передан в закрытую очередь проверки.');await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить документ.');}
  finally{setBusy(false);}
 }
 return <Card size="small" title="Подтверждение сведений и документы" style={{marginTop:16}}>
  <Paragraph>Здесь можно передать подтверждения членства в СПК, права собственности, аренды или иного основания пользования участком. Документы доступны заявителю и уполномоченным проверяющим, не публикуются на открытой странице. Самостоятельная загрузка не означает автоматического подтверждения сведений или изменения прав.</Paragraph>
  {error&&<Alert type="error" showIcon message={error} style={{marginBottom:12}}/>}
  <Space direction="vertical" style={{width:'100%'}}>
   <Input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Что подтверждает документ (например, выписка ЕГРН)"/>
   <Input value={plotNumber} onChange={e=>setPlotNumber(e.target.value)} placeholder="Номер участка"/>
   <input key={file?file.name:'empty'} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx" onChange={e=>setFile(e.target.files?.[0]??null)}/>
   {file&&<Text type="secondary">{file.name} · {(file.size/1024/1024).toFixed(2)} МБ</Text>}
   <Button type="primary" loading={busy} disabled={!file||!title.trim()||!plotNumber.trim()} onClick={()=>void upload()}>Загрузить для проверки</Button>
  </Space>
  <div style={{marginTop:16}}><Text strong>Мои документы</Text><List size="small" dataSource={items} locale={{emptyText:'Пока нет загруженных документов'}} renderItem={item=><List.Item><List.Item.Meta title={item.title} description={<>{item.versions[0]?.fileName??'Файл'} · {statusLabels[item.workflowStatus]??item.workflowStatus}{item.plotNumber?' · участок '+item.plotNumber:''}</>}/></List.Item>}/></div>
 </Card>;
}
