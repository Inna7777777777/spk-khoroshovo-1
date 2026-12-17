import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Empty, Input, List, Space, Tabs, Tag, Typography, message } from 'antd';
import { dataAdapter } from '../lib/dataAdapter';

type Entry = { id:string; body:string; createdAt?:string; author?:{fullName?:string}; replyToId?:string|null };
type Props = { onLogin:(target?:'chat'|'forum')=>void };
const CHAT_KEY='public-community-chat-v1';
const FORUM_KEY='public-community-forum-v1';
const { Text }=Typography;

function safeText(value:string){return value.replace(/[\\w.+-]+@[\\w.-]+\\.[A-Za-z]{2,}/g,'[почта скрыта]').replace(/(?:\\+?7|8)[\\s(.-]*\\d{3}[\\s).-]*\\d{3}[\\s.-]*\\d{2}[\\s.-]*\\d{2}/g,'[телефон скрыт').replace(/(?:ул\\.|улица|д\\.|дом)\\s*[^,;\\n]+/gi,'[адрес скрыт]');}
export default function PublicCommunity({onLogin}:Props){
 const [tab,setTab]=useState<'chat'|'forum'>('chat');
 const [chat,setChat]=useState<Entry[]>([]);
 const [topics,setTopics]=useState<Entry[]>([]);
 const [query,setQuery]=useState('');
 const [draft,setDraft]=useState('');
 const [loading,setLoading]=useState(false);
 const [needsAuth,setNeedsAuth]=useState(false);
 const local=dataAdapter.isStatic;
 const load=useCallback(async()=>{
  setLoading(true);setNeedsAuth(false);
  try{
   if(local){
    const [c,f]=await Promise.all([dataAdapter.readSnapshot<Entry[]>(CHAT_KEY),dataAdapter.readSnapshot<Entry[]>(FORUM_KEY)]);
    setChat(Array.isArray(c)?c:[]);setTopics(Array.isArray(f)?f:[]);
   }else{
    const [c,f]=await Promise.all([dataAdapter.request<Entry[]>('chat/general/messages?take=50'),dataAdapter.request<Entry[]>('forum/topics?take=50')]);
    setChat(Array.isArray(c)?c:[]);setTopics(Array.isArray(f)?f:[]);
   }
  }catch(error){if(error instanceof Error&&['SESSION_EXPIRED','UNAUTHENTICATED','ACCESS_DENIED'].includes(error.message))setNeedsAuth(true);else message.error('Не удалось загрузить сообщения и темы.');}
  finally{setLoading(false);}
 },[local]);
 useEffect(()=>{void load();},[load]);
 const rows=tab==='chat'?chat:topics;
 const visible=useMemo(()=>rows.filter(row=>safeText(row.body).toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))),[rows,query]);
 async function submit(){
  const body=draft.trim();if(!body)return;
  setLoading(true);
  try{
   if(local){
    const entry:Entry={id:globalThis.crypto?.randomUUID?.()??String(Date.now()),body,createdAt:new Date().toISOString()};
    if(tab==='chat'){const next=[entry,...chat];setChat(next);await dataAdapter.saveSnapshot(CHAT_KEY,next);}
    else{const next=[entry,...topics];setTopics(next);await dataAdapter.saveSnapshot(FORUM_KEY,next);}
   }else{
    await dataAdapter.request(tab==='chat'?'chat/general/messages':'forum/topics',{method:'POST',body:JSON.stringify({body})});
    await load();
   }
   setDraft('');
  }catch(error){if(error instanceof Error&&['SESSION_EXPIRED','UNAUTHENTICATED','ACCESS_DENIED'].includes(error.message))setNeedsAuth(true);else message.error('Не удалось отправить запись.');}
  finally{setLoading(false);}
 }
 return <section className="public-community-section" id="community">
  <div className="public-section-heading"><div><Text className="public-eyebrow">ОБЩЕНИЕ СОСЕДЕЙ</Text><Typography.Title level={2}>Чат и форум</Typography.Title></div><Tag color={local?'blue':'green'}>{local?'Локальный режим':'Подключение к серверу'}</Tag></div>
  {local&&<Alert type="info" showIcon message="Локальный режим: записи сохраняются только в этом браузере и не видны другим участникам." style={{marginBottom:14}}/>}
  <Card className="public-info-card">
   <Tabs activeKey={tab} onChange={key=>setTab(key as 'chat'|'forum')} items={[{key:'chat',label:'Чат'},{key:'forum',label:'Форум'}]}/>
   <Space direction="vertical" style={{width:'100%'}} size="middle">
    <Input.Search allowClear value={query} onChange={event=>setQuery(event.target.value)} placeholder={tab==='chat'?'Поиск по сообщениям':'Поиск по темам'} aria-label="Поиск по ленте"/>
    {needsAuth&&<Alert type="warning" showIcon message="Для просмотра и публикации в серверном режиме требуется вход." action={<Button type="primary" onClick={()=>onLogin(tab)}>Войти для отправки</Button>}/>}
    <List loading={loading} dataSource={visible} locale={{emptyText:<Empty description={query?'Ничего не найдено':'Пока нет опубликованных записей'}/>}} renderItem={item=><List.Item><div className="community-entry"><div>{tab==='forum'?<strong>{safeText(item.body.split('\\n')[0]??'Тема')}</strong>:null}<p>{safeText(item.body)}</p></div><Text type="secondary">{item.createdAt?new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'}).format(new Date(item.createdAt)):'Локальная запись'}</Text></div></List.Item>}/>
    <Input.TextArea value={draft} onChange={event=>setDraft(event.target.value)} rows={3} maxLength={3000} showCount placeholder={tab==='chat'?'Напиши сообщение соседям…':'Создай тему форума…'} aria-label={tab==='chat'?'Новое сообщение':'Новая тема'}/>
    <Space wrap><Button type="primary" loading={loading} disabled={!draft.trim()||needsAuth} onClick={()=>void submit()}>{tab==='chat'?'Отправить сообщение':'Создать тему'}</Button><Button onClick={()=>void load()}>Обновить</Button>{!local&&needsAuth&&<Button onClick={()=>onLogin(tab)}>Войти для отправки</Button>}</Space>
   </Space>
  </Card>
 </section>;
}
