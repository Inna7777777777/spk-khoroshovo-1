import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Alert, App as AntApp, Avatar, Button, Card, Col, Empty, Form, Input, Layout, List, Menu, Row, Space, Spin, Statistic, Table, Tag, Typography } from 'antd';
import type { MenuProps } from 'antd';
import { AppstoreOutlined, CalendarOutlined, CommentOutlined, DashboardOutlined, FileTextOutlined, LogoutOutlined, MessageOutlined, SafetyCertificateOutlined, TeamOutlined, UserOutlined, WalletOutlined } from '@ant-design/icons';
import { api } from './lib/api';
import { SPK_REQUISITES, UNVERIFIED_EMPTY_PLOTS_COUNT } from '@spk/config';
import { hasPermission } from '@spk/permissions';
import type { Permission } from '@spk/permissions';
import type { PlotLegalStatus, SessionContextResponse } from '@spk/contracts';

const { Header, Sider, Content } = Layout;
const { Title, Text, Paragraph } = Typography;
type Session = SessionContextResponse & { user?: { fullName?: string } };
type NavKey = 'overview'|'member'|'chair'|'board'|'accounting'|'audit'|'calendar'|'billing'|'plots'|'chat'|'documents'|'meetings';
type Plot = { id: string; plotNumber: string; areaSotka?: string|number; status: PlotLegalStatus; cadastralNumber?: string|null };
type EventItem = { id: string; title: string; kind: string; startsAt: string; description?: string|null };
type MessageItem = { id: string; body: string; createdAt: string; author?: { fullName?: string } };
type DocItem = { id: string; title: string; category: string };
type NavItem = { key: NavKey; label: string; icon: ReactNode; permission?: Permission; anyPermission?: Permission[] };
const nav: NavItem[] = [
 {key:'overview',label:'Обзор',icon:<DashboardOutlined/>},
 {key:'member',label:'Кабинет садовода',icon:<UserOutlined/>,permission:'cabinet:member'},
 {key:'chair',label:'Кабинет председателя',icon:<SafetyCertificateOutlined/>,permission:'cabinet:chairman'},
 {key:'board',label:'Правление',icon:<TeamOutlined/>,permission:'cabinet:board'},
 {key:'accounting',label:'Бухгалтерия',icon:<WalletOutlined/>,permission:'cabinet:accountant'},
 {key:'audit',label:'Ревизионная комиссия',icon:<FileTextOutlined/>,permission:'cabinet:auditor'},
 {key:'calendar',label:'Календарь',icon:<CalendarOutlined/>,permission:'calendar:read'},
 {key:'billing',label:'Начисления и оплаты',icon:<WalletOutlined/>,anyPermission:['billing:read_all','billing:read_own']},
 {key:'plots',label:'Участки',icon:<AppstoreOutlined/>,anyPermission:['plots:read_all','plots:read_own']},
 {key:'meetings',label:'Собрания и голосования',icon:<SafetyCertificateOutlined/>,permission:'meetings:read'},
 {key:'chat',label:'Чат',icon:<MessageOutlined/>,permission:'chat:use'},
 {key:'documents',label:'Документы',icon:<CommentOutlined/>,permission:'docs:read'}
];
function Login({onLogin}:{onLogin:(s:Session)=>void}) {
 const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 async function submit(v:{phone:string;password:string}) { setBusy(true);setError('');try{onLogin(await api<Session>('auth/login',{method:'POST',body:JSON.stringify(v)}));}catch(e){setError(e instanceof Error?e.message:'Не удалось войти');}finally{setBusy(false);} }
 return <div className="portal-login-wrap"><Card className="portal-login-card" bordered={false}>
  <Space direction="vertical" size={4} style={{width:'100%',marginBottom:22}}><Avatar size={54} style={{background:'#1E4D2B'}}>Х1</Avatar><Title level={3} style={{margin:'12px 0 0'}}>СПК «Хорошово-1»</Title><Text type="secondary">Официальный портал кооператива</Text></Space>
  {error&&<Alert type="error" message={error} showIcon style={{marginBottom:16}}/>}
  <Form layout="vertical" onFinish={submit}><Form.Item name="phone" label="Телефон" rules={[{required:true,message:'Укажи телефон'}]}><Input autoComplete="username" placeholder="+7…"/></Form.Item><Form.Item name="password" label="Пароль" rules={[{required:true,message:'Укажи пароль'}]}><Input.Password autoComplete="current-password"/></Form.Item><Button type="primary" htmlType="submit" block loading={busy}>Войти</Button></Form>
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
function Overview() {
 const r=useResource<{members?:number;plots?:number;upcomingEvents?:number;unpaidCharges?:string|number}>('portal/summary');
 return <><Title level={2} className="portal-page-title">Добро пожаловать в СПК «Хорошово-1»</Title><Paragraph className="portal-muted">Официальный портал кооператива · новости, документы, календарь и сервисы садоводов</Paragraph>
 {r.error&&<Alert type="info" message="Сводка появится после подключения серверного API" description={r.error} showIcon style={{marginBottom:16}}/>}
 <Row gutter={[16,16]}>{[['Члены кооператива',r.data?.members],['Зарегистрированные участки',r.data?.plots],['Ближайшие события',r.data?.upcomingEvents],['Неоплаченные начисления, ₽',r.data?.unpaidCharges]].map(([label,value])=><Col xs={24} sm={12} xl={6} key={String(label)}><Card className="portal-stat-card"><Statistic title={String(label)} value={value??'—'}/></Card></Col>)}</Row>
 <Card style={{marginTop:16}} title="Реквизиты кооператива"><Paragraph>{SPK_REQUISITES.fullName}</Paragraph><Paragraph>ИНН {SPK_REQUISITES.inn} · КПП {SPK_REQUISITES.kpp} · ОГРН {SPK_REQUISITES.ogrn}</Paragraph><Paragraph>Кадастровый номер массива: {SPK_REQUISITES.parentMassifCadastral} · Телефон: {SPK_REQUISITES.phone}</Paragraph><Text type="secondary">Для {UNVERIFIED_EMPTY_PLOTS_COUNT} участков статус прав не подтверждён. Они отображаются как UNKNOWN / «Требует проверки»; собственники автоматически не назначаются.</Text></Card>
 <Row gutter={[16,16]} style={{marginTop:16}}><Col xs={24} lg={12}><Card title="Новости кооператива"><Paragraph>Здесь публикуются официальные объявления, решения органов управления и важная информация для садоводов.</Paragraph></Card></Col><Col xs={24} lg={12}><Card title="Обратная связь"><Paragraph>Свяжись с правлением через личный кабинет или чат кооператива.</Paragraph><Text type="secondary">Телефон СПК: {SPK_REQUISITES.phone}</Text></Card></Col></Row></>;
}
function Plots(){return <><Title level={2}>Реестр участков</Title><Resource<Plot> path="plots" title="Участки кооператива" render={items=><Table rowKey="id" dataSource={items} pagination={{pageSize:10}} columns={[{title:'№ участка',dataIndex:'plotNumber'},{title:'Площадь, соток',dataIndex:'areaSotka'},{title:'Статус права',dataIndex:'status',render:(v:PlotLegalStatus)=><Tag color={v==='UNKNOWN'?'gold':'green'}>{v==='UNKNOWN'?'Требует проверки':v}</Tag>},{title:'Кадастровый номер',dataIndex:'cadastralNumber',render:(v:string|null)=>v??'Не указан'}]}/>} /></>;}
function CalendarPage(){return <><Title level={2}>Календарь работ и событий</Title><Resource<EventItem> path="calendar/events" title="Календарь СПК" render={items=><List dataSource={items} renderItem={e=><List.Item><List.Item.Meta title={e.title} description={new Date(e.startsAt).toLocaleString('ru-RU')+' · '+(e.description??'')}/></List.Item>}/>} /></>;}
function ChatPage(){
 const [body,setBody]=useState('');const [refresh,setRefresh]=useState(0);const r=useResource<MessageItem[]>('chat/messages?refresh='+refresh);
 async function send(){const message=body.trim();if(!message)return;try{await api('chat/messages',{method:'POST',body:JSON.stringify({body:message})});setBody('');setRefresh(v=>v+1);}catch{/* Resource error remains visible; server owns authorization. */}}
 return <><Title level={2}>Чат кооператива</Title><Card><List dataSource={r.data??[]} loading={r.loading} locale={{emptyText:'Сообщений пока нет'}} renderItem={m=><List.Item><List.Item.Meta title={m.author?.fullName??'Участник'} description={m.body}/><Text type="secondary">{new Date(m.createdAt).toLocaleString('ru-RU')}</Text></List.Item>}/><Space.Compact style={{width:'100%',marginTop:16}}><Input value={body} onChange={e=>setBody(e.target.value)} onPressEnter={send} placeholder="Написать сообщение"/><Button type="primary" onClick={send} disabled={!body.trim()}>Отправить</Button></Space.Compact>{r.error&&<Alert type="info" message={r.error} style={{marginTop:12}}/>}</Card></>;
}
function Meetings(){return <><Title level={2}>Общие собрания</Title><Alert type="info" showIcon message="Проверка права голоса выполняется сервером" description="Сервер использует неизменяемый снимок MeetingEligibilitySnapshot с canVote = true, проверяет активное членство и обеспечивает один голос участника по каждому пункту повестки." style={{marginBottom:16}}/><Resource<{id:string;title:string;startsAt:string;form:string}> path="meetings" title="Собрания" render={items=><List dataSource={items} renderItem={m=><List.Item><List.Item.Meta title={m.title} description={new Date(m.startsAt).toLocaleString('ru-RU')+' · '+m.form}/></List.Item>}/>} /></>;}
function Documents(){return <><Title level={2}>Документы кооператива</Title><Resource<DocItem> path="documents" title="Реестр документов" render={items=><List dataSource={items} renderItem={d=><List.Item><List.Item.Meta title={d.title} description={d.category}/></List.Item>}/>} /></>;}
function Generic({title,path}:{title:string;path:string}){return <><Title level={2}>{title}</Title><Resource<{id:string;title?:string;name?:string;status?:string}> path={path} title={title} render={items=><List dataSource={items} renderItem={v=><List.Item>{v.title??v.name??v.id}{v.status?<Tag style={{marginLeft:8}}>{v.status}</Tag>:null}</List.Item>}/>} /></>;}
function Page({page}:{page:NavKey}) {
 switch(page){case 'overview':return <Overview/>;case 'plots':return <Plots/>;case 'calendar':return <CalendarPage/>;case 'chat':return <ChatPage/>;case 'documents':return <Documents/>;case 'meetings':return <Meetings/>;
 case 'member':return <Generic title="Кабинет садовода" path="cabinet/member"/>;case 'chair':return <Generic title="Кабинет председателя" path="cabinet/chair"/>;case 'board':return <Generic title="Кабинет правления" path="cabinet/board"/>;case 'accounting':return <Generic title="Кабинет бухгалтера" path="cabinet/accounting"/>;case 'audit':return <Generic title="Кабинет ревизионной комиссии" path="cabinet/audit"/>;case 'billing':return <Generic title="Начисления и оплаты" path="billing/charges"/>;}
}
export default function App(){
 const [session,setSession]=useState<Session|null>(null);const [checking,setChecking]=useState(true);const [page,setPage]=useState<NavKey>('overview');const [collapsed,setCollapsed]=useState(false);
 useEffect(()=>{api<Session>('auth/session').then(setSession).catch(()=>setSession(null)).finally(()=>setChecking(false));},[]);
 const visibleNav=useMemo(()=>nav.filter(n=>!n.permission&&!n.anyPermission||(n.permission?hasPermission(session?.assignedRoles??[],n.permission):n.anyPermission?.some(p=>hasPermission(session?.assignedRoles??[],p)))),[session]);
 const menuItems=useMemo<MenuProps['items']>(()=>visibleNav.map(n=>({key:n.key,icon:n.icon,label:n.label})),[visibleNav]);
 useEffect(()=>{if(!visibleNav.some(n=>n.key===page))setPage('overview');},[visibleNav,page]);
 if(checking)return <div className="portal-login-wrap"><Spin size="large"/></div>;if(!session)return <Login onLogin={setSession}/>;
 async function logout(){try{await api('auth/logout',{method:'POST'});}finally{setSession(null);}}
 return <AntApp><Layout className="portal-shell"><Sider collapsible collapsed={collapsed} onCollapse={setCollapsed} breakpoint="lg" theme="dark" width={260}>
  <div className="portal-brand"><div className="portal-mark">Х1</div>{!collapsed&&<div><div className="portal-brand-title">СПК «Хорошово-1»</div><div className="portal-brand-subtitle">Официальный портал</div></div>}</div>
  <Menu theme="dark" mode="inline" selectedKeys={[page]} items={menuItems} onClick={({key})=>setPage(key as NavKey)}/>
 </Sider><Layout><Header className="portal-header"><Text strong>Портал кооператива</Text><Space><Avatar icon={<UserOutlined/>}/><Text>{session.user?.fullName??session.userId}</Text><Button type="text" icon={<LogoutOutlined/>} onClick={logout}>Выйти</Button></Space></Header><Content className="portal-content"><Page page={page}/></Content></Layout></Layout></AntApp>;
}
