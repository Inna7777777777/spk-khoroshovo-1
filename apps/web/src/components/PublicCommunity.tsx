import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Empty, Input, Space, Tabs, Tag, Typography, message } from 'antd';
import { dataAdapter } from '../lib/dataAdapter';

type Entry = {
  id:string;
  body:string;
  createdAt?:string;
  author?:{fullName?:string};
  replyToId?:string|null;
  repliesCount?:number;
  lastReplyAt?:string;
  mine?:boolean;
};
type Props = { onLogin:(target?:'chat'|'forum')=>void };
const CHAT_KEY='public-community-chat-v1';
const FORUM_KEY='public-community-forum-v1';
const { Text }=Typography;

function safeText(value:string){
  return value
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g,'[почта скрыта]')
    .replace(/(?:\+?7|8)[\s(.-]*\d{3}[\s).-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}/g,'[телефон скрыт]')
    .replace(/(?:ул\.|улица|д\.|дом)\s*[^,;\n]+/gi,'[адрес скрыт]');
}
function initials(name?:string){const parts=(name??'Сосед').trim().split(/\s+/).filter(Boolean);return (parts.length>1?parts[0]![0]+parts[1]![0]:parts[0]?.slice(0,2)??'С').toLocaleUpperCase('ru');}
function dateLabel(value?:string){if(!value)return 'Только что';const date=new Date(value);return Number.isNaN(date.getTime())?'Недавно':new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}).format(date);}
function topicTitle(body:string){return body.split('\n')[0]?.trim()||'Тема без названия';}
function topicCategory(body:string){const value=body.toLocaleLowerCase('ru');if(/объявлен|важно|собрани|работы|отключен/.test(value))return 'Объявления';if(/вопрос|подскаж|как |где |почему/.test(value))return 'Вопросы';return 'Обсуждение';}

export default function PublicCommunity({onLogin}:Props){
  const [tab,setTab]=useState<'chat'|'forum'>('chat');
  const [chat,setChat]=useState<Entry[]>([]);
  const [topics,setTopics]=useState<Entry[]>([]);
  const [query,setQuery]=useState('');
  const [draft,setDraft]=useState('');
  const [topicTitleDraft,setTopicTitleDraft]=useState('');
  const [newTopic,setNewTopic]=useState(false);
  const [selectedTopic,setSelectedTopic]=useState<Entry|null>(null);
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
        const nextChat=Array.isArray(c)?c:[];
        const nextTopics=Array.isArray(f)?f:[];
        setChat(nextChat);setTopics(nextTopics);
        setSelectedTopic(current=>current?nextTopics.find(item=>item.id===current.id)??current:nextTopics[0]??null);
      }
    }catch(error){
      if(error instanceof Error&&['SESSION_EXPIRED','UNAUTHENTICATED','ACCESS_DENIED'].includes(error.message))setNeedsAuth(true);
      else message.error('Не удалось загрузить сообщения и темы.');
    }finally{setLoading(false);}
  },[local]);

  useEffect(()=>{void load();},[load]);
  const rows=tab==='chat'?chat:topics;
  const visible=useMemo(()=>rows.filter(row=>safeText(row.body).toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))),[rows,query]);

  async function submit(){
    const body=draft.trim();
    if(!body||loading)return;
    if(tab==='forum'&&!topicTitleDraft.trim()&&!newTopic){setNewTopic(true);return;}
    const payload=tab==='forum'?topicTitleDraft.trim()+'\n'+body:body;
    setLoading(true);
    try{
      if(local){
        const entry:Entry={id:globalThis.crypto?.randomUUID?.()??String(Date.now()),body:payload,createdAt:new Date().toISOString(),author:{fullName:'Вы'},mine:true,repliesCount:0};
        if(tab==='chat'){const next=[entry,...chat];setChat(next);await dataAdapter.saveSnapshot(CHAT_KEY,next);}
        else{const next=[entry,...topics];setTopics(next);setSelectedTopic(entry);await dataAdapter.saveSnapshot(FORUM_KEY,next);}
      }else{
        await dataAdapter.request(tab==='chat'?'chat/general/messages':'forum/topics',{method:'POST',body:JSON.stringify({body:payload})});
        await load();
      }
      setDraft('');setTopicTitleDraft('');setNewTopic(false);
    }catch(error){
      if(error instanceof Error&&['SESSION_EXPIRED','UNAUTHENTICATED','ACCESS_DENIED'].includes(error.message))setNeedsAuth(true);
      else message.error('Не удалось отправить запись.');
    }finally{setLoading(false);}
  }

  const chatContent=<div className="community-chat-layout">
    <div className="community-chat-feed" aria-live="polite">
      {visible.length?visible.map(item=>{
        const own=!!item.mine;
        return <article key={item.id} className={`community-message ${own?'is-own':'is-other'}`}>
          {!own&&<span className="community-avatar" aria-hidden="true">{initials(item.author?.fullName)}</span>}
          <div className="community-message-stack">
            <div className="community-message-meta"><strong>{own?'Вы':item.author?.fullName||'Сосед'}</strong><time dateTime={item.createdAt}>{dateLabel(item.createdAt)}</time></div>
            <div className="community-message-bubble">{safeText(item.body)}</div>
          </div>
          {own&&<span className="community-avatar community-avatar-own" aria-hidden="true">ВЫ</span>}
        </article>;
      }):<div className="community-empty"><div className="community-empty-icon">✦</div><strong>{query?'Совпадений не найдено':'Напишите первое сообщение соседям'}</strong><span>{query?'Попробуйте изменить поисковый запрос.':'Здесь можно обсудить новости, задать вопрос и поделиться полезной информацией.'}</span></div>}
    </div>
    <div className="community-composer">
      <Input.TextArea value={draft} onChange={event=>setDraft(event.target.value)} autoSize={{minRows:2,maxRows:5}} maxLength={3000} showCount placeholder="Напишите сообщение соседям…" aria-label="Новое сообщение"/>
      <Button type="primary" loading={loading} disabled={!draft.trim()||needsAuth} onClick={()=>void submit()}>Отправить</Button>
    </div>
  </div>;

  const forumContent=<div className="community-forum-layout">
    <div className="community-topic-list">
      {visible.length?visible.map(item=><button type="button" key={item.id} className={`community-topic-card ${selectedTopic?.id===item.id?'is-selected':''}`} onClick={()=>setSelectedTopic(item)}>
        <div className="community-topic-topline"><Tag color={topicCategory(item.body)==='Объявления'?'gold':topicCategory(item.body)==='Вопросы'?'cyan':'blue'}>{topicCategory(item.body)}</Tag><time>{dateLabel(item.createdAt)}</time></div>
        <strong>{safeText(topicTitle(item.body))}</strong>
        <span className="community-topic-author">{item.author?.fullName||'Участник сообщества'}</span>
        <span className="community-topic-replies">{item.repliesCount??0} ответов · Последнее сообщение: {item.lastReplyAt?dateLabel(item.lastReplyAt):dateLabel(item.createdAt)}</span>
      </button>):<div className="community-empty"><div className="community-empty-icon">☷</div><strong>{query?'Темы не найдены':'Пока нет тем для обсуждения'}</strong><span>Создайте первую тему — она появится в этом списке.</span></div>}
      <Button type="primary" block onClick={()=>{setNewTopic(true);setSelectedTopic(null);}}>Новая тема</Button>
    </div>
    <div className="community-topic-preview">
      {selectedTopic?<><div className="community-topic-preview-head"><Tag color="gold">{topicCategory(selectedTopic.body)}</Tag><time>{dateLabel(selectedTopic.createdAt)}</time></div><Typography.Title level={3}>{safeText(topicTitle(selectedTopic.body))}</Typography.Title><Text type="secondary">Автор: {selectedTopic.author?.fullName||'Участник сообщества'}</Text><p>{safeText(selectedTopic.body.split('\n').slice(1).join('\n')||selectedTopic.body)}</p><div className="community-topic-preview-footer">{selectedTopic.repliesCount??0} ответов</div></>:<Empty description="Выберите тему слева или создайте новую"/>}
    </div>
  </div>;

  return <section className="public-community-section public-section" id="community">
    <div className="public-section-heading"><div><Text className="public-eyebrow">ОБЩЕНИЕ СОСЕДЕЙ</Text><Typography.Title level={2}>Чат и форум</Typography.Title></div><Tag color={local?'cyan':'green'}>{local?'Локальный режим':'Подключение к серверу'}</Tag></div>
    {local&&<div className="community-local-note"><strong>Локальный режим</strong><span>Записи сохраняются только в этом браузере и не видны другим участникам.</span></div>}
    <Card className="public-info-card community-shell">
      <Tabs activeKey={tab} onChange={key=>{setTab(key as 'chat'|'forum');setQuery('');setNewTopic(false);}} items={[{key:'chat',label:'Чат'},{key:'forum',label:'Форум'}]}/>
      <div className="community-toolbar"><Input.Search allowClear value={query} onChange={event=>setQuery(event.target.value)} placeholder={tab==='chat'?'Поиск по сообщениям':'Поиск по темам'} aria-label="Поиск по ленте"/><Button onClick={()=>void load()}>Обновить</Button></div>
      {needsAuth&&<div className="community-auth-panel"><div className="community-auth-icon">↗</div><div><strong>Войдите, чтобы писать</strong><span>Для просмотра и публикации в серверном режиме требуется авторизация.</span></div><Button type="primary" onClick={()=>onLogin(tab)}>Войти</Button></div>}
      {tab==='chat'?chatContent:<>
        {newTopic&&<div className="community-new-topic"><Typography.Title level={4}>Новая тема</Typography.Title><Input value={topicTitleDraft} onChange={event=>setTopicTitleDraft(event.target.value)} maxLength={140} placeholder="Заголовок темы"/><Input.TextArea value={draft} onChange={event=>setDraft(event.target.value)} rows={4} maxLength={3000} placeholder="Опишите вопрос или объявление…"/><Space wrap><Button type="primary" loading={loading} disabled={!topicTitleDraft.trim()||!draft.trim()||needsAuth} onClick={()=>void submit()}>Опубликовать тему</Button><Button onClick={()=>{setNewTopic(false);setDraft('');setTopicTitleDraft('');}}>Отмена</Button></Space></div>}
        {forumContent}
      </>}
    </Card>
  </section>;
}
