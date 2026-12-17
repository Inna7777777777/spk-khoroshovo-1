import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Row, Select, Space, Statistic, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import BulkImportPanel from './BulkImportPanel';
import IntegrationsPanel from './IntegrationsPanel';
import CabinetWeatherCalendar from './CabinetWeatherCalendar';
import { BUDGET_PERIODS, calculateBudgetPeriod, dataAdapter, type BudgetPeriod, type BudgetPeriodId } from '../lib/dataAdapter';

const { Title, Text } = Typography;
type Line = { id:string; label:string; planRub:number|null; spentRub:number|null; note?:string };
type GirRow = { year:number; receivedRub:number; spentRub:number; cashEndRub:number };
type DocumentRow = { id:string; title:string; category?:string; uploadedAt?:string; fileName?:string };
const periods=Object.values(BUDGET_PERIODS);
function download(name:string,content:string,type:string){const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);}
export default function AccountingCabinet({role='ACCOUNTANT'}:{role?:string}){
 const [periodId,setPeriodId]=useState<BudgetPeriodId>('2025-2026');
 const [section,setSection]=useState<'membershipBudget'|'targetBudget'>('membershipBudget');
 const [period,setPeriod]=useState<BudgetPeriod>(()=>calculateBudgetPeriod('2025-2026',[]));
 const [gir,setGir]=useState<GirRow[]>([]);
 const [documents,setDocuments]=useState<DocumentRow[]>([]);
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
 const columns:ColumnsType<Line>=[{title:'Статья',dataIndex:'label',key:'label'},{title:'План, ₽',dataIndex:'planRub',key:'planRub',render:v=>v===null?'—':Number(v).toLocaleString('ru-RU')},{title:'Факт, ₽',dataIndex:'spentRub',key:'spentRub',render:v=>v===null?'—':Number(v).toLocaleString('ru-RU')},{title:'Отклонение, ₽',key:'delta',render:(_,row)=>row.spentRub===null?'—':(row.spentRub-(row.planRub??0)).toLocaleString('ru-RU')}];
 const exportJson=()=>download('spk-accounting-'+section+'-'+periodId+'.json',JSON.stringify({period,section,gir,documents},null,2),'application/json');
 const exportCsv=()=>{const rows=[['id','label','planRub','spentRub'],...period.lines.map(line=>[line.id,line.label,line.planRub??'',line.spentRub??''])];download('spk-budget-'+section+'-'+periodId+'.csv',rows.map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';')).join('\r\n'),'text/csv;charset=utf-8');};
 return <Space className="portal-content accounting-cabinet" direction="vertical" size="large" style={{width:'100%'}}>
  <div><Title level={2}>Кабинет бухгалтера</Title><Text type="secondary">Сметы, фактическое исполнение, сверка ГИР БО и документы.</Text></div><CabinetWeatherCalendar/>
  {error&&<Alert type="warning" showIcon message="Часть данных недоступна" description={error}/>}
  <Card title="Смета по периодам" loading={loading}>
   <Space wrap style={{marginBottom:16}}><Select value={section} onChange={setSection} options={[{value:'membershipBudget',label:'Членские взносы'},{value:'targetBudget',label:'Целевые взносы'}]} style={{minWidth:220}}/><Select value={periodId} onChange={setPeriodId} options={periods.map(p=>({value:p.periodId,label:p.label}))} style={{minWidth:220}}/><Button onClick={exportCsv}>Экспорт CSV</Button><Button onClick={exportJson}>Экспорт JSON</Button></Space>
   <Row gutter={[12,12]}><Col xs={12} md={6}><Statistic title="План периода" value={period.periodTotalRub} suffix="₽"/></Col><Col xs={12} md={6}><Statistic title="План за год" value={period.yearTotalRub} suffix="₽"/></Col><Col xs={12} md={6}><Statistic title="В месяц" value={period.monthTotalRub} suffix="₽"/></Col><Col xs={12} md={6}><Statistic title="Участков в расчёте" value={period.ownerPlots}/></Col></Row>
   <Table rowKey="id" size="small" pagination={{pageSize:10}} columns={columns} dataSource={period.lines as Line[]}/>
  </Card>
  <Card title="Загрузка и авторазбор выгрузок CSV / JSON / XLSX"><BulkImportPanel role={role}/><Text type="secondary">Перед сохранением проверь распознанные строки, период и фактические суммы.</Text></Card>
  <Card title="Сводка ГИР БО и сверка"><ParagraphFallback text={note}/><Table rowKey="year" size="small" pagination={false} dataSource={gir} columns={[{title:'Год',dataIndex:'year'},{title:'Поступления, ₽',dataIndex:'receivedRub'},{title:'Расходы, ₽',dataIndex:'spentRub'},{title:'Остаток, ₽',dataIndex:'cashEndRub'}]}/><Tag color="gold">Сверка требует подтверждения первичными документами</Tag></Card>
  <Card title="Реестр документов"><Table rowKey="id" size="small" dataSource={documents} pagination={{pageSize:8}} columns={[{title:'Документ',dataIndex:'title'},{title:'Категория',dataIndex:'category',render:v=>v??'—'},{title:'Дата загрузки',dataIndex:'uploadedAt',render:v=>v?new Date(v).toLocaleDateString('ru-RU'):'—'}]}/></Card>
  <Card title="Интеграции: 1С и Контур.Экстерн"><IntegrationsPanel role={role}/></Card>
 </Space>;
}
function ParagraphFallback({text}:{text:string}){return <p>{text}</p>}
