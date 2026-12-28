import { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, List, Select, Space, Tag, Typography, Upload, message } from 'antd';
import { UploadOutlined, ReloadOutlined } from '@ant-design/icons';
import { BUDGET_PERIODS, calculateBudgetPeriod, dataAdapter, type BudgetPeriodId } from '../lib/dataAdapter';
import { parseBulkFile, type BulkImportResult } from '../utils/bulkImport';

const { Text } = Typography;
type ImportSection = 'membershipBudget' | 'targetBudget';
type LogEntry = { id:string; fileName:string; section:string; periodId:string; sha256:string; sizeBytes:number; uploadedAt:string; storage:'browser'|'server' };
type ModuleStatus = { status:string; enabled?:boolean; missing?:string[]; provider?:string; central?:boolean; fire?:boolean };
function integrationStatusLabel(status?:string){
 if(status==='configured')return 'Конфигурация задана';
 if(status==='not_configured')return 'Не настроено';
 if(status==='local_only')return 'Только локально';
 if(status==='unavailable')return 'Недоступно';
 if(status==='checking')return 'Проверяется';
 return status??'Не проверено';
}
type ChannelDraft = { id:'max'|'whatsapp'|'vk'|'telegram'; label:string; url:string|null; note:string; botUrl?:string|null };
const CHANNELS:ChannelDraft[]=[
 {id:'max',label:'MAX',url:null,note:'Официальный канал / чат',botUrl:null},
 {id:'whatsapp',label:'WhatsApp',url:null,note:'Официальный канал / чат',botUrl:null},
 {id:'vk',label:'ВКонтакте',url:null,note:'Официальная группа',botUrl:null},
 {id:'telegram',label:'Telegram',url:null,note:'Официальный канал / чат',botUrl:null},
];
const LOG_KEY = 'integration-import-log';
const MIME:Record<string,string> = { csv:'text/csv', json:'application/json', xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf:'application/pdf' };

async function base64(file:File):Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = ''; for (let i=0;i<bytes.length;i+=0x8000) binary += String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return btoa(binary);
}
export default function IntegrationsPanel({role}:{role:string}) {
  const [section,setSection] = useState<ImportSection>('membershipBudget');
  const [periodId,setPeriodId] = useState<BudgetPeriodId>('2025-2026');
  const [preview,setPreview] = useState<BulkImportResult|null>(null);
  const [file,setFile] = useState<File|null>(null);
  const [busy,setBusy] = useState(false);
  const [log,setLog] = useState<LogEntry[]>([]);
  const [status,setStatus] = useState<{oneC?:{status:string};kontur?:{status:string};modules?:Record<string,ModuleStatus>}|null>(null);
  const [channels,setChannels] = useState<ChannelDraft[]>(CHANNELS);
  const [channelsBusy,setChannelsBusy] = useState(false);
  const [konturMessage,setKonturMessage] = useState('');
  const [oneCMessage,setOneCMessage] = useState('');
  const [reports,setReports] = useState<unknown[]>([]);
  const [documentMessage,setDocumentMessage] = useState('');
  const [docRegistry,setDocRegistry] = useState<Array<Record<string,unknown>>>([]);
  const local = dataAdapter.isStatic;

  async function refreshStatus() {
    if(local) { setStatus({oneC:{status:'local_only'},kontur:{status:'local_only'}}); return; }
    try { setStatus(await dataAdapter.request<{oneC?:{status:string};kontur?:{status:string};modules?:Record<string,ModuleStatus>}>('integrations/status')); } catch (error) { setKonturMessage(error instanceof Error?error.message:'Не удалось получить статус интеграций'); }
  }
  useEffect(()=>{ void (async()=>{const saved=await dataAdapter.readSnapshot<LogEntry[]>(LOG_KEY);setLog(saved??[]);if(local){setDocRegistry(await dataAdapter.readSnapshot<Array<Record<string,unknown>>>('integration-document-registry')??[]);}else{try{const docs=await dataAdapter.request<any[]>('documents');setDocRegistry(docs.map(doc=>({id:doc.id,documentId:doc.id,title:doc.title,category:doc.category,...(doc.versions?.[0]??{})})));}catch{/* document list is optional until docs:read is granted */}}if(!local){try{const landing=await dataAdapter.request<{content?:Record<string,any>}>('public/landing');const saved=landing.content?.messengerLinks?.items;if(Array.isArray(saved))setChannels(CHANNELS.map(base=>({...base,...(saved.find((item:ChannelDraft)=>item.id===base.id)??{})})));}catch{/* channel links remain editable with empty defaults */}}await refreshStatus();})(); },[]);
  async function saveChannels(){
    if(local){message.warning('В локальном режиме ссылки не публикуются на сервере.');return;}
    for(const item of channels)for(const value of [item.url,item.botUrl])if(value){try{const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password)throw new Error();}catch{message.error('Для ссылок разрешён только корректный HTTPS URL без логина и пароля.');return;}}
    setChannelsBusy(true);try{await dataAdapter.request('admin/landing/messengerLinks',{method:'PATCH',body:JSON.stringify({content:{items:channels.map(item=>({...item,url:item.url?.trim()||null,botUrl:item.botUrl?.trim()||null,note:item.note.trim()}))}})});message.success('Официальные ссылки сохранены.');}catch(error){message.error(error instanceof Error?error.message:'Не удалось сохранить ссылки каналов');}finally{setChannelsBusy(false);}
  }
  async function prepare(selected?:File) {
    if(!selected)return;
    const ext=selected.name.split('.').pop()?.toLowerCase()??'';
    if(!['csv','json','xlsx'].includes(ext)){message.error('Для импорта сметы выбери CSV, JSON или XLSX.');return;}
    if(selected.size>15*1024*1024){message.error('Максимальный размер файла — 15 МБ.');return;}
    if(selected.type!==MIME[ext]){message.error('MIME-тип файла не соответствует расширению.');return;}
    setBusy(true);try{const parsed=await parseBulkFile(selected,role);setFile(selected);setPreview(parsed);message.success('Файл проверен, SHA-256 рассчитан. Проверь предпросмотр перед сохранением.');}catch(error){message.error(error instanceof Error?error.message:'Не удалось разобрать файл');}finally{setBusy(false);}
  }
  async function confirmImport() {
    if(!file||!preview)return;setBusy(true);
    try {
      const rows=((preview.sections[section] as {lines?:Array<Record<string,unknown>>}|undefined)?.lines??[]);
      if(!rows.length)throw new Error('В документе не распознаны строки сметы.');
      if(local) {
        const meta=BUDGET_PERIODS[periodId];
        const declaredPlots=Number((preview.sections[section] as {ownerPlots?:number}|undefined)?.ownerPlots);
        const ownerPlots=Number.isInteger(declaredPlots)&&declaredPlots>0?declaredPlots:meta.ownerPlots;
        const lines=rows.map((row,index)=>{
          const month=typeof row.monthRub==='number'?row.monthRub:null;
          const year=typeof row.yearRub==='number'?row.yearRub:(month===null?null:month*12);
          const period=typeof row.periodRub==='number'?row.periodRub:(year===null?month===null?null:month*meta.months:year*meta.months/12);
          return {...row,id:String(row.id??'local-'+index),label:String(row.label??('Статья '+(index+1))),note:String(row.note??row.status??''),planRub:meta.months===17?period:year,spentRub:null};
        });
        const calculated=calculateBudgetPeriod(periodId,lines); const total=lines.reduce((sum,row)=>sum+(Number(row.planRub)||0),0);
        const yearTotal=meta.months===17?total*12/17:total;
        const period={...calculated,...meta,ownerPlots,lines,yearTotalRub:yearTotal,periodTotalRub:total,monthTotalRub:total/meta.months,perPlotYearRub:yearTotal/ownerPlots,perPlotPeriodRub:total/ownerPlots};
        await dataAdapter.saveBudgetPeriod(section,period);
      } else {
        await dataAdapter.request('integrations/1c/import',{method:'POST',body:JSON.stringify({fileName:file.name,mimeType:file.type,contentBase64:await base64(file),section,periodId,ownerPlots:(preview.sections[section] as {ownerPlots?:number}|undefined)?.ownerPlots??BUDGET_PERIODS[periodId].ownerPlots})});
      }
      const entry:LogEntry={id:crypto.randomUUID(),fileName:file.name,section,periodId,sha256:preview.sha256,sizeBytes:file.size,uploadedAt:new Date().toISOString(),storage:local?'browser':'server'};
      const next=[entry,...log].slice(0,100);setLog(next);
      if(local)await dataAdapter.saveSnapshot(LOG_KEY,next);
      window.dispatchEvent(new CustomEvent('spk-budget-period-changed',{detail:{section,periodId}}));
      setPreview(null);setFile(null);message.success(local?'Смета сохранена только в этом браузере (IndexedDB/localStorage).':'Смета сохранена на сервере; операция записана в аудит.');
    } catch(error) { message.error(error instanceof Error?error.message:'Импорт не выполнен'); } finally { setBusy(false); }
  }
  async function uploadKonturReceipt(selected?:File) {
    if(!selected)return;
    if(selected.type!=='application/pdf'||!selected.name.toLowerCase().endsWith('.pdf')||selected.size>15*1024*1024){message.error('Нужен PDF до 15 МБ.');return;}
    setBusy(true);try{
      if(new TextDecoder().decode(await selected.slice(0,5).arrayBuffer())!=='%PDF-')throw new Error('Файл не имеет корректной PDF-сигнатуры.');
      const digest=await crypto.subtle.digest('SHA-256',await selected.arrayBuffer());
      const sha=Array.from(new Uint8Array(digest)).map(v=>v.toString(16).padStart(2,'0')).join('');
      if(local){const current=await dataAdapter.readSnapshot<LogEntry[]>('kontur-local-receipts')??[];await dataAdapter.saveSnapshot('kontur-local-receipts',[{id:crypto.randomUUID(),fileName:selected.name,sha256:sha,sizeBytes:selected.size,uploadedAt:new Date().toISOString(),storage:'browser',contentBase64:await base64(selected)} as unknown as LogEntry,...current]);const docs=await dataAdapter.readSnapshot<Array<Record<string,unknown>>>('integration-document-registry')??[];const entry={id:crypto.randomUUID(),documentId:crypto.randomUUID(),title:selected.name+' — '+periodId,fileName:selected.name,category:'TAX_REPORT',periodId,sha256:sha,sizeBytes:selected.size,uploadedAt:new Date().toISOString(),storage:'browser',contentBase64:await base64(selected)};const next=[entry,...docs];await dataAdapter.saveSnapshot('integration-document-registry',next);setDocRegistry(next);setKonturMessage('Квитанция сохранена локально. Ничего не отправлено на сервер или в Контур.');}
      else {await dataAdapter.request('integrations/kontur/receipts',{method:'POST',body:JSON.stringify({fileName:selected.name,mimeType:selected.type,contentBase64:await base64(selected),periodId})});const docs=await dataAdapter.request<any[]>('documents');setDocRegistry(docs.map(doc=>({id:doc.id,documentId:doc.id,title:doc.title,category:doc.category,...(doc.versions?.[0]??{})})));setKonturMessage('PDF-квитанция сохранена в реестре документов; SHA-256 проверен.');}
    }catch(error){setKonturMessage(error instanceof Error?error.message:'Не удалось сохранить PDF-квитанцию');}finally{setBusy(false);}
  }
  async function syncOneC(){if(local){setOneCMessage('В локальном режиме OData отключён; файл обрабатывается только в браузере.');return;}setBusy(true);try{const result=await dataAdapter.request<{status:string;message:string}>('integrations/1c/sync',{method:'POST'});setOneCMessage(result.message??('Статус: '+result.status));}catch(error){setOneCMessage(error instanceof Error?error.message:'Синхронизация 1С недоступна');}finally{setBusy(false);}}
  async function loadKonturReports(){if(local){setKonturMessage('В локальном режиме внешние статусы недоступны.');return;}setBusy(true);try{const result=await dataAdapter.request<{status:string;message?:string;reports?:unknown[]}>('integrations/kontur/reports');setReports(result.reports??[]);setKonturMessage(result.message??('Статус: '+result.status));}catch(error){setKonturMessage(error instanceof Error?error.message:'Не удалось прочитать статусы Контур.Экстерн');}finally{setBusy(false);}}
  async function syncKontur(){if(local){setKonturMessage('В локальном режиме внешняя синхронизация отключена.');return;}setBusy(true);try{const result=await dataAdapter.request<{status:string;message?:string;reports?:unknown[]}>('integrations/kontur/sync',{method:'POST'});setReports(result.reports??[]);setKonturMessage(result.message??('Статус: '+result.status));}catch(error){setKonturMessage(error instanceof Error?error.message:'Синхронизация недоступна');}finally{setBusy(false);}}
  async function downloadRegistryDocument(doc:Record<string,unknown>) {
    try {
      const item=local?doc as {fileName?:string;mimeType?:string;contentBase64?:string}:await dataAdapter.request<{fileName:string;mimeType:string;contentBase64:string}>('documents/'+encodeURIComponent(String(doc.documentId??doc.id))+'/download');
      if(!item.contentBase64)throw new Error('Файл недоступен для скачивания в этом режиме.');
      const binary=atob(item.contentBase64);const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
      const url=URL.createObjectURL(new Blob([bytes],{type:item.mimeType??'application/octet-stream'}));const a=document.createElement('a');a.href=url;a.download=item.fileName??String(doc.fileName??'document');a.click();URL.revokeObjectURL(url);
    }catch(error){message.error(error instanceof Error?error.message:'Не удалось скачать документ');}
  }
  async function registerOtherDocument(selected?:File) {
    if(!selected)return;const ext=selected.name.split('.').pop()?.toLowerCase()??'';
    if(!MIME[ext]||selected.size>15*1024*1024||selected.type!==MIME[ext]){message.error('Разрешены CSV, JSON, XLSX или PDF до 15 МБ с корректным MIME-типом.');return;}
    setBusy(true);try{if(ext==='pdf'&&new TextDecoder().decode(await selected.slice(0,5).arrayBuffer())!=='%PDF-')throw new Error('Файл не имеет корректной PDF-сигнатуры.');const digest=await crypto.subtle.digest('SHA-256',await selected.arrayBuffer());const sha=Array.from(new Uint8Array(digest)).map(v=>v.toString(16).padStart(2,'0')).join('');
      if(local){const current=await dataAdapter.readSnapshot<Array<Record<string,unknown>>>('integration-document-registry')??[];const entry={id:crypto.randomUUID(),documentId:crypto.randomUUID(),title:selected.name+' — '+periodId,fileName:selected.name,mimeType:selected.type,sizeBytes:selected.size,sha256:sha,periodId,uploadedAt:new Date().toISOString(),storage:'browser',contentBase64:await base64(selected)};const next=[entry,...current];await dataAdapter.saveSnapshot('integration-document-registry',next);setDocRegistry(next);setDocumentMessage('Документ зарегистрирован локально; файл хранится в браузере.');}
      else {await dataAdapter.request('integrations/documents/import',{method:'POST',body:JSON.stringify({fileName:selected.name,mimeType:selected.type,contentBase64:await base64(selected),periodId})});const docs=await dataAdapter.request<any[]>('documents');setDocRegistry(docs.map(doc=>({title:doc.title,category:doc.category,...(doc.versions?.[0]??{})})));setDocumentMessage('Документ добавлен в серверный реестр. SHA-256: '+sha);}
    }catch(error){setDocumentMessage(error instanceof Error?error.message:'Не удалось зарегистрировать документ');}finally{setBusy(false);}
  }
  return <Space direction="vertical" size="middle" style={{width:'100%'}}>
    <Card title="Интеграции: 1С и Контур.Экстерн" extra={<Button icon={<ReloadOutlined/>} onClick={()=>void refreshStatus()}>Обновить статус</Button>}>
      {local?<Alert type="info" showIcon message="Локальное хранение" description="В режиме static разбор и сохранение выполняются в браузере (IndexedDB с fallback на localStorage). На сервер и во внешние сервисы данные не отправляются."/>:
        <><Space wrap><Tag color={status?.oneC?.status==='configured'?'gold':'default'}>1С: {integrationStatusLabel(status?.oneC?.status)}</Tag><Tag color={status?.kontur?.status==='configured'?'gold':'default'}>Контур: {integrationStatusLabel(status?.kontur?.status)}</Tag><Text type="secondary">Статус показывает наличие настроек, а не успешный обмен. Реальное соединение проверяется отдельной синхронизацией; секреты не передаются в браузер.</Text></Space>
        <Typography.Title level={5}>Статус модулей портала</Typography.Title>
        <List size="small" dataSource={[['LiveKit · звонки','livekit'],['Камера Центральных ворот','camera-central'],['Камера Пожарных ворот','camera-fire'],['Погода','weather'],['Чат','chat'],['Форум','forum'],['MAX','max'],['WhatsApp','whatsapp'],['ВКонтакте','vk'],['Telegram','telegram']]} renderItem={([label,key])=>{const item:ModuleStatus|undefined=key==='camera-central'?{status:status?.modules?.cameras?.central?'configured':'not_configured'}:key==='camera-fire'?{status:status?.modules?.cameras?.fire?'configured':'not_configured'}:status?.modules?.[key];return <List.Item><Space wrap><Text strong>{label}</Text><Tag color={item?.status==='configured'?'gold':'gold'}>{integrationStatusLabel(item?.status)}</Tag>{item?.missing?.length? <Text type="secondary">Не заданы в .env: {item.missing.join(', ')}</Text>:null}{item?.provider?<Text type="secondary">{item.provider}</Text>:null}</Space></List.Item>}}/>
        </>}
      {role==='ADMIN'&&<Card size="small" title="Официальные каналы СПК" extra={<Button type="primary" loading={channelsBusy} onClick={()=>void saveChannels()}>Сохранить ссылки</Button>}>
        <Text type="secondary">Заполни только проверенные публичные HTTPS-ссылки. Пустые поля останутся непубликованными; токены ботов сюда не вводятся.</Text>
        {channels.map((item,index)=><Card key={item.id} size="small" title={item.label} style={{marginTop:8}}>
          <Space direction="vertical" style={{width:'100%'}}>
            <Input aria-label={item.label+' — ссылка на канал'} value={item.url??''} placeholder="https://… — публичный канал / группа" onChange={event=>setChannels(rows=>rows.map((row,i)=>i===index?{...row,url:event.target.value||null}:row))}/>
            <Input aria-label={item.label+' — ссылка на бота'} value={item.botUrl??''} placeholder="https://… — ссылка на бота (необязательно)" onChange={event=>setChannels(rows=>rows.map((row,i)=>i===index?{...row,botUrl:event.target.value||null}:row))}/>
            <Input aria-label={item.label+' — примечание'} value={item.note} onChange={event=>setChannels(rows=>rows.map((row,i)=>i===index?{...row,note:event.target.value}:row))}/>
          </Space>
        </Card>)}
      </Card>}
      <Typography.Title level={5}>Загрузка смет за 2025–2026 и 2026–2027 гг.</Typography.Title>
      <Button onClick={()=>void syncOneC()} loading={busy} disabled={local}>Синхронизировать 1С по OData</Button>
      {oneCMessage&&<Alert type="info" showIcon message={oneCMessage}/>}
      <Space wrap>
        <Select value={section} onChange={setSection} options={[{value:'membershipBudget',label:'Смета по членским взносам'},{value:'targetBudget',label:'Смета по целевым взносам'}]} style={{minWidth:260}}/>
        <Select value={periodId} onChange={setPeriodId} options={Object.values(BUDGET_PERIODS).map(p=>({value:p.periodId,label:p.label}))} style={{minWidth:230}}/>
        <Upload accept=".csv,.json,.xlsx" maxCount={1} showUploadList={false} beforeUpload={prepare}><Button icon={<UploadOutlined/>} loading={busy}>Загрузить файл сметы (CSV / JSON / XLSX)</Button></Upload>
      </Space>
      {preview&&file&&<Card size="small" title={'Предпросмотр: '+file.name}>
        <Text type="secondary">SHA-256: {preview.sha256} · {(file.size/1024).toFixed(1)} КБ · распознано строк: {((preview.sections[section] as {lines?:unknown[]}|undefined)?.lines??[]).length}</Text>
        <List size="small" dataSource={((preview.sections[section] as {lines?:Array<Record<string,unknown>>}|undefined)?.lines??[]).slice(0,30)} renderItem={row=><List.Item><Space direction="vertical" size={0}><Text strong>{String(row.label??'')}</Text><Text type="secondary">Месяц: {String(row.monthRub??'—')} · год: {String(row.yearRub??'—')} · период: {String(row.periodRub??'—')} · {String(row.note??row.status??'')}</Text></Space></List.Item>}/>
        <Button type="primary" loading={busy} onClick={()=>void confirmImport()}>Подтвердить и сохранить выбранный период</Button>
      </Card>}
      <Typography.Title level={5}>Контур.Экстерн</Typography.Title>
      <Upload accept=".pdf" maxCount={1} showUploadList={false} beforeUpload={uploadKonturReceipt}><Button loading={busy}>Загрузить PDF-квитанцию / протокол</Button></Upload>
      <Space wrap><Button onClick={()=>void loadKonturReports()} loading={busy} disabled={local}>Получить статусы отчётности</Button><Button onClick={()=>void syncKontur()} loading={busy} disabled={local}>Синхронизировать статусы отчётности</Button></Space>
      {reports.length>0&&<List size="small" header="Статусы отчётности" dataSource={reports} renderItem={item=><List.Item>{JSON.stringify(item)}</List.Item>}/>}
      {konturMessage&&<Alert type="info" showIcon message={konturMessage}/>}
      <Typography.Title level={5}>Реестр прочих документов</Typography.Title>
      <Upload accept=".csv,.json,.xlsx,.pdf" maxCount={1} showUploadList={false} beforeUpload={registerOtherDocument}><Button loading={busy}>Зарегистрировать протокол / отчёт / выгрузку</Button></Upload>
      {documentMessage&&<Alert type="info" showIcon message={documentMessage}/>}
      <List size="small" header="Загруженные документы" dataSource={docRegistry} locale={{emptyText:'Документов пока нет'}} renderItem={doc=><List.Item actions={[<Button key="download" size="small" onClick={()=>void downloadRegistryDocument(doc)}>Скачать</Button>]}><List.Item.Meta title={String(doc.title??doc.fileName??'Документ')} description={String(doc.category??'')+' · '+String(doc.periodId??'')+' · '+String(doc.sizeBytes??'—')+' байт · SHA-256 '+String(doc.sha256??'—')+' · '+String(doc.createdAt??doc.uploadedAt??'')}/></List.Item>}/>

    </Card>
    <Card title="Журнал импорта"><List size="small" dataSource={log} locale={{emptyText:'Импортов пока нет'}} renderItem={entry=><List.Item><List.Item.Meta title={entry.fileName} description={entry.section+' · '+entry.periodId+' · '+(entry.storage==='browser'?'локально':'сервер')+' · '+new Date(entry.uploadedAt).toLocaleString('ru-RU')+' · SHA-256 '+entry.sha256}/></List.Item>}/></Card>
  </Space>;
}
