import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Room, RoomEvent } from 'livekit-client';
import { Alert, App as AntApp, Avatar, Button, Card, Col, Empty, Form, Input, Layout, List, Menu, Modal, Row, Select, Space, Spin, Statistic, Table, Tag, Typography } from 'antd';
import type { MenuProps } from 'antd';
import { AppstoreOutlined, ArrowRightOutlined, CalendarOutlined, CommentOutlined, DashboardOutlined, FileTextOutlined, LogoutOutlined, MessageOutlined, SafetyCertificateOutlined, TeamOutlined, UserOutlined, WalletOutlined, WifiOutlined } from '@ant-design/icons';
import { api } from './lib/api';
import PublicLanding from './components/PublicLanding';
import LocalCabinet from './components/LocalCabinet';
import AccountingCabinet from './components/AccountingCabinet';
import AdminConsole from './components/AdminConsole';
import ClaimsPanel from './components/ClaimsPanel';
import LandingEditor from './components/LandingEditor';
import RecordTools from './components/RecordTools';
import { dataAdapter } from './lib/dataAdapter';
import BulkImportPanel from './components/BulkImportPanel';
import CabinetWeatherCalendar from './components/CabinetWeatherCalendar';
import GateCameras from './components/GateCameras';
import MoscowClock from './components/MoscowClock';
import IntegrationsPanel from './components/IntegrationsPanel';
import { SPK_REQUISITES, UNVERIFIED_EMPTY_PLOTS_COUNT } from '@spk/config';
import { hasPermission } from '@spk/permissions';
import type { Permission } from '@spk/permissions';
import type { PlotLegalStatus, SessionContextResponse } from '@spk/contracts';

const { Header, Sider, Content } = Layout;
const USE_API = dataAdapter.mode === 'api';
const { Title, Text, Paragraph } = Typography;
type Session = SessionContextResponse & { user?: { fullName?: string } };
type NavKey = 'admin'|'overview'|'member'|'chair'|'board'|'accounting'|'audit'|'calendar'|'billing'|'plots'|'chat'|'documents'|'meetings'|'appeals'|'landing'|'weather'|'calls'|'forum'|'integrations'|'contacts'|'claims';
type Plot = { id: string; plotNumber: string; areaSotka?: string|number; status: PlotLegalStatus; cadastralNumber?: string|null };
type EventItem = { id: string; title: string; kind?: string; type?: string; startsAt: string; endsAt?: string; description?: string|null; location?: string|null; accessPoint?: string|null; status?: string|null; documents?: Array<{id?:string;title:string;url?:string;path?:string}>; links?: Array<{label:string;url:string}> };
type MessageItem = { id: string; body: string; createdAt: string; author?: { fullName?: string } };
type NavItem = { key: NavKey; label: string; icon: ReactNode; permission?: Permission; anyPermission?: Permission[] };
const nav: NavItem[] = [
 {key:'admin',label:'Администратор',icon:<SafetyCertificateOutlined/>,permission:'cabinet:admin'},
 {key:'overview',label:'Обзор',icon:<DashboardOutlined/>},
 {key:'member',label:'Кабинет садовода',icon:<UserOutlined/>,permission:'cabinet:member'},
 {key:'chair',label:'Кабинет председателя',icon:<SafetyCertificateOutlined/>,permission:'cabinet:chairman'},
 {key:'board',label:'Правление',icon:<TeamOutlined/>,permission:'cabinet:board'},
 {key:'accounting',label:'Бухгалтерия',icon:<WalletOutlined/>,permission:'cabinet:accountant'},
 {key:'claims',label:'Уведомления и претензии',icon:<FileTextOutlined/>,permission:'claims:manage'},
 {key:'audit',label:'Ревизионная комиссия и аудит',icon:<FileTextOutlined/>,anyPermission:['cabinet:auditor','audit:read']},
 {key:'calendar',label:'Календарь',icon:<CalendarOutlined/>,permission:'calendar:read'},
 {key:'contacts',label:'Контакты',icon:<MessageOutlined/>},
 {key:'weather',label:'Погода',icon:<WifiOutlined/>},
 {key:'calls',label:'Аудио- и видеозвонки',icon:<MessageOutlined/>},
 {key:'forum',label:'Форум',icon:<CommentOutlined/>},
 {key:'billing',label:'Начисления и оплаты',icon:<WalletOutlined/>,anyPermission:['billing:read_all','billing:read_own']},
 {key:'plots',label:'Участки',icon:<AppstoreOutlined/>,anyPermission:['plots:read_all','plots:read_own']},
 {key:'meetings',label:'Собрания и голосования',icon:<SafetyCertificateOutlined/>,permission:'meetings:read'},
 {key:'chat',label:'Чат',icon:<MessageOutlined/>,permission:'chat:use'},
 {key:'appeals',label:'Обращения',icon:<CommentOutlined/>,anyPermission:['tickets:create_own','tickets:manage']},
 {key:'documents',label:'Документы',icon:<CommentOutlined/>,permission:'docs:read'},
 {key:'integrations',label:'Интеграции: 1С и Контур.Экстерн',icon:<FileTextOutlined/>,permission:'integrations:manage'},
 {key:'landing',label:'Публичная главная',icon:<FileTextOutlined/>,anyPermission:['landing:edit_infrastructure','landing:edit_access_points','landing:edit_announcements','landing:edit_messengers','landing:edit_projects','landing:edit_budget','landing:edit_finance','landing:edit_revision']}
];
function Login({onLogin}:{onLogin:(s:Session)=>void}) {
 const esia=useResource<{esiaEnabled:boolean}>('auth/esia/status');
 const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 async function submit(v:{phone:string;password:string}) { setBusy(true);setError('');try{onLogin(await api<Session>('auth/login',{method:'POST',body:JSON.stringify({login:v.phone,password:v.password})}));}catch(e){const code=e instanceof Error?e.message:'';setError(code==='INVALID_CREDENTIALS'?'Неверный телефон или пароль.':code==='NETWORK_UNAVAILABLE'?'Сервер временно недоступен. Проверь подключение и попробуй ещё раз.':code==='SESSION_EXPIRED'?'Сессия истекла. Войди повторно.':code==='ACCESS_DENIED'?'У этой учётной записи нет доступа.':code||'Не удалось войти.');}finally{setBusy(false);} }
 return <div className="portal-login-wrap"><Card className="portal-login-card" bordered={false}>
  <Space direction="vertical" size={4} style={{width:'100%',marginBottom:22}}><Avatar size={54} style={{background:'#0B6E75'}}>Х1</Avatar><Title level={3} style={{margin:'12px 0 0'}}>СПК «ХОРОШОВО-1»</Title><Text type="secondary">Официальный портал кооператива</Text></Space>
  {error&&<Alert type="error" message={error} showIcon style={{marginBottom:16}}/>}
  <Form layout="vertical" onFinish={submit}><Form.Item name="phone" label="Телефон" rules={[{required:true,message:'Укажи телефон'},{pattern:/^\\+?[0-9\\s()\\-]{10,18}$/,message:'Проверь формат телефона'}]}><Input autoComplete="username" inputMode="tel" placeholder="+7…"/></Form.Item><Form.Item name="password" label="Пароль" rules={[{required:true,message:'Укажи пароль'}]}><Input.Password autoComplete="current-password"/></Form.Item><Button type="primary" htmlType="submit" block loading={busy}>Войти</Button></Form>
  <Button block style={{marginTop:10}} disabled={!esia.data?.esiaEnabled} onClick={()=>window.location.assign('/api/auth/esia/start')}>Войти через Госуслуги</Button>
  {!esia.data?.esiaEnabled&&<Text type="secondary" style={{display:'block',fontSize:12,marginTop:8}}>Вход через ЕСИА станет доступен после регистрации организации и подключения интеграции.</Text>}
  <Paragraph type="secondary" style={{fontSize:12,margin:'16px 0 0'}}>Авторизация и проверка полномочий выполняются сервером. Сессионные данные передаются через защищённую cookie.</Paragraph>
 </Card></div>;
}
function useResource<T>(path:string) {
 const [data,setData]=useState<T|null>(null);const [loading,setLoading]=useState(true);const [error,setError]=useState('');
 useEffect(()=>{let live=true;setLoading(true);setError('');api<T>(path).then(v=>{if(live)setData(v);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Ошибка загрузки');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[path]);
 return {data,loading,error};
}
function Resource<T extends {id:string}>({path,title,render}:{path:string;title:string;render:(items:T[])=>ReactNode}) {
 const r=useResource<T[]>(path);if(r.loading)return <Spin/>;if(r.error)return <Alert type="info" showIcon message="Данные пока недоступны" description={r.error}/>;return <Card title={title}>{r.data?.length?render(r.data):<Empty description="Записей пока нет"/>}</Card>;
}

type WeatherData = { current:{temperatureC:number;windSpeedKmh:number;precipitationMm:number}; daily:Array<{date:string;minC:number;maxC:number;precipitationMm:number;snowfallCm:number;maxWindKmh:number}>; flags:{frost:boolean;strongWind:boolean;snowOrRain:boolean;snowfall:boolean;rain:boolean}; sourceAvailable?:boolean; fallbackUrl?:string };
function WeatherWidget(){
 const r=useResource<WeatherData>('weather');
 if(r.loading)return <Card title="Погода · ХОРОШОВО-1"><Spin size="small"/></Card>;
 if(r.error)return <Card title="Погода · ХОРОШОВО-1"><Alert type="info" showIcon message="Прогноз недоступен" description={r.error}/></Card>;
 const w=r.data!;
 if(w.sourceAvailable===false&&w.daily.length===0)return <Card title="Погода · ХОРОШОВО-1"><Alert type="warning" showIcon message="Внешний сервис прогноза временно недоступен" description={<a href={w.fallbackUrl??'https://yandex.ru/pogoda/?lat=55.1417&lon=38.8144'} target="_blank" rel="noopener noreferrer">Открыть прогноз по координатам СПК</a>}/></Card>;
 return <Card title="Погода · ХОРОШОВО-1" size="small">
  {w.sourceAvailable===false&&<Alert type="info" showIcon message="Показываем последний доступный прогноз; данные могут быть устаревшими." style={{marginBottom:12}}/>}
  <Row gutter={12}><Col><Statistic title="Сейчас" value={w.current.temperatureC} suffix="°C"/></Col><Col><Statistic title="Ветер" value={w.current.windSpeedKmh} suffix="км/ч"/></Col><Col><Statistic title="Осадки" value={w.current.precipitationMm} suffix="мм"/></Col></Row>
  <Space wrap style={{marginTop:10}}>{w.flags.frost&&<Tag color="cyan">Заморозки</Tag>}{w.flags.strongWind&&<Tag color="orange">Сильный ветер</Tag>}{w.flags.snowfall&&<Tag color="cyan">Снег</Tag>}{w.flags.rain&&<Tag color="cyan">Дождь</Tag>}{!w.flags.frost&&!w.flags.strongWind&&!w.flags.snowOrRain&&<Tag color="cyan">Опасных флагов нет</Tag>}</Space>
  <List size="small" dataSource={w.daily} renderItem={d=><List.Item><Space style={{width:'100%',justifyContent:'space-between'}}><Text>{new Date(d.date+'T12:00:00').toLocaleDateString('ru-RU',{weekday:'short',day:'numeric',month:'short'})}</Text><Text>{d.minC}…{d.maxC}°C</Text><Text type="secondary">Ветер {d.maxWindKmh} · осадки {d.precipitationMm} мм</Text></Space></List.Item>}/>
 </Card>;
}
function CallsPanel(){
 const [kind,setKind]=useState<'CHAT'|'MEETING'>('CHAT');
 const [meetingId,setMeetingId]=useState('');
 const scheduled=useResource<MeetingView[]>('meetings');
 const [inviteUrl,setInviteUrl]=useState('');
 const [connected,setConnected]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [room,setRoom]=useState<Room|null>(null);
 const mediaRef=useRef<HTMLDivElement>(null);
 async function connect(){
  setBusy(true);setError('');
  try{
   const access=await api<{status?:string;message?:string;serverUrl?:string;token?:string}>('calls/access',{method:'POST',body:JSON.stringify({kind,channelSlug:'general',...(kind==='MEETING'?{meetingId:meetingId.trim()}:{})})});
   if(access.status==='not_configured'||!access.serverUrl||!access.token){setError(access.message??'LiveKit не настроен на сервере.');return;}
   const next=new Room();
   next.on(RoomEvent.TrackSubscribed,(track)=>{mediaRef.current?.appendChild(track.attach());});
   next.on(RoomEvent.TrackUnsubscribed,(track)=>track.detach().forEach(element=>element.remove()));
   next.on(RoomEvent.Disconnected,()=>setConnected(false));
   await next.connect(access.serverUrl,access.token);
   await next.localParticipant.setMicrophoneEnabled(true);
   await next.localParticipant.setCameraEnabled(true);
   setRoom(next);setConnected(true);
  }catch(e){setError(e instanceof Error?e.message:'Не удалось подключиться');}
  finally{setBusy(false);}
 }
 function disconnect(){room?.disconnect();setRoom(null);setConnected(false);if(mediaRef.current)mediaRef.current.replaceChildren();}
 useEffect(()=>()=>{room?.disconnect();},[room]);
 return <Card title="Аудио- и видеозвонки" size="small"><Space direction="vertical" style={{width:'100%'}}>
  <Space><Button size="small" type={kind==='CHAT'?'primary':'default'} onClick={()=>setKind('CHAT')}>Общение</Button><Button size="small" type={kind==='MEETING'?'primary':'default'} onClick={()=>setKind('MEETING')}>Собрание</Button></Space>
  {kind==='MEETING'&&<Select showSearch value={meetingId||undefined} onChange={setMeetingId} placeholder="Выбери запланированное собрание" style={{minWidth:280}} options={(scheduled.data??[]).map(m=>({value:m.id,label:m.title+' · '+new Date(m.startsAt).toLocaleString('ru-RU')}))}/>} {kind==='MEETING'&&scheduled.error&&<Text type="secondary">Расписание собраний временно недоступно.</Text>}
  <Space><Button type="primary" loading={busy} disabled={connected||(kind==='MEETING'&&!meetingId.trim())} onClick={connect}>Подключиться</Button><Button disabled={!connected} onClick={disconnect}>Отключиться</Button><Tag color={connected?'cyan':'default'}>{connected?'На связи':'Не подключено'}</Tag></Space>
  <div ref={mediaRef} className="call-media"/>
  {error&&<Alert type="error" showIcon message={error}/>}
  <Space wrap><Button onClick={()=>{const url=new URL(import.meta.env.BASE_URL,window.location.origin);url.searchParams.set('section','calls');setInviteUrl(url.toString());void navigator.clipboard?.writeText(url.toString());}}>Скопировать ссылку-приглашение</Button>{inviteUrl&&<Text type="secondary">{inviteUrl}</Text>}</Space>
  <Text type="secondary">Доступ к общению проверяется по каналу general, к собранию — по calls:join. Подключение не предоставляет права голоса. Если LiveKit не настроен, расписание и приглашение остаются доступны.</Text>
 </Space></Card>;
}

function Overview() {
 const r=useResource<{members?:number;plots?:number;upcomingEvents?:number;unpaidCharges?:string|number}>('portal/summary');
 return <><Title level={2} className="portal-page-title">Добро пожаловать в СПК «ХОРОШОВО-1»</Title><Paragraph className="portal-muted">Официальный портал кооператива · новости, документы, календарь и сервисы садоводов</Paragraph>
 <Row gutter={[16,16]} style={{marginBottom:16}}><Col xs={24} xl={12}><WeatherWidget/></Col><Col xs={24} xl={12}><CallsPanel/></Col></Row>
 {r.error&&<Alert type="info" message="Сводка появится после подключения серверного API" description={r.error} showIcon style={{marginBottom:16}}/>}
 <Row gutter={[16,16]}>{[['Члены кооператива',r.data?.members],['Зарегистрированные участки',r.data?.plots],['Ближайшие события',r.data?.upcomingEvents],['Неоплаченные начисления, ₽',r.data?.unpaidCharges]].map(([label,value])=><Col xs={24} sm={12} xl={6} key={String(label)}><Card className="portal-stat-card"><Statistic title={String(label)} value={value??'—'}/></Card></Col>)}</Row>
 <Card style={{marginTop:16}} title="Реквизиты кооператива"><Paragraph>{SPK_REQUISITES.fullName}</Paragraph><Paragraph>ИНН {SPK_REQUISITES.inn} · КПП {SPK_REQUISITES.kpp} · ОГРН {SPK_REQUISITES.ogrn}</Paragraph><Paragraph>Кадастровый номер массива: {SPK_REQUISITES.parentMassifCadastral} · Телефон: {SPK_REQUISITES.phone}</Paragraph><Text type="secondary">Для {UNVERIFIED_EMPTY_PLOTS_COUNT} участков статус прав не подтверждён. Они отображаются как UNKNOWN / «Требует проверки»; собственники автоматически не назначаются.</Text></Card>
 <Row gutter={[16,16]} style={{marginTop:16}}><Col xs={24} lg={12}><Card title="Новости кооператива"><Paragraph>Здесь публикуются официальные объявления, решения органов управления и важная информация для садоводов.</Paragraph></Card></Col><Col xs={24} lg={12}><Card title="Обратная связь"><Paragraph>Свяжись с правлением через личный кабинет или чат кооператива.</Paragraph><Text type="secondary">Телефон СПК: {SPK_REQUISITES.phone}</Text></Card></Col></Row></>;
}

type Appeal = { id:string; subject:string; recipient:'CHAIRMAN'|'BOARD'; status:string; createdAt:string; entries:Array<{id:string;authorId:string;body:string;createdAt:string}> };
function AppealsPage({session}:{session:Session}) {
 const [recipient,setRecipient]=useState<'CHAIRMAN'|'BOARD'>('CHAIRMAN');
 const [subject,setSubject]=useState(''); const [message,setMessage]=useState('');
 const [refresh,setRefresh]=useState(0); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 const own=useResource<Appeal[]>('appeals/mine?refresh='+refresh);
 const staff=useResource<Appeal[]>('appeals/inbox?refresh='+refresh);
 const canManage=hasPermission(session.assignedRoles,'tickets:manage');
 async function submit(){setBusy(true);setError('');try{await api('appeals',{method:'POST',body:JSON.stringify({recipient,subject,body:message})});setSubject('');setMessage('');setRefresh(v=>v+1);}catch(e){setError(e instanceof Error?e.message:'Не удалось отправить обращение');}finally{setBusy(false);}}
 async function answer(id:string){const value=window.prompt('Текст ответа');if(!value?.trim())return;try{await api('appeals/'+id+'/replies',{method:'POST',body:JSON.stringify({body:value})});setRefresh(v=>v+1);}catch(e){setError(e instanceof Error?e.message:'Не удалось отправить ответ');}}
 async function changeStatus(id:string,status:'OPEN'|'IN_PROGRESS'|'ANSWERED'|'CLOSED'){const comment=window.prompt('Комментарий к изменению статуса (необязательно)')??'';try{await api('appeals/'+id+'/status',{method:'PATCH',body:JSON.stringify({status})});if(comment.trim())await api('appeals/'+id+'/replies',{method:'POST',body:JSON.stringify({body:'Комментарий к статусу: '+comment.trim()})});setRefresh(v=>v+1);}catch(e){setError(e instanceof Error?e.message:'Не удалось изменить статус обращения');}}
 return <><Title level={2}>Обращения председателю и в правление</Title>
 {hasPermission(session.assignedRoles,'tickets:create_own')&&<Card title="Новое обращение" style={{marginBottom:16}}><Space direction="vertical" style={{width:'100%'}}>
 <Space><Button type={recipient==='CHAIRMAN'?'primary':'default'} onClick={()=>setRecipient('CHAIRMAN')}>Председателю</Button><Button type={recipient==='BOARD'?'primary':'default'} onClick={()=>setRecipient('BOARD')}>В правление</Button></Space>
 <Input value={subject} onChange={e=>setSubject(e.target.value)} maxLength={180} placeholder="Тема обращения"/>
 <Input.TextArea value={message} onChange={e=>setMessage(e.target.value)} rows={4} maxLength={20000} placeholder="Текст обращения"/>
 <Button type="primary" loading={busy} disabled={!subject.trim()||!message.trim()} onClick={submit}>Отправить обращение</Button></Space></Card>}
 {error&&<Alert type="error" message={error} style={{marginBottom:12}}/>}
 <Card title="Мои обращения"><RecordTools rows={own.data??[]} fileName="appeals" statusField="status">{filtered=><List loading={own.loading} dataSource={filtered} locale={{emptyText:'Обращений пока нет'}} renderItem={item=><List.Item><List.Item.Meta title={item.subject} description={<>{<Tag>{item.recipient==='CHAIRMAN'?'Председатель':'Правление'}</Tag>}<Tag>{item.status}</Tag>{item.entries.map(entry=><Paragraph key={entry.id}>{entry.body}</Paragraph>)}</>}/></List.Item>}/>}</RecordTools></Card>
 {canManage&&<Card title="Входящие обращения для обработки" style={{marginTop:16}}><RecordTools rows={staff.data??[]} fileName="appeals-inbox" statusField="status">{filtered=><List loading={staff.loading} dataSource={filtered} locale={{emptyText:'Нет доступных входящих обращений'}} renderItem={item=><List.Item actions={[<Button key="reply" onClick={()=>answer(item.id)}>Ответить</Button>,<Select key="status" size="small" value={item.status} style={{minWidth:150}} onChange={(value:string)=>void changeStatus(item.id,value as 'OPEN'|'IN_PROGRESS'|'ANSWERED'|'CLOSED')} options={[{value:'OPEN',label:'Открыто'},{value:'IN_PROGRESS',label:'В работе'},{value:'ANSWERED',label:'Дан ответ'},{value:'CLOSED',label:'Закрыто'}]}/>]}><List.Item.Meta title={item.subject} description={<><Tag>{item.recipient==='CHAIRMAN'?'Председатель':'Правление'}</Tag><Tag>{item.status}</Tag>{item.entries.map(entry=><Paragraph key={entry.id}>{entry.body}</Paragraph>)}</>}/></List.Item>}/>}</RecordTools></Card>}
 </>;
}

function Plots(){return <><Title level={2}>Реестр участков</Title><Resource<Plot> path="plots" title="Участки кооператива" render={items=><Table rowKey="id" dataSource={items} pagination={{pageSize:10}} columns={[{title:'№ участка',dataIndex:'plotNumber'},{title:'Площадь, соток',dataIndex:'areaSotka'},{title:'Статус права',dataIndex:'status',render:(v:PlotLegalStatus)=><Tag color={v==='UNKNOWN'?'gold':'green'}>{v==='UNKNOWN'?'Требует проверки':v}</Tag>},{title:'Кадастровый номер',dataIndex:'cadastralNumber',render:(v:string|null)=>v??'Не указан'}]}/>} /></>;}
function CalendarPage(){
 const [reload,setReload]=useState(0);const [updatedAt,setUpdatedAt]=useState<string|null>(null);
 const r=useResource<EventItem[]>('calendar/events?refresh='+reload);
 useEffect(()=>{const refresh=()=>{setReload(v=>v+1);setUpdatedAt(new Date().toISOString());};const unsubscribe=dataAdapter.subscribe('calendar/events',refresh,60_000);const onFocus=()=>{if(document.visibilityState==='visible')refresh();};window.addEventListener('focus',onFocus);document.addEventListener('visibilitychange',onFocus);return()=>{unsubscribe();window.removeEventListener('focus',onFocus);document.removeEventListener('visibilitychange',onFocus);};},[]);
 const [selected,setSelected]=useState<EventItem|null>(null);
 const seasonal:EventItem[]=[
  {id:'season-01-15',title:'Снегозадержание',kind:'Сезонные работы',startsAt:'2027-01-15T09:00:00+03:00',description:'Проверить снегозадерживающие щиты и распределить снег по участкам. Осмотреть крепления и устойчивость щитов; убедиться, что снег не перекрывает водоотводы, проезды и доступ к общему имуществу; зафиксировать повреждения и передать заявку правлению.'},
  {id:'season-02-15',title:'Зимняя обрезка',kind:'Сезонные работы',startsAt:'2027-02-15T09:00:00+03:00',description:'Санитарная обрезка. До начала работ оценить состояние деревьев, удалить сухие и повреждённые ветви с соблюдением требований безопасности и сезонных ограничений; не проводить работы в мороз, сильный ветер и период неблагоприятных погодных условий.'},
  {id:'season-03-15',title:'Подготовка мелиоративных каналов',kind:'Сезонные работы',startsAt:'2027-03-15T09:00:00+03:00',description:'Осмотреть водоотводы, очистить решётки и определить участки, требующие ремонта. Не изменять направление стока без согласования.'},
  {id:'season-04-15',title:'Весенний осмотр территории',kind:'Сезонные работы',startsAt:'2027-04-15T09:00:00+03:00',description:'Проверить дороги, канавы и общее имущество после схода снега; зафиксировать повреждения и опасные места.'},
  {id:'season-05-15',title:'Весенние работы и взносы',kind:'Сезонные работы',startsAt:'2027-05-15T09:00:00+03:00',description:'Подготовить участки и проверить оплату ежемесячных взносов. Срок оплаты членского взноса — до 10-го числа следующего месяца.'},
  {id:'season-06-15',title:'Покос общих территорий',kind:'Сезонные работы',startsAt:'2027-06-15T09:00:00+03:00',description:'Провести сезонный покос общих территорий и очистить обочины; обеспечить безопасное складирование и вывоз растительных остатков.'},
  {id:'season-07-15',title:'Уход за каналами',kind:'Сезонные работы',startsAt:'2027-07-15T09:00:00+03:00',description:'Проверить зарастание и проходимость мелиоративных каналов, не допускать засорения водопропускных сооружений.'},
  {id:'season-08-15',title:'Покос и уборка',kind:'Сезонные работы',startsAt:'2027-08-15T09:00:00+03:00',description:'Повторный покос и уборка растительных остатков на общих территориях.'},
  {id:'season-09-15',title:'Осенний осмотр',kind:'Сезонные работы',startsAt:'2027-09-15T09:00:00+03:00',description:'Проверить водоотводы и подготовить территорию к осенним осадкам.'},
  {id:'season-10-15',title:'Консервация водопровода',kind:'Сезонные работы',startsAt:'2027-10-15T09:00:00+03:00',description:'Подготовить сезонные линии к холодам и слить воду до устойчивых заморозков.'},
  {id:'season-11-15',title:'Подготовка к зиме',kind:'Сезонные работы',startsAt:'2027-11-15T09:00:00+03:00',description:'Убрать территорию, проверить запорную арматуру и водоотводы.'},
  {id:'season-12-15',title:'Зимний режим',kind:'Сезонные работы',startsAt:'2027-12-15T09:00:00+03:00',description:'Контролировать снег, наледь и доступность проездов; сообщать о препятствиях и опасных участках.'},
 ];
 const events=[...(r.data??[])];
 for(const item of seasonal)if(!events.some(e=>e.id===item.id||e.title===item.title))events.push(item);
 const safeLink=(raw:string)=>{try{const url=new URL(raw);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}};
 if(r.loading)return <Spin/>;
 if(r.error&&!events.length)return <Alert type="info" showIcon message="События пока недоступны" description={r.error}/>;
 const openTask=(kind:'appeals'|'forum')=>{setSelected(null);window.dispatchEvent(new CustomEvent('spk:navigate',{detail:kind}));};
 return <><Title level={2}>Календарь работ и событий</Title>
 <Space style={{marginBottom:12}}><Button onClick={()=>{setReload(v=>v+1);setUpdatedAt(new Date().toISOString());}}>Обновить календарь</Button><Text type="secondary">Обновлено: {updatedAt?new Date(updatedAt).toLocaleTimeString('ru-RU'):'при загрузке'}</Text></Space>
 <Card title="Календарь СПК"><List dataSource={events.sort((a,b)=>a.startsAt.localeCompare(b.startsAt))} locale={{emptyText:'Опубликованных событий пока нет'}} renderItem={e=><List.Item actions={[<Button type="link" key="open" onClick={()=>setSelected(e)}>Открыть карточку</Button>]}><List.Item.Meta title={<Button type="link" style={{padding:0,height:'auto',whiteSpace:'normal',textAlign:'left'}} onClick={()=>setSelected(e)} onKeyDown={event=>{if(event.key===' '){event.preventDefault();setSelected(e);}}}>{e.title}</Button>} description={<>{new Date(e.startsAt).toLocaleString('ru-RU')}{e.endsAt?' – '+new Date(e.endsAt).toLocaleString('ru-RU'):''} · {e.kind??e.type??'Событие'}{e.status?' · '+e.status:''}</>}/></List.Item>}/></Card>
 <Modal open={!!selected} onCancel={()=>setSelected(null)} footer={null} title={selected?.title} width={720}>
 {selected&&<Space direction="vertical" size="middle" style={{width:'100%'}}>
 <Text strong>Дата и время</Text><Text>{new Date(selected.startsAt).toLocaleString('ru-RU')}{selected.endsAt?' – '+new Date(selected.endsAt).toLocaleString('ru-RU'):''}</Text>
 <Text strong>Категория</Text><Text>{selected.kind??selected.type??'Событие'}</Text>
 <Text strong>Полная памятка</Text><Paragraph>{selected.description||'Подробная памятка пока не опубликована. Уточни порядок работ у правления до начала выполнения.'}</Paragraph>
 <Text strong>Место / точка доступа</Text><Text>{selected.location??selected.accessPoint??'Территория СПК «ХОРОШОВО-1»'}</Text>
 {selected.documents?.length ? <><Text strong>Документы</Text>{selected.documents.map((d,i)=>{const href=safeLink(d.url??d.path??'');return <div key={d.id??i}>{href?<a href={href} target="_blank" rel="noopener noreferrer">{d.title}</a>:<Text>{d.title}</Text>}</div>})}</>:null}
 <Text strong>Полезные ссылки</Text>
 <a href="https://www.mos.ru/" target="_blank" rel="noopener noreferrer">Официальный портал Москвы — справочная информация</a>
 <a href="https://mchs.gov.ru/" target="_blank" rel="noopener noreferrer">МЧС России — рекомендации по безопасности</a>
 {selected.links?.map((link,i)=>{const href=safeLink(link.url);return href?<a key={i} href={href} target="_blank" rel="noopener noreferrer">{link.label}</a>:null})}
 <Space wrap><Button type="primary" onClick={()=>openTask('appeals')}>Создать обращение по задаче</Button><Button onClick={()=>openTask('forum')}>Создать тему форума</Button></Space>
 </Space>}
 </Modal></>;
}
function ChatPage(){
 const [body,setBody]=useState('');const [refresh,setRefresh]=useState(0);const r=useResource<MessageItem[]>('chat/general/messages?refresh='+refresh);
 async function send(){const message=body.trim();if(!message)return;try{await api('chat/general/messages',{method:'POST',body:JSON.stringify({body:message})});setBody('');setRefresh(v=>v+1);}catch{/* Resource error remains visible; server owns authorization. */}}
 return <><Title level={2}>Чат кооператива</Title><Card><List dataSource={r.data??[]} loading={r.loading} locale={{emptyText:'Сообщений пока нет'}} renderItem={m=><List.Item><List.Item.Meta title={m.author?.fullName??'Участник'} description={m.body}/><Text type="secondary">{new Date(m.createdAt).toLocaleString('ru-RU')}</Text></List.Item>}/><Space.Compact style={{width:'100%',marginTop:16}}><Input value={body} onChange={e=>setBody(e.target.value)} onPressEnter={send} placeholder="Написать сообщение"/><Button type="primary" onClick={send} disabled={!body.trim()}>Отправить</Button></Space.Compact>{r.error&&<Alert type="info" message={r.error} style={{marginTop:12}}/>}</Card></>;
}
type MeetingAgendaView = {id:string;orderNo:number;question:string;counts:{FOR:number;AGAINST:number;ABSTAIN:number};total:number;hasVoted:boolean;quorumReached:boolean};
type MeetingView = {id:string;title:string;startsAt:string;endsAt:string;form:string;eligibleVoters:number;agendaItems:MeetingAgendaView[]};
function Meetings({session}:{session:Session}){
 const [reload,setReload]=useState(0);const [voteError,setVoteError]=useState('');const [formError,setFormError]=useState('');
 const [editingId,setEditingId]=useState<string|null>(null);const [meetingTitle,setMeetingTitle]=useState('');const [meetingForm,setMeetingForm]=useState<'IN_PERSON'|'HYBRID'|'ABSENTEE'>('IN_PERSON');const [startsAt,setStartsAt]=useState('');const [endsAt,setEndsAt]=useState('');const [agendaText,setAgendaText]=useState('');
 const r=useResource<MeetingView[]>('meetings?refresh='+reload);
 const canVote=hasPermission(session.assignedRoles,'meetings:vote');const canManage=hasPermission(session.assignedRoles,'meetings:manage');
 function resetMeetingForm(){setEditingId(null);setMeetingTitle('');setMeetingForm('IN_PERSON');setStartsAt('');setEndsAt('');setAgendaText('');setFormError('');}
 function editMeeting(meeting:MeetingView){setEditingId(meeting.id);setMeetingTitle(meeting.title);setMeetingForm(meeting.form as 'IN_PERSON'|'HYBRID'|'ABSENTEE');setStartsAt(new Date(meeting.startsAt).toISOString().slice(0,16));setEndsAt(new Date(meeting.endsAt).toISOString().slice(0,16));setAgendaText(meeting.agendaItems.map(item=>item.question).join('\\n'));setFormError('');}
 async function saveMeeting(){if(!meetingTitle.trim()||!startsAt||!endsAt){setFormError('Заполни название, дату и время начала и окончания.');return;}setFormError('');try{const payload={title:meetingTitle.trim(),form:meetingForm,startsAt:new Date(startsAt).toISOString(),endsAt:new Date(endsAt).toISOString(),agendaQuestions:agendaText.split('\\n').map(value=>value.trim()).filter(Boolean)};await dataAdapter.request(editingId?'meetings/'+encodeURIComponent(editingId):'meetings',{method:editingId?'PATCH':'POST',body:JSON.stringify(payload)});resetMeetingForm();setReload(v=>v+1);}catch(e){setFormError(e instanceof Error?e.message:'Не удалось сохранить собрание');}}

 async function cast(meetingId:string,itemId:string,choice:'FOR'|'AGAINST'|'ABSTAIN'){setVoteError('');try{await api('meetings/'+encodeURIComponent(meetingId)+'/agenda/'+encodeURIComponent(itemId)+'/ballots',{method:'POST',body:JSON.stringify({choice})});setReload(v=>v+1);}catch(e){setVoteError(e instanceof Error?e.message:'Не удалось принять голос');}}
 return <><Title level={2}>Общие собрания и голосования</Title>{canManage&&<Card title={editingId?'Редактирование собрания':'Создание собрания'} style={{marginBottom:16}}><Space direction="vertical" style={{width:'100%'}}><Input value={meetingTitle} onChange={e=>setMeetingTitle(e.target.value)} placeholder="Название собрания"/><Select value={meetingForm} onChange={setMeetingForm} options={[{value:'IN_PERSON',label:'Очное'},{value:'HYBRID',label:'Очно-заочное'},{value:'ABSENTEE',label:'Заочное'}]} style={{width:'100%'}}/><Row gutter={12}><Col xs={24} md={12}><Text>Начало</Text><Input type="datetime-local" value={startsAt} onChange={e=>setStartsAt(e.target.value)}/></Col><Col xs={24} md={12}><Text>Окончание</Text><Input type="datetime-local" value={endsAt} onChange={e=>setEndsAt(e.target.value)}/></Col></Row><Input.TextArea rows={4} value={agendaText} onChange={e=>setAgendaText(e.target.value)} placeholder="Вопросы повестки — каждый с новой строки"/>{formError&&<Alert type="error" message={formError}/>}<Space><Button type="primary" onClick={()=>void saveMeeting()}>{editingId?'Сохранить изменения':'Создать собрание'}</Button>{editingId&&<Button onClick={resetMeetingForm}>Отмена</Button>}</Space><Text type="secondary">Изменение повестки после первого поданного голоса запрещено.</Text></Space></Card>}<div style={{marginBottom:16}}><CallsPanel/></div><Alert type="info" showIcon message="Проверка права голоса выполняется сервером" description="Сервер проверяет снимок допуска, активное членство и погашение вступительных обязательств. Повторный голос по одному пункту отклоняется базой данных." style={{marginBottom:16}}/>{voteError&&<Alert type="error" message={voteError} style={{marginBottom:12}}/>}{r.loading?<Spin/>:r.error?<Alert type="warning" showIcon message="Список собраний недоступен" description={r.error}/>:r.data?.length?<><RecordTools rows={r.data??[]} fileName="meetings" statusField="form">{filtered=>filtered.map(meeting=><Card key={meeting.id} title={meeting.title} extra={canManage?<Button size="small" onClick={()=>editMeeting(meeting)}>Изменить</Button>:null} style={{marginBottom:14}}><Text type="secondary">{new Date(meeting.startsAt).toLocaleString('ru-RU')} – {new Date(meeting.endsAt).toLocaleString('ru-RU')} · {meeting.form}</Text><p>Допущено к голосованию: {meeting.eligibleVoters}</p>{meeting.agendaItems.length?meeting.agendaItems.map(item=><Card key={item.id} size="small" type="inner" title={item.orderNo+'. '+item.question} style={{marginTop:10}}><Space wrap><Tag color="cyan">За: {item.counts.FOR}</Tag><Tag color="red">Против: {item.counts.AGAINST}</Tag><Tag>Воздержались: {item.counts.ABSTAIN}</Tag><Tag color={item.quorumReached?'success':'default'}>{item.quorumReached?'Кворум достигнут':'Кворум не достигнут'}</Tag></Space><p>Подано голосов: {item.total}</p>{item.hasVoted?<Tag color="blue">Твой голос уже учтён</Tag>:canVote?<Space wrap>{(['FOR','AGAINST','ABSTAIN'] as const).map(choice=><Button key={choice} onClick={()=>void cast(meeting.id,item.id,choice)}>{choice==='FOR'?'За':choice==='AGAINST'?'Против':'Воздержался'}</Button>)}</Space>:<Text type="secondary">У текущей роли нет права голосования.</Text>}</Card>):<Empty description="Повестка пока не опубликована"/>}</Card>)}</RecordTools></>:<Empty description="Собрания не опубликованы"/>}</>;
}
type DocumentVersionView = { id:string; versionNo:number; fileName:string|null; mimeType:string|null; sizeBytes:number|null; sha256:string|null; createdAt:string };
type DocumentView = { id:string; title:string; category:string; versions:DocumentVersionView[] };
type AuditEntry = {id:string;actorId:string|null;action:string;entity:string;entityId:string|null;metaJson:unknown;createdAt:string;actor?:{fullName:string}|null};
function AuditLogPage(){
 const r=useResource<AuditEntry[]>('audit?take=200');
 return <><Generic title="Кабинет ревизионной комиссии" path="cabinet/audit"/><Title level={2}>Неизменяемый журнал аудита</Title><Alert type="info" showIcon message="Журнал доступен только для чтения. Изменение и удаление записей не предусмотрены." style={{marginBottom:16}}/>{r.loading?<Spin/>:r.error?<Alert type="warning" message="Журнал аудита недоступен" description={r.error}/>:<Card title="Последние операции"><RecordTools rows={r.data??[]} fileName="audit-log" statusField="action">{filtered=><List dataSource={filtered} locale={{emptyText:'Записей пока нет'}} renderItem={entry=><List.Item><List.Item.Meta title={entry.action+' · '+entry.entity} description={<><Text>{entry.actor?.fullName??entry.actorId??'Системная операция'}</Text><br/><Text type="secondary">{new Date(entry.createdAt).toLocaleString('ru-RU')} · {entry.entityId??'без ID сущности'}</Text></>}/></List.Item>}/>}</RecordTools></Card>}</>;
}
function Documents({session}:{session:Session}){
 const [reload,setReload]=useState(0);const [file,setFile]=useState<File|null>(null);const [title,setTitle]=useState('');const [category,setCategory]=useState('PROTOCOL');const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [previewUrl,setPreviewUrl]=useState('');const [previewText,setPreviewText]=useState('');const [sha256,setSha256]=useState('');
 const r=useResource<DocumentView[]>(`documents?refresh=${reload}`);
 const allowed:Record<string,string>={
  pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt:'application/vnd.oasis.opendocument.text',rtf:'application/rtf',txt:'text/plain',md:'text/markdown',
  xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ods:'application/vnd.oasis.opendocument.spreadsheet',csv:'text/csv',tsv:'text/tab-separated-values',json:'application/json',
  jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',heic:'image/heic',heif:'image/heif',
  gif:'image/gif',bmp:'image/bmp',tif:'image/tiff',tiff:'image/tiff'
 };
 useEffect(()=>{if(!file){setPreviewUrl('');setPreviewText('');setSha256('');return;}
  let active=true;let url='';const ext=file.name.split('.').pop()?.toLowerCase()??'';
  if(file.type.startsWith('image/')){url=URL.createObjectURL(file);setPreviewUrl(url);}else setPreviewUrl('');
  if(['txt','md','rtf','csv','tsv','json'].includes(ext)){file.text().then(value=>{if(active)setPreviewText(value.slice(0,12000));}).catch(()=>{if(active)setPreviewText('Предпросмотр текста недоступен.');});}else setPreviewText('');
  file.arrayBuffer().then(buffer=>crypto.subtle.digest('SHA-256',buffer)).then(hash=>{if(active)setSha256(Array.from(new Uint8Array(hash)).map(v=>v.toString(16).padStart(2,'0')).join(''));}).catch(()=>{if(active)setSha256('Не удалось вычислить');});
  return ()=>{active=false;if(url)URL.revokeObjectURL(url);};
 },[file]);
 function selectFile(candidate:File|null){setError('');setFile(candidate);}
 function validateFile(candidate:File):string|null{const ext=candidate.name.split('.').pop()?.toLowerCase()??'';if(!allowed[ext])return 'Формат не разрешён. Исполняемые файлы, HTML и SVG не принимаются.';if(candidate.type&&candidate.type!==allowed[ext])return 'MIME-тип не соответствует расширению файла.';if(candidate.size<=0||candidate.size>15*1024*1024)return 'Размер файла должен быть больше 0 и не превышать 15 МБ.';return null;}
 async function upload(){if(!file)return;const validation=validateFile(file);if(validation){setError(validation);return;}setBusy(true);setError('');try{const dataUrl=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);});const contentBase64=dataUrl.split(',')[1]??'';await api('documents/upload',{method:'POST',body:JSON.stringify({title:title.trim()||file.name,category,fileName:file.name,mimeType:file.type||allowed[file.name.split('.').pop()?.toLowerCase()??''],contentBase64})});selectFile(null);setTitle('');setReload(v=>v+1);}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить документ');}finally{setBusy(false);}}
 async function getBlob(id:string){const item=await api<{fileName:string;mimeType:string;contentBase64:string}>(`documents/${encodeURIComponent(id)}/download`);const binary=atob(item.contentBase64);const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return {blob:new Blob([bytes],{type:item.mimeType}),fileName:item.fileName};}
 async function download(id:string){try{const item=await getBlob(id);const url=URL.createObjectURL(item.blob);const a=document.createElement('a');a.href=url;a.download=item.fileName;a.rel='noopener';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){setError(e instanceof Error?e.message:'Не удалось скачать документ');}}
 async function openFile(id:string){try{const item=await getBlob(id);const url=URL.createObjectURL(item.blob);const opened=window.open(url,'_blank','noopener,noreferrer');if(!opened){const a=document.createElement('a');a.href=url;a.download=item.fileName;a.click();}window.setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){setError(e instanceof Error?e.message:'Не удалось открыть документ');}}
 return <><Title level={2}>Документы кооператива</Title>{hasPermission(session.assignedRoles,'docs:write')&&<Card title="Загрузить документ" style={{marginBottom:16}}><Space direction="vertical" style={{width:'100%'}}>
  <Input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Название документа (необязательно)"/>
  <select value={category} onChange={e=>setCategory(e.target.value)}><option value="CHARTER">Устав</option><option value="PROTOCOL">Протокол</option><option value="BUDGET_ESTIMATE">Смета</option><option value="CONTRACT">Договор</option><option value="ACT">Акт</option><option value="REVISION_ACT">Акт ревизии</option><option value="LAW_RF">Нормативный акт</option><option value="TAX_REPORT">Налоговая отчётность</option></select>
  <div className="document-dropzone" onDragOver={event=>{event.preventDefault();}} onDrop={event=>{event.preventDefault();const dropped=event.dataTransfer.files?.[0];if(dropped){const issue=validateFile(dropped);if(issue)setError(issue);else selectFile(dropped);}}}>
   <input type="file" accept=".pdf,.doc,.docx,.odt,.rtf,.txt,.md,.xls,.xlsx,.ods,.csv,.tsv,.json,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif,.bmp,.tif,.tiff" onChange={e=>selectFile(e.target.files?.[0]??null)}/>
   <Text>Перетащи файл сюда или выбери его. PDF, DOC/DOCX, ODT, RTF, TXT, MD, XLS/XLSX, ODS, CSV, TSV, JSON, JPG/PNG/WEBP/HEIC/HEIF/GIF/BMP/TIFF.</Text>
  </div>
  {file&&<div className="document-file-preview"><Text strong>{file.name}</Text><Text type="secondary">{(file.size/1024/1024).toFixed(2)} МБ · {file.type||allowed[file.name.split('.').pop()?.toLowerCase()??'']}</Text><Text type="secondary">SHA-256: {sha256||'Вычисляется…'}</Text>{previewUrl&&<img src={previewUrl} alt="Предпросмотр изображения" style={{maxWidth:'100%',maxHeight:260,objectFit:'contain'}}/>}{previewText&&<pre className="document-text-preview">{previewText}</pre>}</div>}
  <Button type="primary" loading={busy} disabled={!file} onClick={()=>void upload()}>Проверить и загрузить</Button>{error&&<Alert type="error" showIcon message={error}/>}<Text type="secondary">До 15 МБ на файл. Сервер проверяет расширение, MIME, размер и SHA-256; содержимое хранится в PostgreSQL. Исполняемые файлы, HTML и SVG отклоняются.</Text>
 </Space></Card>}{r.loading?<Spin/>:r.error?<Alert type="info" message="Реестр документов недоступен" description={r.error}/>:<Card title="Реестр документов"><RecordTools rows={r.data??[]} fileName="documents" statusField="category">{filtered=><List dataSource={filtered} locale={{emptyText:'Документов пока нет'}} renderItem={d=>{const v=d.versions[0];return <List.Item actions={v?[<Button key="open" onClick={()=>void openFile(d.id)}>Открыть</Button>,<Button key="download" onClick={()=>void download(d.id)}>Скачать</Button>]:[]}><List.Item.Meta title={d.title} description={`${d.category}${v?.fileName?' · '+v.fileName:''}${v?.sizeBytes?' · '+v.sizeBytes+' байт':''}${v?.createdAt?' · '+new Date(v.createdAt).toLocaleString('ru-RU'):''}${v?.sha256?' · SHA-256: '+v.sha256:''}`}/></List.Item>;}}/>}</RecordTools></Card>}</>;
}
function Generic({title,path}:{title:string;path:string}){return <><Title level={2}>{title}</Title><Resource<{id:string;title?:string;name?:string;status?:string}> path={path} title={title} render={items=><List dataSource={items} renderItem={v=><List.Item>{v.title??v.name??v.id}{v.status?<Tag style={{marginLeft:8}}>{v.status}</Tag>:null}</List.Item>}/>} /></>;}

type ForumTopic = {id:string;title:string;body:string;replies:Array<{id:string;body:string;at:string;author?:string}>};
type ForumMessage = {id:string;body:string;createdAt:string;replyToId?:string|null;author?:{id:string;fullName?:string}};
function ForumPage({session}:{session:Session}){
 const key='spk-forum-local-v1';const [reload,setReload]=useState(0);
 const remote=useResource<ForumMessage[]>('forum/topics?refresh='+reload);
 const [topics,setTopics]=useState<ForumTopic[]>(()=>{try{return JSON.parse(localStorage.getItem(key)??'[]') as ForumTopic[]}catch{return []}});
 const [title,setTitle]=useState('');const [body,setBody]=useState('');const [replies,setReplies]=useState<Record<string,string>>({});const [error,setError]=useState('');const [editingId,setEditingId]=useState<string|null>(null);
 useEffect(()=>{if(!USE_API)try{localStorage.setItem(key,JSON.stringify(topics));}catch{}},[topics]);
 const remoteTopics=useMemo<ForumTopic[]>(()=>{const messages=remote.data??[];return messages.filter(m=>!m.replyToId).map(m=>({id:m.id,title:m.body.split('\n')[0]?.replace(/^\[TOPIC\]\s*/,'')??'Обсуждение',body:m.body.split('\n').slice(1).join('\n').trim(),replies:messages.filter(r=>r.replyToId===m.id).map(r=>({id:r.id,body:r.body,at:r.createdAt,author:r.author?.fullName}))}));},[remote.data]);
 async function add(){if(!title.trim()||!body.trim())return;setError('');if(USE_API){try{await api('forum/topics',{method:'POST',body:JSON.stringify({body:'[TOPIC] '+title.trim()+'\n\n'+body.trim()})});setReload(v=>v+1);}catch(e){setError(e instanceof Error?e.message:'Не удалось создать тему');}}else setTopics(v=>[{id:crypto.randomUUID(),title:title.trim(),body:body.trim(),replies:[]},...v]);setTitle('');setBody('');}
 async function reply(topic:ForumTopic){const text=replies[topic.id]?.trim();if(!text)return;setError('');if(USE_API){try{await api('forum/topics',{method:'POST',body:JSON.stringify({body:text,replyToId:topic.id})});setReload(v=>v+1);}catch(e){setError(e instanceof Error?e.message:'Не удалось отправить ответ');}}else setTopics(v=>v.map(t=>t.id===topic.id?{...t,replies:[...t.replies,{id:crypto.randomUUID(),body:text,at:new Date().toISOString()}]}:t));setReplies(v=>({...v,[topic.id]:''}));}
 const shown=USE_API?remoteTopics:topics;
 return <><Title level={2}>Форум кооператива</Title>{error&&<Alert type="error" message={error} style={{marginBottom:12}}/>}{USE_API&&remote.error&&<Alert type="warning" message="Не удалось загрузить обсуждения" description={remote.error}/>}<Card title={editingId?'Редактирование темы':'Новая тема'}><Space direction="vertical" style={{width:'100%'}}><Input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Название темы"/><Input.TextArea value={body} onChange={e=>setBody(e.target.value)} rows={3} placeholder="Сообщение"/><Space><Button type="primary" onClick={()=>void add()} disabled={!title.trim()||!body.trim()}>{editingId?'Сохранить тему':'Создать тему'}</Button>{editingId&&<Button onClick={()=>{setEditingId(null);setTitle('');setBody('');}}>Отмена</Button>}</Space></Space></Card><Card title="Обсуждения" style={{marginTop:16}}>{USE_API&&remote.loading?<Spin/>:<List dataSource={shown} locale={{emptyText:'Тем пока нет'}} renderItem={t=><List.Item actions={(USE_API?remoteTopics.find(m=>m.id===t.id)?.id===t.id&&(remote.data??[]).some(m=>m.id===t.id&&(m.author?.id===session.userId||hasPermission(session.assignedRoles,'chat:moderate'))):hasPermission(session.assignedRoles,'chat:moderate')||session.activeRole==='CHAIRMAN'||session.activeRole==='BOARD')?[<Button key="edit" size="small" onClick={()=>{setEditingId(t.id);setTitle(t.title);setBody(t.body);}}>Изменить</Button>]:[]}><div style={{width:'100%'}}><Text strong>{t.title}</Text><Paragraph>{t.body}</Paragraph>{t.replies.map(r=><Paragraph key={r.id}>↳ {r.body}{r.author?' · '+r.author:''}</Paragraph>)}<Space.Compact style={{width:'100%'}}><Input value={replies[t.id]??''} onChange={e=>setReplies(v=>({...v,[t.id]:e.target.value}))} placeholder="Ответить"/><Button onClick={()=>void reply(t)}>Ответить</Button></Space.Compact></div></List.Item>}/>}</Card>{!USE_API&&<Alert type="info" showIcon style={{marginTop:12}} message="Темы и ответы хранятся локально в этом браузере и не синхронизируются с другими устройствами."/>}</>;
}
function ContactsPage({session,onEdit}:{session:Session;onEdit:()=>void}){
 const channels=useResource<Array<{id:string;label:string;url:string|null;note:string}>>('messengers');
 const canEdit=hasPermission(session.assignedRoles,'landing:edit_messengers');
 const safeExternal=(value:string|null)=>{if(!value)return false;try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password}catch{return false}};
 return <><Title level={2}>Контакты СПК «ХОРОШОВО-1»</Title>
 <Row gutter={[16,16]}>
 <Col xs={24} md={12}><Card title="Телефон для связи"><Tag color="gold">Номер ожидает подтверждения и публикации</Tag><Text type="secondary">Используй опубликованные каналы связи или направь обращение через портал.</Text></Card></Col>
 <Col xs={24} md={12}><Card title="Электронная почта"><Title level={4}><a href="mailto:spk.horoshovo-1@yandex.ru">spk.horoshovo-1@yandex.ru</a></Title><Text type="secondary">Официальный адрес СПК «ХОРОШОВО-1».</Text></Card></Col>
 <Col xs={24} md={12}><Card title="График работы"><Tag color="gold">Ожидает публикации</Tag></Card></Col>
 <Col xs={24} md={12}><Card title="Местоположение"><a href="https://yandex.ru/maps/?ll=38.8144%2C55.1417&z=14" target="_blank" rel="noopener noreferrer">Открыть карту территории <ArrowRightOutlined/></a></Card></Col>
 </Row>
 <Card title="Официальные каналы и чаты" style={{marginTop:16}}>{channels.error?<Alert type="info" message="Ссылки на каналы пока недоступны"/>:<List loading={channels.loading} dataSource={channels.data??[]} renderItem={c=><List.Item>{safeExternal(c.url)?<a href={c.url!} target="_blank" rel="noopener noreferrer">{c.label} — {c.note}</a>:<span>{c.label} · Ожидает публикации</span>}</List.Item>}/>}</Card>
 <Row gutter={[16,16]} style={{marginTop:16}}><Col xs={24} md={12}><Card title="Вывоз ТКО"><Text strong>ООО «Каширский региональный оператор»</Text><Paragraph>График вывоза: лето (01.05–31.10) — 3 контейнера 1,1 м³ три раза в неделю; зима (01.11–30.04) — 2 контейнера по понедельникам. Телефон диспетчерской ООО «Каширский региональный оператор» (договор № КРО2019-9003083) ожидает публикации.</Paragraph></Card></Col><Col xs={24} md={12}><Card title="Расчистка снега"><Paragraph>Связь по вопросам расчистки — через правление. Прямой номер подрядчика ожидает публикации.</Paragraph></Card></Col></Row>
 <Space style={{marginTop:16}}><Button type="primary" onClick={()=>window.dispatchEvent(new CustomEvent('spk:navigate',{detail:'appeals'}))}>Направить обращение</Button>{canEdit&&<Button onClick={onEdit}>Редактировать ссылки и каналы</Button>}</Space>
 </>;
}
function Page({page,session}:{page:NavKey;session:Session}) {
 switch(page){case 'admin':return hasPermission(session.assignedRoles,'cabinet:admin')?<AdminConsole onOpen={key=>window.dispatchEvent(new CustomEvent('spk:navigate',{detail:key}))}/>:<Alert type="error" message="Доступ запрещён"/>;case 'overview':return <Overview/>;case 'weather':return <WeatherWidget/>;case 'calls':return <CallsPanel/>;case 'claims':return <ClaimsPanel/>;case 'forum':return <ForumPage session={session}/>;case 'plots':return <Plots/>;case 'calendar':return <CalendarPage/>;case 'contacts':return <ContactsPage session={session} onEdit={()=>{window.dispatchEvent(new CustomEvent('spk:open-landing-editor'));}}/>;case 'chat':return <ChatPage/>;case 'documents':return <Documents session={session}/>;case 'audit':return <AuditLogPage/>;case 'meetings':return <Meetings session={session}/>;case 'appeals':return <AppealsPage session={session}/>;case 'integrations':return <IntegrationsPanel role={session.activeRole}/>;case 'landing':return <LandingEditor role={session.activeRole}/>
 case 'member':return <Generic title="Кабинет садовода" path="cabinet/member"/>;case 'chair':return <Generic title="Кабинет председателя" path="cabinet/chair"/>;case 'board':return <Generic title="Кабинет правления" path="cabinet/board"/>;case 'accounting':return <AccountingCabinet role={session.activeRole}/>;case 'billing':return <Generic title="Начисления и оплаты" path="billing/charges"/>;}
}
export default function App(){
 const requestedSection=new URLSearchParams(window.location.search).get('section');const [session,setSession]=useState<Session|null>(null);const [checking,setChecking]=useState(true);const [page,setPage]=useState<NavKey>(requestedSection==='calls'?'calls':'overview');const [pendingPage,setPendingPage]=useState<NavKey|null>(requestedSection==='calls'?'calls':null);const [collapsed,setCollapsed]=useState(false);const [loginMode,setLoginMode]=useState(window.location.hash==='#admin-access'||requestedSection==='calls');const [localMode,setLocalMode]=useState(!USE_API&&requestedSection==='calls');
 useEffect(()=>{if(!USE_API){setChecking(false);return;}api<Session>('auth/session').then(setSession).catch(()=>setSession(null)).finally(()=>setChecking(false));},[]);
 useEffect(()=>{const sync=()=>setLoginMode(window.location.hash==='#admin-access');window.addEventListener('hashchange',sync);return()=>window.removeEventListener('hashchange',sync);},[]);
 const visibleNav=useMemo(()=>nav.filter(n=>!n.permission&&!n.anyPermission||(n.permission?hasPermission(session?.assignedRoles??[],n.permission):n.anyPermission?.some(p=>hasPermission(session?.assignedRoles??[],p)))),[session]);
 const menuItems=useMemo<MenuProps['items']>(()=>visibleNav.map(n=>({key:n.key,icon:n.icon,label:n.label})),[visibleNav]);
 useEffect(()=>{if(!visibleNav.some(n=>n.key===page))setPage('overview');},[visibleNav,page]);
 useEffect(()=>{const open=()=>setPage('landing');const navigate=(event:Event)=>{const target=(event as CustomEvent<NavKey>).detail;if(['meetings','documents','appeals','chat','forum','calendar','accounting','landing','contacts','admin','member','chair','board','audit','integrations','weather' ,'calls','billing','plots','claims'].includes(target))setPage(target);};window.addEventListener('spk:open-landing-editor',open);window.addEventListener('spk:navigate',navigate);return()=>{window.removeEventListener('spk:open-landing-editor',open);window.removeEventListener('spk:navigate',navigate);};},[]);
 if(!USE_API)return localMode?<LocalCabinet initialTab={pendingPage??'overview'} onExit={()=>{setLocalMode(false);setPendingPage(null);}}/>:<PublicLanding onLogin={target=>{setPendingPage(target??null);setLocalMode(true);}} apiEnabled={false}/>;
 if(checking)return <div className="portal-login-wrap"><Spin size="large"/></div>;if(!session)return loginMode ? <Login onLogin={value=>{setSession(value);if(pendingPage)setPage(pendingPage);setPendingPage(null);}}/> : <PublicLanding onLogin={target=>{setPendingPage(target??null);setLoginMode(true);}}/>;
 async function logout(){try{await api('auth/logout',{method:'POST'});}finally{setSession(null);}}
 return <AntApp><Layout className="portal-shell"><Sider collapsible collapsed={collapsed} onCollapse={setCollapsed} breakpoint="lg" theme="dark" width={260}>
  <div className="portal-brand"><div className="portal-mark">Х1</div>{!collapsed&&<div><div className="portal-brand-title">СПК «ХОРОШОВО-1»</div><div className="portal-brand-subtitle">Официальный портал</div></div>}</div>
  <Menu theme="dark" mode="inline" selectedKeys={[page]} items={menuItems} onClick={({key})=>setPage(key as NavKey)}/>
 </Sider><Layout><Header className="portal-header"><Text strong>Портал кооператива</Text><Space><MoscowClock onNavigate={()=>setPage("meetings")}/><Avatar icon={<UserOutlined/>}/><Text>{session.user?.fullName??session.userId}</Text><Button type="text" icon={<LogoutOutlined/>} onClick={logout}>Выйти</Button></Space></Header><Content className="portal-content">{page!=='admin'&&<CabinetWeatherCalendar/>}<BulkImportPanel role={session.activeRole}/><Page page={page} session={session}/><div className="cabinet-gate-cameras"><GateCameras/></div></Content></Layout></Layout></AntApp>;
}
