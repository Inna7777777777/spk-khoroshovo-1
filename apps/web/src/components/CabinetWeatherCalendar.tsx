import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Input, Select, Space, Tag, Typography } from 'antd';
import { hasPermission, type RoleCode } from '@spk/permissions';
import { dataAdapter } from '../lib/dataAdapter';
import { buildPublicCalendarItems } from '../lib/publicCalendarEvents';
import { buildGardenCalendarNotes } from '../lib/gardenCalendarNotes';
import { mondayFirstIndex, parseCalendarDate } from '../utils/calendarDate';
const { Text, Title } = Typography;
type EventKind='work'|'meeting'|'event'|'garden';
type EventItem={id:string;date:string;title:string;description?:string;kind:EventKind};
const months=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
function key(d:Date){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function asRecord(value:unknown):Record<string,any>|null{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,any>:null;}
function collectPublicEvents(content:unknown):EventItem[]{
 const result:EventItem[]=[];
 const seen=new Set<string>();
 const visit=(value:unknown,section='event',depth=0):void=>{
  if(depth>6||!value)return;
  if(Array.isArray(value)){value.forEach(item=>visit(item,section,depth+1));return;}
  const row=asRecord(value);if(!row)return;
  const rawDate=row.date??row.startsAt??row.startAt??row.dateFrom??row.startDate??row.scheduledAt??row.plannedAt;
  if(rawDate){
   const date=String(rawDate);
   const label=String(row.title??row.name??row.label??row.subject??'Событие кооператива');
   const marker=(section+' '+String(row.type??row.kind??row.category??'')).toLowerCase();
   const kind:EventKind=/meeting|собран|голосован/.test(marker)?'meeting':/work|работ|отключ|обслуж|ремонт|электр/.test(marker)?'work':'event';
   if(row.published!==false&&row.isPublished!==false){
    const id=String(row.id??section+'-'+date+'-'+label);
    if(!seen.has(id)){seen.add(id);result.push({id,date,title:label,description:String(row.description??row.detail??row.note??row.status??''),kind});}
   }
  }
  for(const [name,child] of Object.entries(row))if(child&&typeof child==='object')visit(child,name,depth+1);
 };
 visit(content);
 return result;
}
export default function CabinetWeatherCalendar({events=[],roles=[]}:{events?:Array<Omit<EventItem,'kind'>&{kind?:EventKind}>;roles?:readonly RoleCode[]}) {
 const now=new Date(); const [weather,setWeather]=useState<any>(null); const [weatherError,setWeatherError]=useState(''); const [remoteEvents,setRemoteEvents]=useState<EventItem[]>([]);
 const [view,setView]=useState(new Date(now.getFullYear(),now.getMonth(),1)); const [selected,setSelected]=useState(key(now)); const [active,setActive]=useState<EventItem|null>(null); const [createOpen,setCreateOpen]=useState(false); const [draftTitle,setDraftTitle]=useState(''); const [draftDate,setDraftDate]=useState(key(now)); const [draftDescription,setDraftDescription]=useState(''); const [saving,setSaving]=useState(false); const [saveError,setSaveError]=useState('');
 const years=Array.from({length:9},(_,i)=>now.getFullYear()-3+i);
 async function refreshWeather(){setWeatherError('');try{const result:any=await dataAdapter.request<any>('weather');if(result?.status!=='available'||!result.current){setWeather(null);setWeatherError('Данные погоды временно недоступны');return;}setWeather(result.current);}catch{setWeather(null);setWeatherError('Данные погоды временно недоступны');}}
 async function refreshEvents(){
  try{
   const [landing,meetings,calendarEvents]=await Promise.all([
    dataAdapter.request<any>('public/landing').catch(()=>null),
    dataAdapter.list<any>('meetings').catch(()=>[]),
    dataAdapter.listCalendarEvents().catch(()=>[]),
   ]);
   const publicEvents=collectPublicEvents(landing?.content??landing);
   const homepageEvents=buildPublicCalendarItems(Array.isArray(landing?.meetings)?landing.meetings:[]).map(item=>({id:item.id,date:item.date,title:item.title,description:item.description,kind:item.category==='Собрание'?'meeting' as const:item.category==='Платежи'?'event' as const:'work' as const}));
   const privateMeetings=(Array.isArray(meetings)?meetings:[]).map((e:any,i:number)=>({id:String(e.id??'meeting-'+i),date:String(e.date??e.startsAt??''),title:String(e.title??'Событие'),description:Array.isArray(e.points)?e.points.join('; '):String(e.description??''),kind:'meeting' as const}));
   const savedCalendarEvents=(Array.isArray(calendarEvents)?calendarEvents:[]).map((e:any,i:number)=>({id:String(e.id??'calendar-'+i),date:String(e.startsAt??e.date??'').slice(0,10),title:String(e.title??'Событие'),description:String(e.description??''),kind:(e.kind==='garden'?'garden':e.kind==='work'?'work':e.kind==='meeting'?'meeting':'event') as EventKind}));
   const merged=new Map<string,EventItem>();
   [...publicEvents,...homepageEvents,...privateMeetings,...savedCalendarEvents].filter(e=>e.date).forEach(e=>merged.set(e.id,e));
   setRemoteEvents([...merged.values()]);
  }catch{/* Keep last known events and supplied events when the network is unavailable. */}
 }
 useEffect(()=>{void refreshWeather();void refreshEvents();const timer=window.setInterval(()=>{void refreshWeather();void refreshEvents();},20*60*1000);const unsubscribeMeetings=dataAdapter.subscribe('meetings',()=>void refreshEvents(),60000);const unsubscribeCalendar=dataAdapter.subscribe('calendar-events',()=>void refreshEvents(),60000);return()=>{window.clearInterval(timer);unsubscribeMeetings();unsubscribeCalendar();};},[]);
 async function saveCalendarNote(){if(!hasPermission(roles,'calendar:write'))return;const title=draftTitle.trim();if(!title||!draftDate)return;setSaving(true);setSaveError('');try{const startsAt=new Date(`${draftDate}T10:00:00+03:00`);const endsAt=new Date(startsAt.getTime()+60*60*1000);await dataAdapter.createCalendarEvent({title,kind:'garden',startsAt:startsAt.toISOString(),endsAt:endsAt.toISOString(),description:draftDescription.trim()||null});setDraftTitle('');setDraftDescription('');setCreateOpen(false);setSelected(draftDate);await refreshEvents();}catch(error){setSaveError(error instanceof Error?error.message:'Не удалось сохранить заметку');}finally{setSaving(false);}}
 const normalizedEvents=useMemo(()=>events.map((e,i)=>({...e,id:e.id||'supplied-'+i,kind:e.kind??'event'} as EventItem)),[events]);
 const byDate=useMemo(()=>{const map=new Map<string,EventItem[]>();const garden=buildGardenCalendarNotes(view.getFullYear()).map(note=>({id:note.id,date:note.date,title:note.title,description:note.description,kind:'garden' as const}));[...normalizedEvents,...remoteEvents,...garden].forEach(e=>{const d=parseCalendarDate(e.date);if(d){const k=key(d);map.set(k,[...(map.get(k)??[]),e]);}});return map;},[normalizedEvents,remoteEvents,view]);
 const y=view.getFullYear(),m=view.getMonth(),offset=mondayFirstIndex(new Date(y,m,1).getDay()),days=new Date(y,m+1,0).getDate(),cells=Array.from({length:Math.ceil((offset+days)/7)*7},(_,i)=>i-offset+1),picked=byDate.get(selected)??[];
 const temp=weather?.temperature_2m??weather?.temperatureC??weather?.temperature??weather?.temp_c, feels=weather?.apparent_temperature??weather?.feelsLike, wind=weather?.wind_speed_10m??weather?.windSpeed??weather?.windSpeedKmh, windUnit=weather?.windSpeedKmh!==undefined?'км/ч':'м/с';
 return <div className="cabinet-widgets"><div className="cabinet-widget cabinet-weather-widget"><Card title="Погода · Хорошово" extra={<Button size="small" onClick={()=>void refreshWeather()}>Обновить</Button>}>{weather?<><Title level={2}>{temp!==undefined?Math.round(Number(temp))+' °C':'—'}</Title><Space wrap><Tag color="gold">Влажность: {weather.relative_humidity_2m??weather.humidity??'—'}%</Tag><Tag color="gold">Ветер: {wind??'—'} {windUnit}</Tag></Space><Text type="secondary">Ощущается как {feels!==undefined?Math.round(Number(feels))+' °C':'—'} · 55.1417, 38.8144</Text></>:<Text type="secondary">Загружаем текущую погоду…</Text>}{weatherError&&<Alert type="warning" showIcon message={weatherError}/>}</Card></div>
 <div className="cabinet-widget cabinet-calendar-widget"><Card title="Календарь событий" extra={<Space size={6}><Tag color="gold">Работы</Tag><Tag color="gold">Собрания и события</Tag><Tag color="gold">Садовые заметки</Tag></Space>}><Space wrap style={{marginBottom:12}}><Button onClick={()=>setView(new Date(y,m-1,1))}>‹</Button><Select value={m} onChange={v=>setView(new Date(y,v,1))} options={months.map((label,value)=>({label,value}))}/><Select value={y} onChange={v=>setView(new Date(v,m,1))} options={years.map(value=>({label:String(value),value}))}/><Button onClick={()=>{setView(new Date(now.getFullYear(),now.getMonth(),1));setSelected(key(now));setActive(null);}}>Сегодня</Button></Space>
 <div className="cabinet-calendar-grid">{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=><b key={d}>{d}</b>)}{cells.map((day,i)=>{const valid=day>0&&day<=days,k=valid?key(new Date(y,m,day)):'';const dayEvents=valid?(byDate.get(k)??[]):[];const hasWork=dayEvents.some(e=>e.kind==='work'),hasMeeting=dayEvents.some(e=>e.kind==='meeting'||e.kind==='event'),hasGarden=dayEvents.some(e=>e.kind==='garden');return <button key={i} disabled={!valid} className={[k===selected?'selected':'',hasWork?'has-work':'',hasMeeting?'has-meeting':'',hasGarden?'has-garden-notes':''].filter(Boolean).join(' ')} onClick={()=>{setSelected(k);setActive(null);}} title={dayEvents.map(e=>e.title).join(' · ')}>{valid?day:''}{dayEvents.length>0?<span className="cabinet-calendar-day-count">{dayEvents.length}</span>:null}</button>;})}</div>
 <div className="cabinet-calendar-events"><Space wrap><Text strong>{new Date(selected+'T12:00:00').toLocaleDateString('ru-RU',{dateStyle:'long'})}</Text>{hasPermission(roles,'calendar:write')&&<Button size="small" onClick={()=>{setDraftDate(selected);setCreateOpen(v=>!v);setSaveError('');}}>{createOpen?'Закрыть':'Добавить заметку'}</Button>}</Space>{createOpen&&hasPermission(roles,'calendar:write')&&<Space direction="vertical" style={{width:'100%'}}><Input value={draftTitle} onChange={e=>setDraftTitle(e.target.value)} placeholder="Название заметки" maxLength={180}/><Input type="date" value={draftDate} onChange={e=>setDraftDate(e.target.value)}/><Input.TextArea value={draftDescription} onChange={e=>setDraftDescription(e.target.value)} placeholder="Описание или план работ" rows={2} maxLength={2000}/><Button type="primary" loading={saving} disabled={!draftTitle.trim()||!draftDate} onClick={()=>void saveCalendarNote()}>Сохранить заметку</Button>{saveError&&<Alert type="error" showIcon message={saveError}/>}</Space>}{picked.length?picked.map(e=><Button key={e.id} type="link" className="cabinet-calendar-event-link" onClick={()=>setActive(e)}><Tag color={e.kind==='work'?'gold':e.kind==='meeting'?'gold':e.kind==='garden'?'gold':'gold'}>{e.kind==='work'?'Работы':e.kind==='meeting'?'Собрание':e.kind==='garden'?'Садовая заметка':'Событие'}</Tag>{e.title}</Button>):<Text type="secondary">Событий и садовых заметок на эту дату нет.</Text>}{active&&<Alert type="info" message={active.title} description={active.description||active.date}/>}</div></Card></div></div>;
}
