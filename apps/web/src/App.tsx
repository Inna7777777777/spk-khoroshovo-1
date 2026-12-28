import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Room, RoomEvent, Track } from 'livekit-client';
import ExcelJS from 'exceljs';
import { Alert, App as AntApp, Avatar, Button, Card, Checkbox, Col, Drawer, Empty, Input, Layout, List, Menu, Modal, Row, Select, Space, Spin, Statistic, Table, Tag, Typography, Form, InputNumber, message } from 'antd';
import type { MenuProps } from 'antd';
import { AppstoreOutlined, ArrowRightOutlined, CalendarOutlined, CommentOutlined, DashboardOutlined, FileTextOutlined, LogoutOutlined, MessageOutlined, SafetyCertificateOutlined, TeamOutlined, UserOutlined, WalletOutlined, WifiOutlined } from '@ant-design/icons';
import { api, getApiErrorMessage, MEMBER_ACCESS_MESSAGE } from './lib/api';
import PublicLanding from './components/PublicLanding';
import PublicSeo from './components/PublicSeo';
import PrivateChatsPanel from './components/PrivateChatsPanel';
import LocalCabinet from './components/LocalCabinet';
import AccountingCabinet from './components/AccountingCabinet';
import AdminConsole from './components/AdminConsole';
import RegistrationPanel from './components/RegistrationPanel';
import ClaimsPanel from './components/ClaimsPanel';
import PaymentsPage from './components/PaymentsPage';
import LandingEditor from './components/LandingEditor';
import RecordTools from './components/RecordTools';
import { dataAdapter } from './lib/dataAdapter';
import BulkImportPanel from './components/BulkImportPanel';
import CabinetWeatherCalendar from './components/CabinetWeatherCalendar';
import GateCameras from './components/GateCameras';
import MoscowClock from './components/MoscowClock';
import IntegrationsPanel from './components/IntegrationsPanel';
import DocumentCenter from './components/DocumentCenter';
import RoleAppointmentsPanel from './components/RoleAppointmentsPanel';
import ConsentCollectionPanel from './components/ConsentCollectionPanel';
import AssistantPanel from './components/AssistantPanel';
import MessengerAccountPanel from './components/MessengerAccountPanel';
import { SPK_REQUISITES } from '@spk/config';
import { hasPermission } from '@spk/permissions';
import type { Permission, RoleCode } from '@spk/permissions';
import type { SessionContextResponse } from '@spk/contracts';

const { Header, Sider, Content } = Layout;
const USE_API = dataAdapter.mode === 'api';
const ALLOW_LOCAL_DEMO = !USE_API && typeof window !== 'undefined' && ['localhost','127.0.0.1'].includes(window.location.hostname);
const PORTAL_URL = import.meta.env.VITE_PORTAL_URL?.trim() || 'https://153-51-190-90.sslip.io/';
const { Title, Text, Paragraph } = Typography;
type Session = SessionContextResponse & { user?: { fullName?: string }; permissions: Permission[] };
type NavKey = 'private-chat'|'admin'|'role-appointments'|'overview'|'member'|'non-member'|'chair'|'board'|'accounting'|'audit'|'calendar'|'billing'|'plots'|'chat'|'documents'|'meetings'|'appeals'|'landing'|'weather'|'calls'|'forum'|'integrations'|'contacts'|'claims'|'assistant'|'messengers'|'consents';
type Plot = { id: string; plotNumber: string; areaSotka?: string|number; areaSqm?: string|number|null; status: string; cadastralNumber?: string|null; lineName?:string|null; ownerUserId?:string|null; ownerPhone?:string|null; ownerFullName?:string|null; distributionStage?:string; membershipDate?:string|null; exclusionDate?:string|null; contributionFactor?:string|number; powerAccount?:string|null; directPowerContract?:boolean; boardNote?:string|null; owner?:{fullName:string;phone:string}|null };
type EventItem = { id: string; title: string; kind?: string; type?: string; startsAt: string; endsAt?: string; description?: string|null; location?: string|null; accessPoint?: string|null; status?: string|null; documents?: Array<{id?:string;title:string;url?:string;path?:string}>; links?: Array<{label:string;url:string}> };
type MessageItem = { id: string; body: string; createdAt: string; author?: { fullName?: string } };
type NavItem = { key: NavKey; label: string; icon: ReactNode; permission?: Permission; anyPermission?: Permission[] };
const SESSION_HINT_KEY = 'spk.authenticated-session';
function hasSessionHint(): boolean { try { return typeof window !== 'undefined' && window.sessionStorage.getItem(SESSION_HINT_KEY) === '1'; } catch { return false; } }
function setSessionHint(): void { try { window.sessionStorage.setItem(SESSION_HINT_KEY, '1'); } catch { /* Cookie session remains authoritative. */ } }
function clearSessionHint(): void { try { window.sessionStorage.removeItem(SESSION_HINT_KEY); } catch { /* Storage may be disabled. */ } }
const nav: NavItem[] = [
 {key:'admin',label:'Администратор',icon:<SafetyCertificateOutlined/>,permission:'cabinet:admin'},
 {key:'role-appointments',label:'Подтверждение полномочий',icon:<FileTextOutlined/>,permission:'cabinet:admin'},
 {key:'consents',label:'Согласия на обработку ПДн',icon:<FileTextOutlined/>},
 {key:'overview',label:'Обзор',icon:<DashboardOutlined/>},
 {key:'member',label:'Кабинет садовода — член СПК',icon:<UserOutlined/>,permission:'cabinet:member'},
 {key:'non-member',label:'Кабинет правообладателя без членства',icon:<UserOutlined/>,permission:'cabinet:non_member'},
 {key:'chair',label:'Кабинет председателя',icon:<SafetyCertificateOutlined/>,permission:'cabinet:chairman'},
 {key:'board',label:'Правление',icon:<TeamOutlined/>,permission:'cabinet:board'},
 {key:'accounting',label:'Бухгалтерия',icon:<WalletOutlined/>,permission:'cabinet:accountant'},
 {key:'claims',label:'Уведомления и претензии',icon:<FileTextOutlined/>,permission:'claims:manage'},
 {key:'audit',label:'Ревизионная комиссия и аудит',icon:<FileTextOutlined/>,anyPermission:['cabinet:auditor','audit:read']},
 {key:'calendar',label:'Календарь',icon:<CalendarOutlined/>,permission:'calendar:read'},
 {key:'contacts',label:'Контакты',icon:<MessageOutlined/>},
 {key:'messengers',label:'Привязка MAX / WhatsApp',icon:<MessageOutlined/>},
 {key:'weather',label:'Погода',icon:<WifiOutlined/>},
 {key:'calls',label:'Аудио- и видеозвонки',icon:<MessageOutlined/>},
 {key:'forum',label:'Форум',icon:<CommentOutlined/>},
 {key:'assistant',label:'СПК-Ассистент',icon:<MessageOutlined/>},
 {key:'billing',label:'Начисления и оплаты',icon:<WalletOutlined/>,anyPermission:['billing:read_all','billing:read_own']},
 {key:'plots',label:'Участки',icon:<AppstoreOutlined/>,anyPermission:['plots:read_all','plots:read_own']},
 {key:'meetings',label:'Собрания и голосования',icon:<SafetyCertificateOutlined/>,permission:'meetings:read'},
 {key:'chat',label:'Общий чат',icon:<MessageOutlined/>,permission:'chat:use'},
 {key:'private-chat',label:'Личные сообщения',icon:<MessageOutlined/>,permission:'chat:use'},
 {key:'appeals',label:'Обращения',icon:<CommentOutlined/>,anyPermission:['tickets:create_own','tickets:manage']},
 {key:'documents',label:'Документы',icon:<CommentOutlined/>,permission:'docs:read'},
 {key:'integrations',label:'Интеграции: 1С и Контур.Экстерн',icon:<FileTextOutlined/>,permission:'integrations:manage'},
 {key:'landing',label:'Публичная главная',icon:<FileTextOutlined/>,anyPermission:['landing:edit_infrastructure','landing:edit_access_points','landing:edit_announcements','landing:edit_messengers','landing:edit_projects','landing:edit_budget','landing:edit_finance','landing:edit_revision']}
];
function useResource<T>(path:string) {
 const [data,setData]=useState<T|null>(null);const [loading,setLoading]=useState(true);const [error,setError]=useState('');
 useEffect(()=>{let live=true;setLoading(true);setError('');api<T>(path).then(v=>{if(live)setData(v);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Ошибка загрузки');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[path]);
 return {data,loading,error};
}

type WeatherData = { fetchedAt?:string; current:{temperatureC:number;windSpeedKmh:number;precipitationMm:number}; daily:Array<{date:string;minC:number;maxC:number;precipitationMm:number;snowfallCm:number;maxWindKmh:number}>; flags:{frost:boolean;strongWind:boolean;snowOrRain:boolean;snowfall:boolean;rain:boolean}; sourceAvailable?:boolean };
function WeatherWidget(){
 const [refresh,setRefresh]=useState(0);
 const r=useResource<WeatherData>('weather?refresh='+refresh);
 if(r.loading)return <Card title="Погода · ХОРОШОВО-1" extra={<Button size="small" onClick={()=>setRefresh(v=>v+1)}>Обновить</Button>}><Spin size="small"/></Card>;
 if(r.error)return <Card title="Погода · ХОРОШОВО-1" extra={<Button size="small" onClick={()=>setRefresh(v=>v+1)}>Повторить</Button>}><Alert type="info" showIcon message="Прогноз недоступен" description={r.error}/></Card>;
 const w=r.data!;
 if(w.sourceAvailable===false&&w.daily.length===0)return <Card title="Погода · ХОРОШОВО-1" extra={<Button size="small" onClick={()=>setRefresh(v=>v+1)}>Повторить</Button>}><div className="public-channel-empty"><strong>Прогноз временно недоступен</strong><Text>Сервис не вернул свежие данные. Непроверенные или примерные значения не подставляются.</Text></div></Card>;
 return <Card title="Погода · ХОРОШОВО-1" size="small" extra={<Button size="small" onClick={()=>setRefresh(v=>v+1)}>Обновить</Button>}>
  {w.sourceAvailable===false&&<Alert type="info" showIcon message="Показываем последний доступный прогноз; данные могут быть устаревшими." style={{marginBottom:12}}/>}
  <Row gutter={12}><Col><Statistic title="Сейчас" value={w.current.temperatureC} suffix="°C"/></Col><Col><Statistic title="Ветер" value={w.current.windSpeedKmh} suffix="км/ч"/></Col><Col><Statistic title="Осадки" value={w.current.precipitationMm} suffix="мм"/></Col></Row>
  <Space wrap style={{marginTop:10}}>{w.flags.frost&&<Tag color="gold">Заморозки</Tag>}{w.flags.strongWind&&<Tag color="gold">Сильный ветер</Tag>}{w.flags.snowfall&&<Tag color="gold">Снег</Tag>}{w.flags.rain&&<Tag color="gold">Дождь</Tag>}{!w.flags.frost&&!w.flags.strongWind&&!w.flags.snowOrRain&&<Tag color="gold">Опасных флагов нет</Tag>}</Space>
  <List size="small" dataSource={w.daily} renderItem={d=><List.Item><Space style={{width:'100%',justifyContent:'space-between'}}><Text>{new Date(d.date+'T12:00:00').toLocaleDateString('ru-RU',{weekday:'short',day:'numeric',month:'short'})}</Text><Text>{d.minC}…{d.maxC}°C</Text><Text type="secondary">Ветер {d.maxWindKmh} · осадки {d.precipitationMm} мм</Text></Space></List.Item>}/>
  <Text type="secondary">Источник: Open-Meteo{w.fetchedAt?' · обновлено '+new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(w.fetchedAt))+' (МСК)':''}.</Text>
 </Card>;
}
function CallsPanel({canJoin=true}:{canJoin?:boolean}){
 const [kind,setKind]=useState<'CHAT'|'MEETING'>('CHAT');
 const [meetingId,setMeetingId]=useState('');
 const scheduled=useResource<MeetingView[]>('meetings');
 const [inviteUrl,setInviteUrl]=useState('');
 const [callMode,setCallMode]=useState<'audio'|'video'>('audio');
 const [micOn,setMicOn]=useState(true);
 const [cameraOn,setCameraOn]=useState(false);
 const [connected,setConnected]=useState(false);
 const [busy,setBusy]=useState(false);
 const [serviceStatus,setServiceStatus]=useState<'checking'|'ready'|'not_configured'|'invalid_configuration'|'unavailable'|'connection_failed'>('checking');
 const [serviceMessage,setServiceMessage]=useState('Проверяем доступность медиасервера LiveKit...');
 const [error,setError]=useState('');
 const refreshServiceStatus=useCallback(async()=>{
  setError('');setServiceStatus('checking');setServiceMessage('Проверяем доступность медиасервера LiveKit...');
  try{
   const result=await api<{status?:string;message?:string}>('calls/status');
   const next=['ready','not_configured','invalid_configuration','unavailable'].includes(result.status??'')?result.status as 'ready'|'not_configured'|'invalid_configuration'|'unavailable':'unavailable';
   setServiceStatus(next);setServiceMessage(result.message??'Статус медиасервера получен.');
  }catch(cause){setServiceStatus('unavailable');setServiceMessage(getApiErrorMessage(cause,'Не удалось проверить медиасервер LiveKit.'));}
 },[]);
 useEffect(()=>{if(canJoin)void refreshServiceStatus();},[canJoin,refreshServiceStatus]);
 const [room,setRoom]=useState<Room|null>(null);
 const [roomAdmin,setRoomAdmin]=useState(false);
 const mediaRef=useRef<HTMLDivElement>(null);
 const localPreviewRef=useRef<HTMLMediaElement|null>(null);
 async function connect(){
  if(!canJoin){setError(MEMBER_ACCESS_MESSAGE);return;}
  setBusy(true);setError('');
  let next:Room|null=null;
  try{
   const access=await api<{status?:string;message?:string;serverUrl?:string;token?:string;host?:boolean}>('calls/access',{method:'POST',body:JSON.stringify({kind,channelSlug:'general',...(kind==='MEETING'?{meetingId:meetingId.trim()}:{})})});
   if(access.status==='not_configured'||!access.serverUrl||!access.token)throw new Error(access.message??'LiveKit не настроен на сервере.');
   next=new Room({adaptiveStream:true,dynacast:true});
   next.on(RoomEvent.TrackSubscribed,(track)=>{mediaRef.current?.appendChild(track.attach());});
   next.on(RoomEvent.TrackUnsubscribed,(track)=>track.detach().forEach(element=>element.remove()));
   next.on(RoomEvent.Disconnected,()=>{setConnected(false);setRoom(null);setRoomAdmin(false);if(mediaRef.current)mediaRef.current.replaceChildren();localPreviewRef.current=null;});
   await next.connect(access.serverUrl,access.token);
   await next.localParticipant.setMicrophoneEnabled(true);
   if(callMode==='video'){
    await next.localParticipant.setCameraEnabled(true);
    const localTrack=next.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
    if(localTrack){const element=localTrack.attach();element.classList.add('call-local-preview');mediaRef.current?.appendChild(element);localPreviewRef.current=element;}
   }
   setMicOn(true);setCameraOn(callMode==='video');setRoom(next);setRoomAdmin(access.host===true);setConnected(true);
  }catch(e){
   await next?.disconnect().catch(()=>undefined);
   const media=e as {name?:string;message?:string};
   const detail=media?.name==='NotAllowedError'||media?.name==='PermissionDeniedError'
    ? 'Браузер запретил доступ к микрофону или камере. Разреши доступ для этого сайта в настройках браузера.'
    : media?.name==='NotFoundError'||media?.name==='DevicesNotFoundError'
     ? 'Не найден микрофон или камера. Проверь подключённые устройства.'
     : media?.name==='NotReadableError'||media?.name==='TrackStartError'
      ? 'Микрофон или камера заняты другим приложением. Закрой его и повтори попытку.'
      : /ice|webrtc|websocket|network|connection|timeout/i.test(media?.message??'')
       ? 'Не удалось установить WebRTC-соединение с LiveKit. Проверь интернет-соединение и сетевые ограничения.'
       : getApiErrorMessage(e,'Не удалось подключиться к медиасерверу LiveKit.');
   if(/ice|webrtc|websocket|network|connection|timeout/i.test(media?.message??'')){setServiceStatus('connection_failed');setServiceMessage(detail);}
   setError(detail);
  }finally{setBusy(false);}
 }
 function disconnect(){room?.disconnect();setRoom(null);setRoomAdmin(false);setConnected(false);setMicOn(true);setCameraOn(false);localPreviewRef.current?.remove();localPreviewRef.current=null;if(mediaRef.current)mediaRef.current.replaceChildren();}
 async function toggleMic(){if(!room)return;try{const next=!micOn;await room.localParticipant.setMicrophoneEnabled(next);setMicOn(next);}catch(e){setError(getApiErrorMessage(e,'Не удалось переключить микрофон'));}}
 async function toggleCamera(){if(!room)return;try{const next=!cameraOn;await room.localParticipant.setCameraEnabled(next);setCameraOn(next);if(next){const track=room.localParticipant.getTrackPublication(Track.Source.Camera)?.track;if(track){const element=track.attach();element.classList.add('call-local-preview');mediaRef.current?.appendChild(element);localPreviewRef.current=element;}}else{localPreviewRef.current?.remove();localPreviewRef.current=null;}}catch(e){const media=e as {name?:string};setError(media?.name==='NotAllowedError'?'Браузер запретил доступ к камере. Разреши доступ в настройках сайта.':getApiErrorMessage(e,'Не удалось переключить камеру'));}}
 useEffect(()=>()=>{room?.disconnect();},[room]);
 return <Card title="Аудио- и видеозвонки" size="small"><Space direction="vertical" style={{width:'100%'}}>
  <Space wrap><Button size="small" type={kind==='CHAT'?'primary':'default'} onClick={()=>setKind('CHAT')} disabled={connected}>Общение</Button><Button size="small" type={kind==='MEETING'?'primary':'default'} onClick={()=>setKind('MEETING')} disabled={connected}>Собрание</Button></Space>
  {kind==='MEETING'&&<Select showSearch value={meetingId||undefined} onChange={setMeetingId} placeholder="Выбери запланированное собрание" style={{minWidth:280}} options={(scheduled.data??[]).map(m=>({value:m.id,label:m.title+' · '+new Date(m.startsAt).toLocaleString('ru-RU')}))}/>}
  {kind==='MEETING'&&scheduled.error&&<Text type="secondary">Расписание собраний временно недоступно.</Text>}
  {canJoin?<Space wrap>
   <Button size="small" type={callMode==='audio'?'primary':'default'} disabled={connected||busy} onClick={()=>setCallMode('audio')}>Аудио</Button>
   <Button size="small" type={callMode==='video'?'primary':'default'} disabled={connected||busy} onClick={()=>setCallMode('video')}>Видео</Button>
   <Button type="primary" loading={busy} disabled={connected||serviceStatus!=='ready'||(kind==='MEETING'&&!meetingId.trim())} onClick={()=>void connect()}>Подключиться</Button>
   <Button disabled={!connected} onClick={()=>void toggleMic()}>{micOn?'Выключить микрофон':'Включить микрофон'}</Button>
   <Button disabled={!connected} onClick={()=>void toggleCamera()}>{cameraOn?'Выключить камеру':'Включить камеру'}</Button>
   <Button danger disabled={!connected} onClick={disconnect}>Завершить</Button>
   <Tag color={connected||serviceStatus==='ready'?'gold':'default'}>{connected?'В эфире':busy?'Подключение к медиасерверу...':serviceStatus==='checking'?'Проверяем медиасервер...':serviceStatus==='ready'?'Готово к подключению':serviceStatus==='not_configured'?'Медиасервер не настроен':serviceStatus==='invalid_configuration'?'Ошибка настроек LiveKit':serviceStatus==='connection_failed'?'Не удалось установить WebRTC-соединение':'Медиасервер недоступен'}</Tag>
   {serviceStatus!=='ready'&&!connected&&<Space wrap><Text type="secondary">{serviceMessage}</Text><Button size="small" onClick={()=>void refreshServiceStatus()} disabled={serviceStatus==='checking'}>Проверить снова</Button></Space>}
   {connected&&roomAdmin&&<Tag color="gold">Модератор комнаты</Tag>}
  </Space>:<Alert type="info" showIcon message={MEMBER_ACCESS_MESSAGE}/>}
  <div ref={mediaRef} className="call-media"/>
  {error&&<Alert type="error" showIcon message="Диагностика медиасвязи" description={error}/>}
  <Space wrap><Button onClick={()=>{const url=new URL(import.meta.env.BASE_URL,window.location.origin);url.searchParams.set('section','calls');setInviteUrl(url.toString());void navigator.clipboard?.writeText(url.toString());}}>Скопировать ссылку-приглашение</Button>{inviteUrl&&<Text type="secondary">{inviteUrl}</Text>}</Space>
  <Text type="secondary">Аудио работает без включения камеры; видеорежим запрашивает доступ к камере. Закрытые комнаты доступны только после входа в кабинет и проверки права calls:join. Председатель, правление и администратор подключаются с правами модерации.</Text>
 </Space></Card>;
}

function Overview({session}:{session:Session}) {
 const r=useResource<{
  plotStats?:{total:number;withRights:number;withoutRights:number};
  meetings?:Array<{id:string;title:string;startsAt:string}>;
  content?:{announcements?:{items?:Array<{id?:string;title:string;body:string;publishedAt?:string}>}};
 }>('public/landing');
 const stats=r.data?.plotStats;
 const meetings=r.data?.meetings??[];
 const announcements=r.data?.content?.announcements?.items??[];
 const meetingDate=(value:string)=>{const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Moscow'}).format(date):'Дата уточняется';};
 return <>
  <Title level={2} className="portal-page-title">Добро пожаловать в СПК «ХОРОШОВО-1»</Title>
  <Paragraph className="portal-muted">Официальный портал кооператива · новости, документы, календарь и сервисы садоводов</Paragraph>
  {r.error&&<Alert type="warning" showIcon message="Не удалось загрузить актуальную сводку" description={r.error} style={{marginBottom:16}}/>}
  <Row gutter={[16,16]} className="overview-stat-grid">
   {[['Участков в реестре',stats?.total],['С подтверждёнными правами',stats?.withRights],['Требуют проверки прав',stats?.withoutRights],['Ближайшие собрания',meetings.length]].map(([label,value])=><Col xs={12} md={6} key={String(label)}><Card className="portal-stat-card"><Statistic title={String(label)} value={r.loading?'—':value??'—'}/></Card></Col>)}
  </Row>
  <Row gutter={[16,16]} style={{marginTop:16}}>
   <Col xs={24} xl={12}><Card className="overview-content-card" title="Ближайшие собрания"><List loading={r.loading} dataSource={meetings.slice(0,5)} locale={{emptyText:'Опубликованных собраний пока нет'}} renderItem={item=><List.Item><List.Item.Meta title={item.title} description={meetingDate(item.startsAt)}/></List.Item>}/></Card></Col>
   <Col xs={24} xl={12}><Card className="overview-content-card" title="Последние объявления"><List loading={r.loading} dataSource={announcements.slice(0,5)} locale={{emptyText:'Новых объявлений пока нет'}} renderItem={item=><List.Item><List.Item.Meta title={item.title} description={<><span>{item.body}</span>{item.publishedAt&&<div className="portal-muted">{item.publishedAt}</div>}</>}/></List.Item>}/></Card></Col>
  </Row>
  <Row gutter={[16,16]} style={{marginTop:16}}><Col xs={24} xl={12}><WeatherWidget/></Col><Col xs={24} xl={12}><CallsPanel canJoin={session.permissions.includes('calls:join')}/></Col></Row>
  <Card style={{marginTop:16}} title="Реквизиты кооператива"><Paragraph>{SPK_REQUISITES.fullName}</Paragraph><Paragraph>ИНН {SPK_REQUISITES.inn} · КПП {SPK_REQUISITES.kpp} · ОГРН {SPK_REQUISITES.ogrn}</Paragraph><Paragraph>Кадастровый номер массива: {SPK_REQUISITES.parentMassifCadastral}</Paragraph><Text type="secondary">Статусы участков отображаются по подтверждённым сведениям реестра. Неустановленные права не приравниваются к отсутствию правообладателя.</Text></Card>
 </>;
}
type Appeal = { id:string; subject:string; recipient:'CHAIRMAN'|'BOARD'; status:string; createdAt:string; entries:Array<{id:string;authorId:string;body:string;createdAt:string}> };
function AppealsPage({session}:{session:Session}) {
 const [recipient,setRecipient]=useState<'CHAIRMAN'|'BOARD'>('CHAIRMAN'); const [consentAccepted,setConsentAccepted]=useState(false);
 const [subject,setSubject]=useState(''); const [message,setMessage]=useState('');
 const [refresh,setRefresh]=useState(0); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 const own=useResource<Appeal[]>('appeals/mine?refresh='+refresh);
 const staff=useResource<Appeal[]>('appeals/inbox?refresh='+refresh);
 const canManage=hasPermission(session.assignedRoles,'tickets:manage');
 async function submit(){setBusy(true);setError('');try{await api('appeals',{method:'POST',body:JSON.stringify({recipient,subject,body:message,consentAccepted})});setSubject('');setMessage('');setConsentAccepted(false);setRefresh(v=>v+1);}catch(e){setError(e instanceof Error?e.message:'Не удалось отправить обращение');}finally{setBusy(false);}}
 async function answer(id:string){const value=window.prompt('Текст ответа');if(!value?.trim())return;try{await api('appeals/'+id+'/replies',{method:'POST',body:JSON.stringify({body:value})});setRefresh(v=>v+1);}catch(e){setError(e instanceof Error?e.message:'Не удалось отправить ответ');}}
 async function changeStatus(id:string,status:'OPEN'|'IN_PROGRESS'|'ANSWERED'|'CLOSED'){const comment=window.prompt('Комментарий к изменению статуса (необязательно)')??'';try{await api('appeals/'+id+'/status',{method:'PATCH',body:JSON.stringify({status})});if(comment.trim())await api('appeals/'+id+'/replies',{method:'POST',body:JSON.stringify({body:'Комментарий к статусу: '+comment.trim()})});setRefresh(v=>v+1);}catch(e){setError(e instanceof Error?e.message:'Не удалось изменить статус обращения');}}
 return <><Title level={2}>Обращения председателю и в правление</Title>
 {hasPermission(session.assignedRoles,'tickets:create_own')&&<Card title="Новое обращение" style={{marginBottom:16}}><Space direction="vertical" style={{width:'100%'}}>
 <Space><Button type={recipient==='CHAIRMAN'?'primary':'default'} onClick={()=>setRecipient('CHAIRMAN')}>Председателю</Button><Button type={recipient==='BOARD'?'primary':'default'} onClick={()=>setRecipient('BOARD')}>В правление</Button></Space>
 <Input value={subject} onChange={e=>setSubject(e.target.value)} maxLength={180} placeholder="Тема обращения"/>
 <Input.TextArea value={message} onChange={e=>setMessage(e.target.value)} rows={4} maxLength={20000} placeholder="Текст обращения"/>
 <Checkbox checked={consentAccepted} onChange={e=>setConsentAccepted(e.target.checked)}>Согласен(на) на обработку персональных данных согласно <a href="./personal-data-policy.html" target="_blank" rel="noreferrer">Политике</a>.</Checkbox><Button type="primary" loading={busy} disabled={!subject.trim()||!message.trim()||!consentAccepted} onClick={submit}>Отправить обращение</Button></Space></Card>}
 {error&&<Alert type="error" message={error} style={{marginBottom:12}}/>}
 <Card title="Мои обращения"><RecordTools rows={own.data??[]} fileName="appeals" statusField="status">{filtered=><List loading={own.loading} dataSource={filtered} locale={{emptyText:'Обращений пока нет'}} renderItem={item=><List.Item><List.Item.Meta title={item.subject} description={<>{<Tag>{item.recipient==='CHAIRMAN'?'Председатель':'Правление'}</Tag>}<Tag>{item.status}</Tag>{item.entries.map(entry=><Paragraph key={entry.id}>{entry.body}</Paragraph>)}</>}/></List.Item>}/>}</RecordTools></Card>
 {canManage&&<Card title="Входящие обращения для обработки" style={{marginTop:16}}><RecordTools rows={staff.data??[]} fileName="appeals-inbox" statusField="status">{filtered=><List loading={staff.loading} dataSource={filtered} locale={{emptyText:'Нет доступных входящих обращений'}} renderItem={item=><List.Item actions={[<Button key="reply" onClick={()=>answer(item.id)}>Ответить</Button>,<Select key="status" size="small" value={item.status} style={{minWidth:150}} onChange={(value:string)=>void changeStatus(item.id,value as 'OPEN'|'IN_PROGRESS'|'ANSWERED'|'CLOSED')} options={[{value:'OPEN',label:'Открыто'},{value:'IN_PROGRESS',label:'В работе'},{value:'ANSWERED',label:'Дан ответ'},{value:'CLOSED',label:'Закрыто'}]}/>]}><List.Item.Meta title={item.subject} description={<><Tag>{item.recipient==='CHAIRMAN'?'Председатель':'Правление'}</Tag><Tag>{item.status}</Tag>{item.entries.map(entry=><Paragraph key={entry.id}>{entry.body}</Paragraph>)}</>}/></List.Item>}/>}</RecordTools></Card>}
 </>;
}

function Plots({session}:{session:Session}){
 const [refresh,setRefresh]=useState(0);const [query,setQuery]=useState('');const [status,setStatus]=useState('ALL');const [line,setLine]=useState('ALL');const [editing,setEditing]=useState<Plot|null>(null);const [transferring,setTransferring]=useState<Plot|null>(null);const [confirmingOwner,setConfirmingOwner]=useState<Plot|null>(null);const [applicationPlot,setApplicationPlot]=useState<string|null>(null);const [applicationText,setApplicationText]=useState('');const [applicationConsent,setApplicationConsent]=useState(false);const [saving,setSaving]=useState(false);const [form]=Form.useForm();const [transferForm]=Form.useForm();const [confirmOwnerForm]=Form.useForm();
 const resource=useResource<Plot[]>('plots?refresh='+refresh);const availableResource=useResource<Array<{plotNumber:string;lineName?:string|null;areaSqm?:string|number|null;distributionStage:string}>>('plots/available?refresh='+refresh);const rows=resource.data??[];
 const canManage=hasPermission(session.assignedRoles,'plots:write');
 const lines=Array.from(new Set(rows.map(x=>x.lineName).filter((x):x is string=>!!x))).sort((a,b)=>a.localeCompare(b,'ru'));
 const filtered=rows.filter(x=>(!query||[x.plotNumber,x.lineName,x.cadastralNumber].some(v=>String(v??'').toLowerCase().includes(query.toLowerCase())))&&(status==='ALL'||x.status===status)&&(line==='ALL'||x.lineName===line));
 const statusLabels:Record<string,string>={OCCUPIED_MEMBER:'Член СПК',OCCUPIED_NON_MEMBER:'Правообладатель без членства',UNASSIGNED:'Без правообладателя',COMMON_LAND:'Общее пользование',DISPUTED:'Спорный',UNVERIFIED:'Не проверен',AVAILABLE:'Свободен',ASSIGNED:'Закреплён',RESERVED:'Резерв',INACTIVE:'Неактивен'};
 function edit(plot:Plot){setEditing(plot);form.setFieldsValue({lineName:plot.lineName,areaSqm:plot.areaSqm,cadastralNumber:plot.cadastralNumber,powerAccount:plot.powerAccount,directPowerContract:plot.directPowerContract,boardNote:plot.boardNote});}
 async function save(){try{const values=await form.validateFields();setSaving(true);await api('plots/'+encodeURIComponent(editing!.plotNumber),{method:'PATCH',body:JSON.stringify(values)});setEditing(null);setRefresh(v=>v+1);}catch(error){if(!(error&&typeof error==='object'&&'errorFields'in error))Modal.error({title:'Не удалось сохранить участок',content:error instanceof Error?error.message:'Проверь данные'});}finally{setSaving(false);}}
 async function submitAllocation(){try{if(!applicationText.trim()||!applicationConsent)throw new Error('Заполни заявление и отметь согласие на обработку ПДн.');setSaving(true);await api('plots/'+encodeURIComponent(applicationPlot! )+'/allocation-application',{method:'POST',body:JSON.stringify({body:applicationText,consentAccepted:applicationConsent})});Modal.success({title:'Заявка подана',content:'Правление получило заявление на участок №'+applicationPlot+'.'});setApplicationPlot(null);setApplicationText('');setApplicationConsent(false);setRefresh(v=>v+1);}catch(error){Modal.error({title:'Не удалось подать заявление',content:error instanceof Error?error.message:'Ошибка отправки'});}finally{setSaving(false);}}
 async function transfer(){try{const values=await transferForm.validateFields();setSaving(true);await api('plots/'+encodeURIComponent(transferring!.plotNumber)+'/transfer',{method:'POST',body:JSON.stringify(values)});Modal.success({title:'Участок передан',content:'Участок №'+transferring!.plotNumber+' закреплён за правообладателем.'});setTransferring(null);transferForm.resetFields();setRefresh(v=>v+1);}catch(error){if(!(error&&typeof error==='object'&&'errorFields'in error))Modal.error({title:'Не удалось передать участок',content:error instanceof Error?error.message:'Проверь ФИО, телефон, решение и согласие на обработку ПДн'});}finally{setSaving(false);}}
 async function confirmExistingOwner(){try{const values=await confirmOwnerForm.validateFields();setSaving(true);await api('plots/'+encodeURIComponent(confirmingOwner!.plotNumber)+'/confirm-owner',{method:'POST',body:JSON.stringify(values)});Modal.success({title:'Правообладатель подтверждён',content:'Учётная запись связана с участком №'+confirmingOwner!.plotNumber+' по указанному решению правления.'});setConfirmingOwner(null);confirmOwnerForm.resetFields();setRefresh(v=>v+1);}catch(error){if(!(error&&typeof error==='object'&&'errorFields'in error))Modal.error({title:'Не удалось подтвердить правообладателя',content:error instanceof Error?error.message:'Проверь регистрацию, согласие и реквизиты решения правления'});}finally{setSaving(false);}}
 async function generate(){try{const result=await api<{created:number}>('plots/generate-grid',{method:'POST'});Modal.success({title:'Сетка участков обработана',content:'Создано новых карточек: '+result.created});setRefresh(v=>v+1);}catch(error){Modal.error({title:'Не удалось создать сетку',content:error instanceof Error?error.message:'Ошибка сервера'});}}
 async function importCsv(event:{target:{files:FileList|null;value:string}}){const file=event.target.files?.[0];if(!file)return;try{let payload:{csvText?:string;rows?:Record<string,unknown>[]};if(file.name.toLowerCase().endsWith('.xlsx')){const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await file.arrayBuffer());const sheet=workbook.worksheets[0];if(!sheet)throw new Error('В книге нет листа с реестром');const headers=(sheet.getRow(1).values as unknown[]).slice(1).map(value=>String(value??'').trim());const rows:Record<string,unknown>[]=[];sheet.eachRow((row,rowNumber)=>{if(rowNumber===1)return;const values=(row.values as unknown[]).slice(1);if(values.every(value=>value===null||value===undefined||String(value).trim()===''))return;rows.push(Object.fromEntries(headers.map((key,index)=>[key,values[index]??''])));});payload={rows};}else{payload={csvText:await file.text()};}const preview=await api<{new:unknown[];updated:unknown[];errors:unknown[]}>('plots/import/preview',{method:'POST',body:JSON.stringify(payload)});if(preview.errors.length){const details=(preview.errors as Array<{row:number;plotNumber:string;error:string}>).slice(0,5).map(item=>'Строка '+item.row+', участок №'+item.plotNumber+': '+item.error).join('\n');Modal.error({title:'Ошибки в импортируемом файле',content:'Строк с ошибками: '+preview.errors.length+'.\n'+details});return;}Modal.confirm({title:'Предпросмотр импорта',content:'Новых карточек: '+preview.new.length+'. Обновляемых карточек: '+preview.updated.length+'. Продолжить?',okText:'Импортировать',cancelText:'Отмена',onOk:async()=>{const result=await api<{created:number;updated:number;linked:number}>('plots/import',{method:'POST',body:JSON.stringify(payload)});Modal.success({title:'Импорт завершён',content:'Новых: '+result.created+'; обновлено: '+result.updated+'; привязано учётных записей: '+result.linked});setRefresh(v=>v+1);}});}catch(error){Modal.error({title:'Не удалось импортировать CSV',content:error instanceof Error?error.message:'Ошибка файла'});}finally{event.target.value='';}}
 async function downloadXlsxTemplate(){const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet('Реестр участков');sheet.addRow(['plot_number','line_name','area_sqm','cadastral_number','status','owner_phone','owner_full_name','direct_power_contract','power_account','membership_date','note']);sheet.addRow(['1','','','','UNASSIGNED','','','','','','']);const bytes=await workbook.xlsx.writeBuffer();const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download='spk-plot-registry-template.xlsx';a.click();URL.revokeObjectURL(url);}
 async function exportXlsx(){const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet('Реестр участков');sheet.addRow(['plot_number','line_name','area_sqm','cadastral_number','status','owner_phone','owner_full_name','direct_power_contract','power_account','membership_date']);filtered.forEach(p=>sheet.addRow([p.plotNumber,p.lineName,p.areaSqm,p.cadastralNumber,p.status,p.owner?.phone??p.ownerPhone,p.owner?.fullName??p.ownerFullName,p.directPowerContract,p.powerAccount,p.membershipDate]));sheet.getRow(1).font={bold:true};const bytes=await workbook.xlsx.writeBuffer();const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download='spk-plot-registry.xlsx';a.click();URL.revokeObjectURL(url);}
 function downloadTemplate(){const csv='plot_number,line_name,area_sqm,cadastral_number,status,owner_phone,owner_full_name,direct_power_contract,power_account,membership_date,note\\r\\n1,,,,UNASSIGNED,,,,,,';const url=URL.createObjectURL(new Blob(['\\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='spk-plot-registry-template.csv';a.click();URL.revokeObjectURL(url);}
 function exportCsv(){const headers=['plot_number','line_name','area_sqm','cadastral_number','status','owner_phone','owner_full_name','direct_power_contract','power_account','membership_date','note'];const escape=(value:unknown)=>'"'+String(value??'').replace(/"/g,'""')+'"';const csv=[headers.join(','),...filtered.map(p=>[p.plotNumber,p.lineName,p.areaSqm,p.cadastralNumber,p.status,p.owner?.phone??p.ownerPhone,p.owner?.fullName??p.ownerFullName,p.directPowerContract,p.powerAccount,p.membershipDate,p.boardNote].map(escape).join(','))].join('\r\n');const url=URL.createObjectURL(new Blob(['\\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='spk-plot-registry.csv';a.click();URL.revokeObjectURL(url);}
 return <Space direction="vertical" size="middle" style={{width:'100%'}}>
  <Title level={2}>Реестр участков</Title>
  <Row gutter={12}><Col xs={8}><Statistic title="Всего в реестре" value={rows.length}/></Col><Col xs={8}><Statistic title="С правообладателем" value={rows.filter(x=>!!(x.ownerUserId||x.ownerFullName||x.owner?.fullName||x.ownerPhone)).length}/></Col><Col xs={8}><Statistic title="Без правообладателя" value={rows.filter(x=>!(x.ownerUserId||x.ownerFullName||x.owner?.fullName||x.ownerPhone)).length}/></Col></Row>
  {!canManage&&availableResource.data&&availableResource.data.length>0&&<Card title="Свободные участки под распределение"><Text type="secondary">Подай заявление на рассмотрение правления. Передача оформляется отдельным решением и протоколом.</Text><List dataSource={availableResource.data} renderItem={item=><List.Item actions={[<Button key="apply" onClick={()=>{setApplicationPlot(item.plotNumber);setApplicationText('');setApplicationConsent(false);}}>Подать заявление</Button>]}><List.Item.Meta title={'Участок №'+item.plotNumber} description={[item.lineName,item.areaSqm?String(item.areaSqm)+' м²':null,item.distributionStage==='APPLICATION_SUBMITTED'?'Есть заявка':item.distributionStage==='BOARD_REVIEW'?'На рассмотрении':'Свободен'].filter(Boolean).join(' · ')}/></List.Item>}/></Card>}
  <Space wrap><Input.Search allowClear placeholder="Номер, линия или кадастр" onChange={e=>setQuery(e.target.value)} style={{width:240}}/><Select value={status} onChange={setStatus} style={{width:210}} options={[{value:'ALL',label:'Все статусы'},...Object.entries(statusLabels).map(([value,label])=>({value,label}))]}/><Select value={line} onChange={setLine} style={{width:180}} options={[{value:'ALL',label:'Все линии'},...lines.map(value=>({value,label:value}))]}/><Button onClick={()=>setRefresh(v=>v+1)}>Обновить</Button><Button onClick={exportCsv}>Экспорт CSV</Button><Button onClick={()=>void exportXlsx()}>Экспорт XLSX</Button><Button onClick={()=>window.print()}>Печать выписки</Button>{canManage&&<><Button onClick={downloadTemplate}>Шаблон CSV</Button><Button onClick={()=>void downloadXlsxTemplate()}>Шаблон XLSX</Button><label className="ant-btn"><input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style={{display:'none'}} onChange={event=>void importCsv(event)}/>Импорт CSV / XLSX</label><Button type="primary" onClick={()=>void generate()}>Создать сетку 1–283</Button></>}</Space>
  {resource.error&&<Alert type="error" showIcon message={resource.error}/>}
  <Table className="plot-registry-table" rowKey="id" loading={resource.loading} dataSource={filtered} pagination={{pageSize:20}} scroll={{x:1000}} columns={[{title:'№',dataIndex:'plotNumber',sorter:(a,b)=>Number(a.plotNumber)-Number(b.plotNumber)},{title:'Линия / улица',dataIndex:'lineName'},{title:'Площадь, м²',dataIndex:'areaSqm'},{title:'Статус',dataIndex:'status',render:(v:string)=><Tag color={v==='UNASSIGNED'?'gold':v==='DISPUTED'?'gold':'gold'}>{statusLabels[v]??v}</Tag>},{title:'Правообладатель',render:(_,p)=>(p.owner?.fullName??p.ownerFullName??(p.ownerUserId?'Привязанная учётная запись':'—'))},{title:'Кадастровый номер',dataIndex:'cadastralNumber',render:(v:string|null)=>v??'—'},...(canManage?[{title:'Действия',render:(_:unknown,p:Plot)=><Space><Button size="small" onClick={()=>edit(p)}>Изменить</Button>{p.status==='UNASSIGNED'&&<Button size="small" type="primary" onClick={()=>{setTransferring(p);transferForm.resetFields();}}>Передать</Button>}{!p.ownerUserId&&p.ownerFullName&&p.ownerPhone&&(p.status==='OCCUPIED_MEMBER'||p.status==='OCCUPIED_NON_MEMBER')&&<Button size="small" onClick={()=>{setConfirmingOwner(p);confirmOwnerForm.resetFields();}}>Подтвердить правообладателя</Button>}</Space>}]:[])]}/>
  <Modal open={!!applicationPlot} title={'Заявление на свободный участок №'+(applicationPlot??'')} onCancel={()=>setApplicationPlot(null)} onOk={()=>void submitAllocation()} confirmLoading={saving}><Input.TextArea rows={5} value={applicationText} onChange={e=>setApplicationText(e.target.value)} placeholder="Укажи ФИО, контактный телефон и основания заявления."/><Checkbox checked={applicationConsent} onChange={e=>setApplicationConsent(e.target.checked)} style={{marginTop:12}}>Согласен(на) на обработку персональных данных согласно <a href="./personal-data-policy.html" target="_blank" rel="noreferrer">Политике</a>.</Checkbox></Modal>
  <Modal open={!!transferring} title={'Передача свободного участка №'+(transferring?.plotNumber??'')} onCancel={()=>setTransferring(null)} onOk={()=>void transfer()} confirmLoading={saving} destroyOnClose>
   <Form form={transferForm} layout="vertical">
    <Form.Item name="fullName" label="ФИО правообладателя" rules={[{required:true,message:'Укажи ФИО'}]}><Input/></Form.Item>
    <Form.Item name="phone" label="Телефон правообладателя" rules={[{required:true,pattern:/^\+[1-9]\d{7,14}$/,message:'Телефон в международном формате'}]}><Input placeholder="+7…"/></Form.Item>
    <Form.Item name="decisionDate" label="Дата решения / протокола" rules={[{required:true,message:'Укажи дату'}]}><Input type="date"/></Form.Item>
    <Form.Item name="protocolRef" label="Номер решения / протокола" rules={[{required:true,message:'Укажи номер протокола'}]}><Input/></Form.Item>
    <Form.Item name="status" label="Статус" initialValue="OCCUPIED_MEMBER" rules={[{required:true}]}><Select options={[{value:'OCCUPIED_MEMBER',label:'Член СПК'},{value:'OCCUPIED_NON_MEMBER',label:'Правообладатель без членства'}]}/></Form.Item>
    <Form.Item name="consentAccepted" valuePropName="checked" rules={[{validator:(_,value)=>value===true?Promise.resolve():Promise.reject(new Error('Необходимо согласие'))}]}><Checkbox>Получено согласие правообладателя на обработку ПДн согласно <a href="./personal-data-policy.html" target="_blank" rel="noreferrer">Политике</a>.</Checkbox></Form.Item>
   </Form>
  </Modal>
  <Modal open={!!confirmingOwner} title={'Подтверждение правообладателя участка №'+(confirmingOwner?.plotNumber??'')} onCancel={()=>setConfirmingOwner(null)} onOk={()=>void confirmExistingOwner()} confirmLoading={saving} destroyOnClose>
   <Space direction="vertical" style={{width:'100%'}}>
    <Text>ФИО: {confirmingOwner?.ownerFullName??'—'}</Text>
    <Text>Телефон: {confirmingOwner?.ownerPhone??'—'}</Text>
    <Text type="secondary">Правообладатель должен самостоятельно зарегистрироваться и принять Политику обработки ПДн. Подтверждение создаёт запись о праве на основании решения правления.</Text>
    <Form form={confirmOwnerForm} layout="vertical">
     <Form.Item name="decisionDate" label="Дата решения / протокола" rules={[{required:true,message:'Укажи дату'}]}><Input type="date"/></Form.Item>
     <Form.Item name="protocolRef" label="Номер решения / протокола" rules={[{required:true,message:'Укажи номер протокола'}]}><Input/></Form.Item>
    </Form>
   </Space>
  </Modal>
  <Modal open={!!editing} title={'Участок №'+(editing?.plotNumber??'')} onCancel={()=>setEditing(null)} onOk={()=>void save()} confirmLoading={saving} destroyOnClose width={680}>
   <Space direction="vertical" style={{width:'100%'}}>
    <Text type="secondary">Здесь редактируются только технические сведения. Правообладатель, членство и статус подтверждаются отдельной процедурой по документам и решению правления.</Text>
    <Form form={form} layout="vertical"><Row gutter={12}>
     <Col span={12}><Form.Item name="lineName" label="Линия / улица"><Input/></Form.Item></Col>
     <Col span={12}><Form.Item name="areaSqm" label="Площадь, м²"><InputNumber min={0} precision={2} style={{width:'100%'}}/></Form.Item></Col>
     <Col span={12}><Form.Item name="cadastralNumber" label="Кадастровый номер"><Input placeholder="50:34:0010510:123"/></Form.Item></Col>
     <Col span={12}><Form.Item name="powerAccount" label="Лицевой счёт электроэнергии"><Input/></Form.Item></Col>
     <Col span={24}><Form.Item name="directPowerContract" label="Договор электроэнергии"><Select options={[{value:true,label:'Прямой договор с Мосэнергосбытом'},{value:false,label:'Без прямого договора'}]}/></Form.Item></Col>
     <Col span={24}><Form.Item name="boardNote" label="Примечание правления"><Input.TextArea rows={3}/></Form.Item></Col>
    </Row></Form>
   </Space>
  </Modal>
 </Space>;
}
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
function ChatPage({session}:{session:Session}){
 const canWrite=session.permissions.includes('chat:write' as Permission);
 const [body,setBody]=useState('');const [refresh,setRefresh]=useState(0);const [sending,setSending]=useState(false);const [sendError,setSendError]=useState('');
 const r=useResource<MessageItem[]>('chat/general/messages?refresh='+refresh);
 useEffect(()=>{
  const tick=()=>{if(document.visibilityState==='visible')setRefresh(v=>v+1);};
  const timer=window.setInterval(tick,12000);
  window.addEventListener('focus',tick);
  document.addEventListener('visibilitychange',tick);
  return()=>{window.clearInterval(timer);window.removeEventListener('focus',tick);document.removeEventListener('visibilitychange',tick);};
 },[]);
 async function send(){const message=body.trim();if(!canWrite||!message||sending)return;setSending(true);setSendError('');try{await api('chat/general/messages',{method:'POST',body:JSON.stringify({body:message})});setBody('');setRefresh(v=>v+1);}catch(e){setSendError(getApiErrorMessage(e,'Не удалось отправить сообщение'));}finally{setSending(false);}}
 return <><Space align="center" wrap style={{width:'100%',justifyContent:'space-between'}}><Title level={2}>Чат кооператива</Title><Button onClick={()=>setRefresh(v=>v+1)} loading={r.loading}>Обновить</Button></Space><Card><List dataSource={r.data??[]} loading={r.loading} locale={{emptyText:'Сообщений пока нет'}} renderItem={m=><List.Item><List.Item.Meta title={m.author?.fullName??'Участник'} description={m.body}/><Text type="secondary">{new Date(m.createdAt).toLocaleString('ru-RU')}</Text></List.Item>}/>{canWrite?<Space.Compact style={{width:'100%',marginTop:16}}><Input value={body} onChange={e=>setBody(e.target.value)} onPressEnter={()=>void send()} placeholder="Написать сообщение" maxLength={10000}/><Button type="primary" loading={sending} onClick={()=>void send()} disabled={!body.trim()||sending}>Отправить</Button></Space.Compact>:<Alert type="info" showIcon message={MEMBER_ACCESS_MESSAGE} style={{marginTop:16}}/>}{r.error&&<Alert type="warning" message="Не удалось обновить чат" description={getApiErrorMessage(new Error(r.error))} style={{marginTop:12}}/>}{sendError&&<Alert type="error" message="Сообщение не отправлено" description={sendError} style={{marginTop:12}}/>}<Text type="secondary">Новые сообщения проверяются автоматически, пока вкладка открыта.</Text></Card></>;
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
 return <><Title level={2}>Общие собрания и голосования</Title>{canManage&&<Card title={editingId?'Редактирование собрания':'Создание собрания'} style={{marginBottom:16}}><Space direction="vertical" style={{width:'100%'}}><Input value={meetingTitle} onChange={e=>setMeetingTitle(e.target.value)} placeholder="Название собрания"/><Select value={meetingForm} onChange={setMeetingForm} options={[{value:'IN_PERSON',label:'Очное'},{value:'HYBRID',label:'Очно-заочное'},{value:'ABSENTEE',label:'Заочное'}]} style={{width:'100%'}}/><Row gutter={12}><Col xs={24} md={12}><Text>Начало</Text><Input type="datetime-local" value={startsAt} onChange={e=>setStartsAt(e.target.value)}/></Col><Col xs={24} md={12}><Text>Окончание</Text><Input type="datetime-local" value={endsAt} onChange={e=>setEndsAt(e.target.value)}/></Col></Row><Input.TextArea rows={4} value={agendaText} onChange={e=>setAgendaText(e.target.value)} placeholder="Вопросы повестки — каждый с новой строки"/>{formError&&<Alert type="error" message={formError}/>}<Space><Button type="primary" onClick={()=>void saveMeeting()}>{editingId?'Сохранить изменения':'Создать собрание'}</Button>{editingId&&<Button onClick={resetMeetingForm}>Отмена</Button>}</Space><Text type="secondary">Изменение повестки после первого поданного голоса запрещено.</Text></Space></Card>}<div style={{marginBottom:16}}><CallsPanel canJoin={session.permissions.includes('calls:join')}/></div><Alert type="info" showIcon message="Проверка права голоса выполняется сервером" description="Сервер проверяет снимок допуска, активное членство и погашение вступительных обязательств. Повторный голос по одному пункту отклоняется базой данных." style={{marginBottom:16}}/>{voteError&&<Alert type="error" message={voteError} style={{marginBottom:12}}/>}{r.loading?<Spin/>:r.error?<Alert type="warning" showIcon message="Список собраний недоступен" description={r.error}/>:r.data?.length?<><RecordTools rows={r.data??[]} fileName="meetings" statusField="form">{filtered=>filtered.map(meeting=><Card key={meeting.id} title={meeting.title} extra={canManage?<Button size="small" onClick={()=>editMeeting(meeting)}>Изменить</Button>:null} style={{marginBottom:14}}><Text type="secondary">{new Date(meeting.startsAt).toLocaleString('ru-RU')} – {new Date(meeting.endsAt).toLocaleString('ru-RU')} · {meeting.form}</Text><p>Допущено к голосованию: {meeting.eligibleVoters}</p>{meeting.agendaItems.length?meeting.agendaItems.map(item=><Card key={item.id} size="small" type="inner" title={item.orderNo+'. '+item.question} style={{marginTop:10}}><Space wrap><Tag color="gold">За: {item.counts.FOR}</Tag><Tag color="gold">Против: {item.counts.AGAINST}</Tag><Tag>Воздержались: {item.counts.ABSTAIN}</Tag><Tag color={item.quorumReached?'gold':'default'}>{item.quorumReached?'Кворум достигнут':'Кворум не достигнут'}</Tag></Space><p>Подано голосов: {item.total}</p>{item.hasVoted?<Tag color="gold">Твой голос уже учтён</Tag>:canVote?<Space wrap>{(['FOR','AGAINST','ABSTAIN'] as const).map(choice=><Button key={choice} onClick={()=>void cast(meeting.id,item.id,choice)}>{choice==='FOR'?'За':choice==='AGAINST'?'Против':'Воздержался'}</Button>)}</Space>:<Text type="secondary">У текущей роли нет права голосования.</Text>}</Card>):<Empty description="Повестка пока не опубликована"/>}</Card>)}</RecordTools></>:<Empty description="Собрания не опубликованы"/>}</>;
}
type AuditEntry = {id:string;actorId:string|null;action:string;entity:string;entityId:string|null;metaJson:unknown;createdAt:string;actor?:{fullName:string}|null};
function AuditLogPage(){
 const r=useResource<AuditEntry[]>('audit?take=200');
 return <><Title level={2}>Кабинет ревизионной комиссии · Неизменяемый журнал аудита</Title><Alert type="info" showIcon message="Журнал доступен только для чтения. Изменение и удаление записей не предусмотрены." style={{marginBottom:16}}/>{r.loading?<Spin/>:r.error?<Alert type="warning" message="Журнал аудита недоступен" description={r.error}/>:<Card title="Последние операции"><RecordTools rows={r.data??[]} fileName="audit-log" statusField="action">{filtered=><List dataSource={filtered} locale={{emptyText:'Записей пока нет'}} renderItem={entry=><List.Item><List.Item.Meta title={entry.action+' · '+entry.entity} description={<><Text>{entry.actor?.fullName??entry.actorId??'Системная операция'}</Text><br/><Text type="secondary">{new Date(entry.createdAt).toLocaleString('ru-RU')} · {entry.entityId??'без ID сущности'}</Text></>}/></List.Item>}/>}</RecordTools></Card>}</>;
}
function Documents({session}:{session:Session}){ return <DocumentCenter roles={session.assignedRoles}/>; }
type ManagementData = {
 plots:Array<{id:string;plotNumber:string;status:string;lineName?:string|null;tenures?:Array<{userId:string;rightKind:string}>}>;
 memberships:Array<{id:string;status:string;joinedAt:string;protocolRef?:string|null;user?:{id:string;fullName:string}}>;
 charges:Array<{id:string;category:string;periodYm:string;principalRub:string|number;dueDate:string;plot?:{plotNumber:string}}>;
 events:Array<{id:string;title:string;startsAt:string}>;
 recentAudit:Array<{id:string;action:string;entity:string;createdAt:string}>;
};
function ManagementCabinet({title,path}:{title:string;path:string}) {
 const [refresh,setRefresh]=useState(0);
 const r=useResource<ManagementData>(path+'?refresh='+refresh);
 const open=(key:NavKey)=>window.dispatchEvent(new CustomEvent('spk:navigate',{detail:key}));
 if(r.loading)return <Spin size="large"/>;
 if(r.error)return <Alert type="error" showIcon message="Не удалось загрузить кабинет" description={r.error}/>;
 const d=r.data;if(!d)return <Empty description="Нет данных"/>;
 return <Space direction="vertical" size="large" style={{width:'100%'}}>
  <Space wrap style={{width:'100%',justifyContent:'space-between'}}><Title level={2}>{title}</Title><Button onClick={()=>setRefresh(v=>v+1)}>Обновить данные</Button></Space>
  <Card title="Рабочие разделы"><Space wrap><Button onClick={()=>open('plots')}>Реестр участков</Button><Button onClick={()=>open('meetings')}>Собрания и голосования</Button><Button onClick={()=>open('calendar')}>Календарь и события</Button><Button onClick={()=>open('documents')}>Документы</Button><Button onClick={()=>open('claims')}>Уведомления и претензии</Button><Button onClick={()=>open('appeals')}>Обращения участников</Button><Button onClick={()=>open('chat')}>Чат</Button><Button onClick={()=>open('calls')}>Аудио и видео</Button></Space><Text type="secondary">Рабочие разделы используют серверные API и проверяют полномочия текущей роли.</Text></Card>
  <Row gutter={[16,16]}>
   <Col xs={12} md={6}><Card><Statistic title="Участки в выборке" value={d.plots.length}/></Card></Col>
   <Col xs={12} md={6}><Card><Statistic title="Записи о членстве" value={d.memberships.length}/></Card></Col>
   <Col xs={12} md={6}><Card><Statistic title="Начисления" value={d.charges.length}/></Card></Col>
   <Col xs={12} md={6}><Card><Statistic title="События" value={d.events.length}/></Card></Col>
  </Row>
  <Card title="Участки"><List dataSource={d.plots} locale={{emptyText:'Нет доступных записей'}} renderItem={p=><List.Item><List.Item.Meta title={'Участок № '+p.plotNumber} description={'Статус: '+p.status+' · Правообладателей в текущей выборке: '+(p.tenures?.length??0)}/></List.Item>}/></Card>
  <Card title="Членство"><List dataSource={d.memberships} locale={{emptyText:'Записей пока нет'}} renderItem={m=><List.Item><List.Item.Meta title={m.user?.fullName??m.id} description={m.status+' · '+new Date(m.joinedAt).toLocaleDateString('ru-RU')+' · '+(m.protocolRef??'Основание не указано')}/></List.Item>}/></Card>
  <Card title="Начисления"><List dataSource={d.charges} locale={{emptyText:'Начислений пока нет'}} renderItem={v=><List.Item><List.Item.Meta title={(v.plot?.plotNumber?'Участок № '+v.plot.plotNumber+' · ':'')+v.category+' · '+v.periodYm} description={Number(v.principalRub).toLocaleString('ru-RU')+' ₽ · срок '+new Date(v.dueDate).toLocaleDateString('ru-RU')}/></List.Item>}/></Card>
  <Card title="События"><List dataSource={d.events} locale={{emptyText:'Событий пока нет'}} renderItem={v=><List.Item>{v.title} · {new Date(v.startsAt).toLocaleString('ru-RU')}</List.Item>}/></Card>
  <Card title="Последние действия"><List dataSource={d.recentAudit} locale={{emptyText:'Записей аудита нет'}} renderItem={v=><List.Item>{v.action} · {v.entity} · {new Date(v.createdAt).toLocaleString('ru-RU')}</List.Item>}/></Card>
 </Space>;
}

type CabinetCharge = { id:string; category:string; periodYm:string; principalRub:string|number; dueDate:string };
type PersonalCabinetData = {
 memberships?:Array<{id:string;status:string;joinedAt:string;protocolRef?:string|null;memberBookNo?:string|null}>;
 tenures:Array<{id:string;rightKind:string;docRef?:string|null;plot:{plotNumber:string;status:string;areaSotka:string|number}}>;
 charges?:CabinetCharge[];
 infrastructureCharges?:CabinetCharge[];
 meetings?:Array<{id:string;title:string;startsAt:string;snapshots?:Array<{canVote:boolean;reasonCode?:string|null}>}>;
};
function StaffCompliancePanel({eligible}:{eligible:boolean}) {
 const [accepted,setAccepted]=useState<Record<string,boolean>>({});
 const [records,setRecords]=useState<Array<{type:string;version:string;acceptedAt:string}>>([]);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState<string|null>(null);
 const [error,setError]=useState('');
 const refresh=async()=>{try{setRecords(await api<Array<{type:string;version:string;acceptedAt:string}>>('privacy/staff-acknowledgements'));}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить подтверждения');}finally{setLoading(false);}};
 useEffect(()=>{if(eligible)void refresh();},[eligible]);
 const docs=[
  {type:'PDN_POLICY',title:'Правила доступа и работы с персональными данными',version:'2026-12-v1',details:[
   'Открывать сведения о садоводах, членах СПК, работниках и контрагентах только при наличии служебной необходимости и в пределах назначенной роли.',
   'Использовать данные только для исполнения подтверждённых обязанностей; не использовать их для личных целей, рекламы, давления или конфликтов.',
   'Не скачивать, не фотографировать, не копировать и не пересылать реестры, документы, телефоны, адреса и сведения о платежах вне утверждённых рабочих процессов.',
   'Не передавать пароль, сессию, коды подтверждения и устройство доступа другим лицам; использовать только индивидуальную учётную запись.',
   'Не обходить разграничение доступа, не просматривать чужие кабинеты и не использовать технические уязвимости.',
   'Немедленно сообщать о потере устройства, ошибочной отправке, подозрении на утечку или несанкционированный доступ.',
   'После окончания полномочий прекратить доступ, передать документы СПК и удалить рабочие копии, если их хранение не требуется законом.',
   'Понимаю, что это ознакомление и внутренний порядок доступа, а не универсальное согласие садоводов на обработку их данных. Законное основание обработки обеспечивает сам СПК.'
  ]},
  {type:'CONFIDENTIALITY',title:'Обязательство о неразглашении',version:'2026-12-v1',details:[
   'Сохранять конфиденциальность персональных данных, финансовых, банковских, договорных, технических и иных непубличных сведений СПК.',
   'Не раскрывать, не публиковать и не передавать сведения лицам, не имеющим законного основания и соответствующих полномочий.',
   'Не создавать личные архивы, скриншоты, копии реестров и выгрузки; не пересылать рабочие данные через личную почту, мессенджеры или облачные диски без утверждённого защищённого процесса.',
   'Использовать сведения только в объёме, необходимом для исполнения должностных обязанностей.',
   'Не передавать учётные данные и незамедлительно сообщать о подозрении на утечку, утрате или неправомерный доступ.',
   'При прекращении полномочий прекратить использование сведений и вернуть документы/носители; уничтожить рабочие копии по установленной процедуре.',
   'Обязательство сохраняется после прекращения полномочий в пределах срока, установленного законом и применимыми документами СПК.',
   'Обязательство не препятствует раскрытию по законному требованию суда или государственного органа в случаях, предусмотренных законом.'
  ]},
 ];
 const save=async(type:string)=>{if(!accepted[type])return;setSaving(type);setError('');try{await api('privacy/staff-acknowledgements',{method:'POST',body:JSON.stringify({type,accepted:true})});setAccepted(v=>({...v,[type]:false}));await refresh();}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить подтверждение');}finally{setSaving(null);}};
 if(!eligible)return null;
 return <Card title="Персональные данные и конфиденциальность" style={{marginTop:16}}>
  <Alert type="info" showIcon message="Подтверждения принимает только сам пользователь в своём кабинете" description="Администратор не может поставить отметку за другого человека. Для подтверждения назначения на должность нужны обе действующие версии документов. Это подтверждение ознакомления и обязательства по защите данных, а не замена правового основания обработки персональных данных самим СПК."/>
  <Typography.Paragraph>Перед подтверждением открой полные редакции: <Typography.Link href="https://github.com/Inna7777777777/spk-khoroshovo-1/blob/main/docs/privacy/staff-personal-data-access-rules.md" target="_blank">Правила доступа к персональным данным</Typography.Link> и <Typography.Link href="https://github.com/Inna7777777777/spk-khoroshovo-1/blob/main/docs/privacy/confidentiality-undertaking.md" target="_blank">Обязательство о неразглашении</Typography.Link>, <Typography.Link href="https://github.com/Inna7777777777/spk-khoroshovo-1/blob/main/docs/privacy/paper-signing-sheet.md" target="_blank">лист бумажного подписания</Typography.Link> и <Typography.Link href="https://github.com/Inna7777777777/spk-khoroshovo-1/blob/main/docs/privacy/official-personal-data-consent-form.md" target="_blank">отдельный бланк согласия</Typography.Link>. Бумажный лист нужно распечатать, подписать и передать в архив; электронная отметка не заменяет оригинал там, где он требуется. Перечень ниже — краткое напоминание, а не замена полных документов.</Typography.Paragraph>
   {error&&<Alert type="error" showIcon message="Ошибка" description={error} style={{marginTop:12}}/>}
  {loading?<Spin/>:docs.map(doc=>{const record=records.find(r=>r.type===doc.type&&r.version===doc.version);return <Card size="small" key={doc.type} style={{marginTop:12}} title={doc.title} extra={record?<Tag color="gold">Принято {new Date(record.acceptedAt).toLocaleDateString('ru-RU')}</Tag>:<Tag color="gold">Не подтверждено</Tag>}>
   <List size="small" dataSource={doc.details} renderItem={item=><List.Item>{item}</List.Item>}/>
   {!record&&<><Checkbox checked={!!accepted[doc.type]} onChange={e=>setAccepted(v=>({...v,[doc.type]:e.target.checked}))}>Я открыл(а) и прочитал(а) полную редакцию документа по ссылке и подтверждаю это лично.</Checkbox><div style={{marginTop:12}}><Button type="primary" disabled={!accepted[doc.type]} loading={saving===doc.type} onClick={()=>void save(doc.type)}>Подтвердить лично</Button></div></>}
   <Text type="secondary">Редакция {doc.version}. Дата и факт подтверждения сохраняются в журнале действий.</Text>
  </Card>;})}
 </Card>;
}


function RoleRequestPanel({onPendingChange}:{onPendingChange:(pending:boolean)=>void}) {
 const [rows,setRows]=useState<Array<{id:string;role:string;status:string;basisDocument:string;validFrom:string;validTo:string}>>([]);
 const [loading,setLoading]=useState(true);const [saving,setSaving]=useState(false);const [error,setError]=useState('');
 const [form]=Form.useForm();
 const labels:Record<string,string>={CHAIRMAN:'Председатель',BOARD:'Член Правления',ACCOUNTANT:'Бухгалтер',AUDITOR:'Член ревизионной комиссии / ревизор'};
 const statusLabels:Record<string,string>={PENDING:'Ожидает проверки оригинала / заверенной копии',AWAITING_CONFIRMATION:'Ожидает личного подтверждения документов',APPROVED:'Активно в пределах срока полномочий',REJECTED:'Отклонено',REVOKED:'Отозвано'};
 const refresh=async()=>{try{const data=await api<typeof rows>('role-appointments/mine');setRows(data);onPendingChange(data.some(item=>item.status==='PENDING'||item.status==='AWAITING_CONFIRMATION'));}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить мои заявки');}finally{setLoading(false);}};
 useEffect(()=>{void refresh();},[]);
 const submit=async(values:{role:string;basisDocument:string;protocolDate:string;validFrom:string;validTo:string})=>{
  setSaving(true);setError('');
  try{await api('role-appointments/mine',{method:'POST',body:JSON.stringify(values)});form.resetFields();await refresh();message.success('Заявка зарегистрирована и направлена на проверку.');}
  catch(e){setError(e instanceof Error?e.message:'Не удалось отправить заявку');}
  finally{setSaving(false);}
 };
 return <Card title="Заявка на должностные полномочия">
  <Alert type="info" showIcon message="Заявка не назначает на должность автоматически" description="Укажи реквизиты решения компетентного органа и срок полномочий. Система зарегистрирует заявку. Роль включится только после проверки основания, личных подтверждений и решения администратора. Назначение ADMIN проходит отдельную процедуру по решению Общего собрания."/>
  {error&&<Alert type="error" showIcon message="Ошибка" description={error} style={{marginTop:12}}/>}
  <Form form={form} layout="vertical" onFinish={submit} style={{marginTop:16}}>
   <Form.Item name="role" label="Должность" rules={[{required:true}]}><Select placeholder="Выбери должность" options={Object.entries(labels).map(([value,label])=>({value,label}))}/></Form.Item>
   <Form.Item name="basisDocument" label="Документ-основание: вид, номер и кем принято" rules={[{required:true,min:3,max:500}]}><Input maxLength={500}/></Form.Item>
   <Form.Item name="protocolDate" label="Дата решения (ГГГГ-ММ-ДД)" rules={[{required:true}]}><Input placeholder="2026-12-21"/></Form.Item>
   <Form.Item name="validFrom" label="Начало полномочий (ГГГГ-ММ-ДД)" rules={[{required:true}]}><Input placeholder="2026-12-21"/></Form.Item>
   <Form.Item name="validTo" label="Окончание полномочий (ГГГГ-ММ-ДД)" rules={[{required:true}]}><Input placeholder="2027-12-21"/></Form.Item>
   <Button type="primary" htmlType="submit" loading={saving}>Отправить на проверку</Button>
  </Form>
  <Typography.Title level={5} style={{marginTop:20}}>История моих заявок</Typography.Title>
  {loading?<Spin/>:<List dataSource={rows} locale={{emptyText:'Заявок пока нет'}} renderItem={item=><List.Item><List.Item.Meta title={labels[item.role]??item.role} description={(statusLabels[item.status]??item.status)+' · '+item.basisDocument+' · '+new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC'}).format(new Date(item.validFrom))+' — '+new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC'}).format(new Date(item.validTo))}/></List.Item>}/>}
 </Card>;
}


function OwnDataConsentPanel({eligible}:{eligible:boolean}) {
 const [info,setInfo]=useState<{configured:boolean;operator:{name:string;inn:string;ogrn:string;address:string;contact:string;responsible:string;retention:string;processors:string;dataCategories:string;operations:string}|null;purposes:Array<{code:string;label:string}>;version:string;records:Array<{id:string;version:string;purposes:string[];subjectName:string;operatorSnapshot:{[key:string]:any;name:string;inn:string;ogrn:string;address:string;contact:string;responsible:string;retention:string;processors:string;dataCategories:string;operations:string;purposeDefinitions:Array<{code:string;label:string}>};acceptedAt:string;withdrawnAt:string|null}>}>({configured:false,operator:null,purposes:[],version:'2026-12-v1',records:[]});
 const [purposes,setPurposes]=useState<string[]>([]);const [acknowledged,setAcknowledged]=useState(false);
 const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');

 const refresh=async()=>{try{setInfo(await api<typeof info>('privacy/own-data-consent'));}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить сведения о согласии');}finally{setLoading(false);}};
 useEffect(()=>{if(eligible)void refresh();},[eligible]);
 const active=info.records.find(record=>!record.withdrawnAt);
 const displayOperator=active?.operatorSnapshot??info.operator;
 const purposeOptions=active?.operatorSnapshot.purposeDefinitions??info.purposes;
 const submit=async()=>{setBusy(true);setError('');try{await api('privacy/own-data-consent',{method:'POST',body:JSON.stringify({accepted:true,purposes})});setPurposes([]);setAcknowledged(false);await refresh();message.success('Электронное согласие зафиксировано.');}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить согласие');}finally{setBusy(false);}};
 const withdraw=async()=>{setBusy(true);setError('');try{await api('privacy/own-data-consent/withdraw',{method:'POST',body:JSON.stringify({})});await refresh();message.success('Отзыв согласия зафиксирован.');}catch(e){setError(e instanceof Error?e.message:'Не удалось отозвать согласие');}finally{setBusy(false);}};
 if(!eligible)return null;
 return <Card title="Отдельное согласие на обработку моих персональных данных" style={{marginTop:16}}>
  <Alert type="info" showIcon message="Не является обязательным условием назначения" description="Форма применяется только если СПК действительно использует согласие как правовое основание. Отказ или отзыв не прекращает автоматически полномочия и не отменяет обработку, основанную на законе или договоре."/>
  {error&&<Alert type="error" showIcon message="Ошибка" description={error} style={{marginTop:12}}/>}
  {loading?<Spin/>:active?
  <>
   <Typography.Paragraph style={{marginTop:12}}><b>Субъект:</b> {active.subjectName}. <b>Оператор на дату согласия:</b> {displayOperator?.name}; ИНН {displayOperator?.inn}; ОГРН {displayOperator?.ogrn}. Адрес: {displayOperator?.address}. Контакт: {displayOperator?.contact}. Ответственный: {displayOperator?.responsible}. Срок хранения: {displayOperator?.retention}. Обработчики/подрядчики: {displayOperator?.processors}.</Typography.Paragraph>
   <Typography.Paragraph><b>Категории данных:</b> {displayOperator?.dataCategories}. <b>Операции:</b> {displayOperator?.operations}.</Typography.Paragraph>
   <Tag color="gold">Согласие зафиксировано</Tag>
   <Typography.Paragraph type="secondary">Редакция {active.version}; дата фиксации: {new Date(active.acceptedAt).toLocaleString('ru-RU')}. Цели: {active.purposes.map(code=>purposeOptions.find(item=>item.code===code)?.label??code).join('; ')}.</Typography.Paragraph>
   <Button danger loading={busy} onClick={()=>void withdraw()}>Отозвать согласие</Button>
  </>:
  !info.configured?<Alert type="warning" showIcon style={{marginTop:12}} message="Реквизиты оператора не настроены" description="До заполнения PDN_OPERATOR_NAME, PDN_OPERATOR_INN, PDN_OPERATOR_OGRN, PDN_OPERATOR_ADDRESS, PDN_OPERATOR_CONTACT, PDN_RESPONSIBLE, PDN_OPERATOR_RETENTION, PDN_PROCESSORS, PDN_CONSENT_DATA_CATEGORIES, PDN_CONSENT_OPERATIONS и PDN_CONSENT_PURPOSES_JSON система не принимает согласие."/>:
  <>
   <Typography.Paragraph style={{marginTop:12}}><b>Субъект:</b> Твои ФИО из учётной записи. <b>Оператор:</b> {info.operator?.name}; ИНН {info.operator?.inn}; ОГРН {info.operator?.ogrn}. Адрес: {info.operator?.address}. Контакт: {info.operator?.contact}. Ответственный: {info.operator?.responsible}. Срок хранения: {info.operator?.retention}. Обработчики/подрядчики: {info.operator?.processors}.</Typography.Paragraph>
   <Typography.Paragraph><b>Категории данных:</b> ФИО; должность и сведения о назначении; реквизиты протокола/приказа/договора; служебные контакты; идентификатор учётной записи и роли; необходимые записи аудита и технические сведения о сессии. <b>Операции:</b> сбор, запись, систематизация, накопление, хранение, уточнение, использование, блокирование, удаление и уничтожение.</Typography.Paragraph>
   <Typography.Paragraph>Выбери только те цели, которые оператор утвердил после проверки правового основания:</Typography.Paragraph>
   <Checkbox.Group value={purposes} onChange={values=>setPurposes(values as string[])} options={info.purposes.map(item=>({value:item.code,label:item.label}))} style={{display:'flex',flexDirection:'column',gap:8}}/>
   <Checkbox checked={acknowledged} onChange={event=>setAcknowledged(event.target.checked)} style={{marginTop:12}}>Я ознакомился(ась) с оператором, целями, перечнем данных, сроком и порядком отзыва; даю согласие добровольно только на отмеченные цели.</Checkbox>
   <div style={{marginTop:12}}><Button type="primary" disabled={!purposes.length||!acknowledged} loading={busy} onClick={()=>void submit()}>Зафиксировать электронное согласие</Button></div>
  </>}</Card>;
}

function PersonalCabinet({title,path,member,roles}:{title:string;path:string;member:boolean;roles:RoleCode[]}) {
 const [refresh,setRefresh]=useState(0);
 const r=useResource<PersonalCabinetData>(path+'?refresh='+refresh);
 const [pendingAppointment,setPendingAppointment]=useState(false);
 const staffEligible=pendingAppointment||roles.some(role=>['ADMIN','CHAIRMAN','BOARD','ACCOUNTANT','AUDITOR'].includes(role));
 if(r.loading)return <Spin size="large"/>;
 if(r.error)return <Alert type="error" showIcon message="Не удалось загрузить кабинет" description={r.error}/>;
 const data=r.data;
 if(!data)return <Empty description="Нет данных"/>;
 const charges=[...(data.charges??[]),...(data.infrastructureCharges??[])];
 return <Space direction="vertical" size="large" style={{width:'100%'}}>
  <Space align="center" wrap style={{width:'100%',justifyContent:'space-between'}}><Title level={2}>{title}</Title><Button onClick={()=>setRefresh(v=>v+1)}>Обновить данные</Button></Space><div><Paragraph type="secondary">{member?'Кабинет члена СПК: сведения о членстве, закреплённых правах, начислениях и собраниях.':'Кабинет правообладателя/пользователя, который пока не подтверждён как член СПК. Доступны сведения по своим участкам и начислениям за пользование инфраструктурой; права голоса нет.'}</Paragraph></div>
  <RoleRequestPanel onPendingChange={setPendingAppointment}/>
  <StaffCompliancePanel eligible={staffEligible}/>
   <OwnDataConsentPanel eligible={staffEligible}/>
  {member&&<Card title="Членство в СПК"><List dataSource={data.memberships??[]} locale={{emptyText:'Подтверждённая запись о членстве не найдена'}} renderItem={m=><List.Item><List.Item.Meta title={m.status==='ACTIVE'?'Членство действует':m.status} description={'Принят: '+new Date(m.joinedAt).toLocaleDateString('ru-RU')+' · Основание: '+(m.protocolRef??'не указано')+(m.memberBookNo?' · Книжка № '+m.memberBookNo:'')}/></List.Item>}/></Card>}
  <Card title="Мои участки"><List dataSource={data.tenures} locale={{emptyText:'Нет подтверждённых записей о правах на участки'}} renderItem={t=><List.Item><List.Item.Meta title={'Участок № '+t.plot.plotNumber} description={'Статус: '+t.plot.status+' · Площадь: '+t.plot.areaSotka+' сот. · Вид записи: '+t.rightKind}/></List.Item>}/></Card>
  <Card title={member?'Мои начисления':'Начисления за инфраструктуру'}><List dataSource={charges} locale={{emptyText:'Начислений пока нет'}} renderItem={v=><List.Item><List.Item.Meta title={v.category+' · '+v.periodYm} description={'Сумма: '+Number(v.principalRub).toLocaleString('ru-RU')+' ₽ · Срок: '+new Date(v.dueDate).toLocaleDateString('ru-RU')}/></List.Item>}/></Card>
  {member&&<Card title="Собрания и голосования"><List dataSource={data.meetings??[]} locale={{emptyText:'Пока нет собраний, связанных с твоим кабинетом'}} renderItem={m=><List.Item><List.Item.Meta title={m.title} description={new Date(m.startsAt).toLocaleString('ru-RU')+' · '+(m.snapshots?.[0]?.canVote?'Есть право голоса по снимку списка участников':'Право голоса не подтверждено для этого собрания')}/></List.Item>}/></Card>}
 </Space>;
}

type ForumTopic = {id:string;title:string;body:string;replies:Array<{id:string;body:string;at:string;author?:string}>;canEdit?:boolean};
type ForumReply = {id:string;body:string;createdAt:string;author?:{displayName?:string;role?:string}};
type ForumMessage = {id:string;body:string;createdAt:string;canEdit?:boolean;author?:{displayName?:string;role?:string};replies?:ForumReply[]};
function ForumPage({session}:{session:Session}){
 const key='spk-forum-local-v1';const [reload,setReload]=useState(0);
 const remote=useResource<ForumMessage[]>('forum/topics?refresh='+reload);
 const [topics,setTopics]=useState<ForumTopic[]>(()=>{try{return JSON.parse(localStorage.getItem(key)??'[]') as ForumTopic[]}catch{return []}});
 const [title,setTitle]=useState('');const [body,setBody]=useState('');const [replies,setReplies]=useState<Record<string,string>>({});const [error,setError]=useState('');const [editingId,setEditingId]=useState<string|null>(null);
 useEffect(()=>{if(!USE_API)try{localStorage.setItem(key,JSON.stringify(topics));}catch{}},[topics]);
 useEffect(()=>{
  if(!USE_API)return;
  const tick=()=>{if(document.visibilityState==='visible')setReload(v=>v+1);};
  const timer=window.setInterval(tick,20000);
  window.addEventListener('focus',tick);
  document.addEventListener('visibilitychange',tick);
  return()=>{window.clearInterval(timer);window.removeEventListener('focus',tick);document.removeEventListener('visibilitychange',tick);};
 },[]);
 const remoteTopics=useMemo<ForumTopic[]>(()=> (remote.data??[]).map(m=>({
  id:m.id,
  title:m.body.split('\n')[0]?.replace(/^\[TOPIC\]\s*/,'')??'Обсуждение',
  body:m.body.split('\n').slice(1).join('\n').trim(),
  canEdit:m.canEdit===true,
  replies:(m.replies??[]).map(r=>({id:r.id,body:r.body,at:r.createdAt,author:r.author?.displayName}))
 })),[remote.data]);
 async function add(){
  if(!title.trim()||!body.trim())return;
  setError('');
  const payload={body:'[TOPIC] '+title.trim()+'\n\n'+body.trim()};
  if(USE_API){
   try{
    if(editingId)await api('forum/topics/'+editingId,{method:'PATCH',body:JSON.stringify(payload)});
    else await api('forum/topics',{method:'POST',body:JSON.stringify(payload)});
    setReload(v=>v+1);
   }catch(e){setError(e instanceof Error?e.message:editingId?'Не удалось изменить тему':'Не удалось создать тему');return;}
  }else if(editingId){
   setTopics(v=>v.map(t=>t.id===editingId?{...t,title:title.trim(),body:body.trim()}:t));
  }else{
   setTopics(v=>[{id:crypto.randomUUID(),title:title.trim(),body:body.trim(),replies:[]},...v]);
  }
  setEditingId(null);setTitle('');setBody('');
 }
 async function reply(topic:ForumTopic){
  const text=replies[topic.id]?.trim();if(!text)return;setError('');
  if(USE_API){
   try{await api('forum/topics/'+topic.id+'/replies',{method:'POST',body:JSON.stringify({body:text})});setReload(v=>v+1);}
   catch(e){setError(e instanceof Error?e.message:'Не удалось отправить ответ');return;}
  }else setTopics(v=>v.map(t=>t.id===topic.id?{...t,replies:[...t.replies,{id:crypto.randomUUID(),body:text,at:new Date().toISOString()}]}:t));
  setReplies(v=>({...v,[topic.id]:''}));
 }
 const shown=USE_API?remoteTopics:topics;
 return <><Title level={2}>Форум кооператива</Title>{error&&<Alert type="error" message={error} style={{marginBottom:12}}/>}{USE_API&&remote.error&&<Alert type="warning" message="Не удалось загрузить обсуждения" description={remote.error}/>}<Card title={editingId?'Редактирование темы':'Новая тема'}><Space direction="vertical" style={{width:'100%'}}><Input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Название темы"/><Input.TextArea value={body} onChange={e=>setBody(e.target.value)} rows={3} placeholder="Сообщение"/><Space><Button type="primary" onClick={()=>void add()} disabled={!title.trim()||!body.trim()}>{editingId?'Сохранить тему':'Создать тему'}</Button>{editingId&&<Button onClick={()=>{setEditingId(null);setTitle('');setBody('');}}>Отмена</Button>}</Space></Space></Card><Card title="Обсуждения" style={{marginTop:16}}>{USE_API&&remote.loading?<Spin/>:<List dataSource={shown} locale={{emptyText:'Тем пока нет'}} renderItem={t=><List.Item actions={(USE_API?t.canEdit===true:hasPermission(session.assignedRoles,'chat:moderate')||session.activeRole==='CHAIRMAN'||session.activeRole==='BOARD')?[<Button key="edit" size="small" onClick={()=>{setEditingId(t.id);setTitle(t.title);setBody(t.body);}}>Изменить</Button>]:[]}><div style={{width:'100%'}}><Text strong>{t.title}</Text><Paragraph>{t.body}</Paragraph>{t.replies.map(r=><Paragraph key={r.id}>↳ {r.body}{r.author?' · '+r.author:''}</Paragraph>)}<Space.Compact style={{width:'100%'}}><Input value={replies[t.id]??''} onChange={e=>setReplies(v=>({...v,[t.id]:e.target.value}))} placeholder="Ответить"/><Button onClick={()=>void reply(t)}>Ответить</Button></Space.Compact></div></List.Item>}/>}</Card>{!USE_API&&<Alert type="info" showIcon style={{marginTop:12}} message="Темы и ответы хранятся локально в этом браузере и не синхронизируются с другими устройствами."/>}</>;
}
function ContactsPage({session,onEdit}:{session:Session;onEdit:()=>void}){
 const channels=useResource<Array<{id:string;label:string;url:string|null;note:string}>>('messengers');
 const canEdit=hasPermission(session.assignedRoles,'landing:edit_messengers');
 const safeExternal=(value:string|null)=>{if(!value)return false;try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password}catch{return false}};
 const publishedChannels=(channels.data??[]).filter(channel=>safeExternal(channel.url));
 return <><Title level={2}>Контакты СПК «ХОРОШОВО-1»</Title>
 <Row gutter={[16,16]}>
 <Col xs={24} md={12}><Card title="Обращения"><Text>Для связи с кооперативом используй защищённый раздел обращений на портале.</Text></Card></Col>
 
 <Col xs={24} md={12}><Card title="Местоположение"><a href="https://yandex.ru/maps/?ll=38.8144%2C55.1417&z=14" target="_blank" rel="noopener noreferrer">Открыть карту территории <ArrowRightOutlined/></a></Card></Col>
 </Row>
 <Card title="Официальные каналы и чаты" style={{marginTop:16}}>{channels.loading?<Spin/>:channels.error?<Alert type="warning" message="Не удалось загрузить официальные каналы" description={channels.error}/>:publishedChannels.length>0?<List dataSource={publishedChannels} renderItem={c=><List.Item><a href={c.url!} target="_blank" rel="noopener noreferrer">{c.label} — {c.note}</a></List.Item>}/>:<div className="public-channel-empty"><strong>Опубликованных ссылок пока нет</strong><span>Показываются только опубликованные HTTPS-ссылки.</span></div>}</Card>
 <Row gutter={[16,16]} style={{marginTop:16}}><Col xs={24} md={12}><Card title="Вывоз ТКО"><Text strong>ООО «Каширский региональный оператор»</Text><Paragraph>График вывоза: лето (01.05–31.10) — 3 контейнера 1,1 м³ три раза в неделю; зима (01.11–30.04) — 2 контейнера по понедельникам. Договор с региональным оператором: № КРО2019-9003083.</Paragraph></Card></Col><Col xs={24} md={12}><Card title="Расчистка снега"><Paragraph>По вопросам расчистки снега обратись через правление кооператива.</Paragraph></Card></Col></Row>
 <Space style={{marginTop:16}}><Button type="primary" onClick={()=>window.dispatchEvent(new CustomEvent('spk:navigate',{detail:'appeals'}))}>Направить обращение</Button>{canEdit&&<Button onClick={onEdit}>Редактировать ссылки и каналы</Button>}</Space>
 </>;
}
function Page({page,session}:{page:NavKey;session:Session}) {
 switch(page){case 'role-appointments':return hasPermission(session.assignedRoles,'cabinet:admin')?<RoleAppointmentsPanel/>:<Alert type="error" message="Доступ запрещён"/>;case 'admin':return hasPermission(session.assignedRoles,'cabinet:admin')?<AdminConsole onOpen={key=>window.dispatchEvent(new CustomEvent('spk:navigate',{detail:key}))}/>:<Alert type="error" message="Доступ запрещён"/>;case 'consents':return <ConsentCollectionPanel isAdmin={session.assignedRoles.includes('ADMIN')}/>;case 'overview':return <Overview session={session}/>;case 'weather':return <WeatherWidget/>;case 'calls':return <CallsPanel canJoin={session.permissions.includes('calls:join')}/>;case 'claims':return <ClaimsPanel/>;case 'forum':return <ForumPage session={session}/>;case 'assistant':return <AssistantPanel/>;case 'plots':return <Plots session={session}/>;case 'calendar':return <CalendarPage/>;case 'contacts':return <ContactsPage session={session} onEdit={()=>{window.dispatchEvent(new CustomEvent('spk:open-landing-editor'));}}/>;case 'chat':return <ChatPage session={session}/>;case 'private-chat':return <PrivateChatsPanel/>;case 'documents':return <Documents session={session}/>;case 'audit':return <AuditLogPage/>;case 'meetings':return <Meetings session={session}/>;case 'appeals':return <AppealsPage session={session}/>;case 'integrations':return <IntegrationsPanel role={session.activeRole}/>;case 'messengers':return <MessengerAccountPanel/>;case 'landing':return <LandingEditor roles={session.assignedRoles}/>
 case 'member':return <PersonalCabinet title="Кабинет садовода — член СПК" path="cabinets/member" member roles={session.assignedRoles}/>;case 'non-member':return <PersonalCabinet title="Кабинет правообладателя без членства" path="cabinets/non-member" member={false} roles={session.assignedRoles}/>;case 'chair':return <ManagementCabinet title="Кабинет председателя" path="cabinets/management/chairman"/>;case 'board':return <ManagementCabinet title="Кабинет Правления" path="cabinets/management/board"/>;case 'accounting':return <AccountingCabinet role={session.activeRole}/>;case 'billing':return <PaymentsPage/>;}
}
export default function App(){
 const requestedSection=new URLSearchParams(window.location.search).get('section');const [session,setSession]=useState<Session|null>(null);const [checking,setChecking]=useState(()=>USE_API&&(hasSessionHint()||requestedSection==='calls'));const [page,setPage]=useState<NavKey>(requestedSection==='calls'?'calls':'overview');const [pendingPage,setPendingPage]=useState<NavKey|null>(requestedSection==='calls'?'calls':null);const [collapsed,setCollapsed]=useState(false);const [mobileMenuOpen,setMobileMenuOpen]=useState(false);const [loginMode,setLoginMode]=useState(window.location.hash==='#admin-access'||requestedSection==='calls');const [sessionExpired,setSessionExpired]=useState(false);const [localMode,setLocalMode]=useState(!USE_API&&requestedSection==='calls');
 useEffect(()=>{
  if(!USE_API||(!hasSessionHint()&&requestedSection!=='calls')){setChecking(false);return;}
  let active=true;
  api<Session>('auth/me').then(value=>{if(active){setSessionHint();setSession(value);}}).catch(()=>{clearSessionHint();if(active)setSession(null);}).finally(()=>{if(active)setChecking(false);});
  return()=>{active=false;};
 },[]);
 useEffect(()=>{const onSessionExpired=()=>{clearSessionHint();if(!session)return;setSession(null);setChecking(false);setLocalMode(false);setLoginMode(true);setSessionExpired(true);setPage('overview');};window.addEventListener('spk:session-expired',onSessionExpired);return()=>window.removeEventListener('spk:session-expired',onSessionExpired);},[session]);
 useEffect(()=>{const sync=()=>setLoginMode(window.location.hash==='#admin-access');window.addEventListener('hashchange',sync);return()=>window.removeEventListener('hashchange',sync);},[]);
 const visibleNav=useMemo(()=>nav.filter(n=>!n.permission&&!n.anyPermission||(n.permission?hasPermission(session?.assignedRoles??[],n.permission):n.anyPermission?.some(p=>hasPermission(session?.assignedRoles??[],p)))),[session]);
 const menuItems=useMemo<MenuProps['items']>(()=>visibleNav.map(n=>({key:n.key,icon:n.icon,label:n.label})),[visibleNav]);
 const canOpenCurrentPage=visibleNav.some(item=>item.key===page);
 const mobileHomeKey=visibleNav.some(n=>n.key==='admin')?'admin':(['chair','board','accounting','audit','member','non-member'] as NavKey[]).find(key=>visibleNav.some(n=>n.key===key))??'overview';
 const mobileNavItems=useMemo(()=>[mobileHomeKey,'meetings','documents','billing','overview'].filter((key,index,array)=>array.indexOf(key)===index).filter(key=>visibleNav.some(n=>n.key===key)).slice(0,4).map(key=>visibleNav.find(n=>n.key===key)!),[mobileHomeKey,visibleNav]);

 useEffect(()=>{if(!visibleNav.some(n=>n.key===page))setPage('overview');},[visibleNav,page]);
 useEffect(()=>{const open=()=>setPage('landing');const navigate=(event:Event)=>{const target=(event as CustomEvent<NavKey>).detail;if(['meetings','documents','appeals','chat','forum','calendar','accounting','landing','contacts','admin','member','non-member','chair','board','audit','integrations','weather' ,'calls','billing','plots','claims','assistant','consents'].includes(target))setPage(target);};window.addEventListener('spk:open-landing-editor',open);window.addEventListener('spk:navigate',navigate);return()=>{window.removeEventListener('spk:open-landing-editor',open);window.removeEventListener('spk:navigate',navigate);};},[]);
 if(!USE_API && !ALLOW_LOCAL_DEMO)return <><PublicSeo privateView={false}/><PublicLanding onLogin={()=>window.location.assign(PORTAL_URL)} apiEnabled={false}/></>;
 if(!USE_API)return localMode?<><PublicSeo privateView/><LocalCabinet initialTab={pendingPage??'overview'} onExit={()=>{setLocalMode(false);setPendingPage(null);}}/></>:loginMode?<AntApp><PublicSeo privateView/><RegistrationPanel onLogin={()=>{}} onStaticContinue={()=>{setLocalMode(true);setLoginMode(false);}} onExit={()=>setLoginMode(false)}/></AntApp>:<><PublicSeo privateView={false}/><PublicLanding onLogin={target=>{setPendingPage(target??null);setLoginMode(true);}} apiEnabled={false}/></>;
 if(checking)return <><PublicSeo privateView/><div className="portal-login-wrap"><Spin size="large"/></div></>;if(!session)return loginMode ? <AntApp><PublicSeo privateView/>{sessionExpired&&<Alert type="info" showIcon message="Сессия завершилась, пожалуйста, войдите снова" style={{maxWidth:560,margin:"24px auto 0"}}/>}<RegistrationPanel onLogin={async()=>{try{const authenticated=await api<Session>('auth/me');setSessionHint();setSessionExpired(false);setSession(authenticated);if(pendingPage)setPage(pendingPage);setPendingPage(null);}catch{clearSessionHint();setSession(null);setSessionExpired(true);}}} onStaticContinue={()=>{}} onExit={()=>{setLoginMode(false);setSessionExpired(false);}}/></AntApp> : <><PublicSeo privateView={false}/><PublicLanding onLogin={target=>{setPendingPage(target??null);setLoginMode(true);void api<Session>('auth/me').then(authenticated=>{setSessionHint();setSession(authenticated);if(target)setPage(target);setPendingPage(null);}).catch(()=>{clearSessionHint();});}}/></>;
 async function logout(){try{await api('auth/logout',{method:'POST'});}finally{clearSessionHint();setSession(null);setSessionExpired(false);setLoginMode(true);}}
 return <AntApp><PublicSeo privateView/><Layout className="portal-shell"><Sider collapsible collapsed={collapsed} onCollapse={setCollapsed} breakpoint="lg" theme="light" width={260}>
  <div className="portal-brand"><div className="portal-mark">Х1</div>{!collapsed&&<div><div className="portal-brand-title">СПК «ХОРОШОВО-1»</div><div className="portal-brand-subtitle">Официальный портал</div></div>}</div>
  <Menu theme="light" mode="inline" selectedKeys={[page]} items={menuItems} onClick={({key})=>setPage(key as NavKey)}/>
 </Sider><Layout><Header className="portal-header"><div className="portal-header-brand"><Text strong>СПК «ХОРОШОВО-1»</Text><Text type="secondary">Личный кабинет</Text></div><Space className="portal-header-actions" wrap><MoscowClock onNavigate={()=>setPage("meetings")}/><Avatar icon={<UserOutlined/>}/><Text className="portal-header-user" title={session.userId}>{session.user?.fullName?.trim()||({ADMIN:"Администратор",CHAIRMAN:"Председатель",BOARD:"Член правления",ACCOUNTANT:"Бухгалтер",AUDITOR:"Ревизионная комиссия",GARDENER_MEMBER:"Член СПК",USER_NON_MEMBER:"Правообладатель"} as Record<string,string>)[session.activeRole]||"Пользователь"}</Text><Button type="text" icon={<LogoutOutlined/>} onClick={logout}>Выйти</Button></Space></Header><Content className="portal-content">{page!=='admin'&&<CabinetWeatherCalendar/>}<BulkImportPanel role={session.activeRole}/>{canOpenCurrentPage?<Page page={page} session={session}/>:<Alert type="error" showIcon message="Доступ к разделу не назначен для вашей учётной записи."/>}<div className="cabinet-gate-cameras"><GateCameras/></div></Content></Layout></Layout>
 <Drawer className="portal-mobile-drawer" title="Разделы кабинета" placement="left" width={320} open={mobileMenuOpen} onClose={()=>setMobileMenuOpen(false)} styles={{body:{padding:0}}}>
  <Menu theme="light" mode="inline" selectedKeys={[page]} items={menuItems} onClick={({key})=>{setPage(key as NavKey);setMobileMenuOpen(false);}}/>
 </Drawer>
 <nav className="portal-mobile-nav" aria-label="Навигация по кабинету">
  {mobileNavItems.map(item=><button key={item.key} type="button" className={page===item.key?'is-active':''} aria-current={page===item.key?'page':undefined} onClick={()=>setPage(item.key)}><span className="portal-mobile-nav-icon">{item.icon}</span><span className="portal-mobile-nav-label">{item.label}</span></button>)}
  <button type="button" onClick={()=>setMobileMenuOpen(true)} aria-label="Открыть все разделы"><span className="portal-mobile-nav-icon">⋯</span><span className="portal-mobile-nav-label">Ещё</span></button>
 </nav>
 </AntApp>;
}
