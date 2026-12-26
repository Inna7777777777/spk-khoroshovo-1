import { useEffect, useState } from 'react';
import { Button, Card, Col, Divider, Input, Row, Space, Typography, message } from 'antd';
import { dataAdapter } from '../lib/dataAdapter';

const { Text, Title } = Typography;
type Contact = { id:string; role:string; email?:string; note?:string };
type Messenger = { id:'max'|'whatsapp'|'vk'|'telegram'; label:string; url:string|null; note:string };
type BotSettings = { maxUrl:string; whatsappUrl:string };

const defaults:Contact[]=[];
const roleById:Record<string,string>={chair:'Председатель правления',board:'Правление','board-member':'Член правления'};
const normalizeContacts=(rows:Contact[]):Contact[]=>rows.filter(item=>typeof item.id==='string'&&Boolean(roleById[item.id])&&((typeof item.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email))||(typeof item.note==='string'&&item.note.trim().length>0))).map(item=>({id:item.id,role:roleById[item.id],...(typeof item.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email)?{email:item.email.trim().slice(0,254)}:{}),...(typeof item.note==='string'&&item.note.trim()?{note:item.note.trim().slice(0,500)}:{})}));
const fallbackMessengers:Messenger[]=[
  {id:'max',label:'MAX',url:null,note:'Группа СПК «ХОРОШОВО-1» в MAX'},
  {id:'whatsapp',label:'WhatsApp',url:null,note:'Чат СПК «ХОРОШОВО-1» в WhatsApp'},
  {id:'vk',label:'ВКонтакте',url:null,note:'Сообщество СПК «ХОРОШОВО-1» во ВКонтакте'},
  {id:'telegram',label:'Telegram',url:null,note:'Канал СПК «ХОРОШОВО-1» в Telegram'},
];
const isHttps=(value:string)=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}};
const envBots=()=>{const env=import.meta.env as ImportMetaEnv&{VITE_MAX_BOT_PUBLIC_URL?:string;VITE_WHATSAPP_BOT_PUBLIC_URL?:string};return{maxUrl:env.VITE_MAX_BOT_PUBLIC_URL??'',whatsappUrl:env.VITE_WHATSAPP_BOT_PUBLIC_URL??''};};

function RoleLabel({contact}:{contact:Contact}) {
  const tone=contact.id==='chair'||contact.role.toLowerCase().includes('председ')?'chair':'board';
  return <span className={`contact-role-badge contact-role-${tone}`}>{contact.role}</span>;
}

export default function SiteContacts({editable=false}:{editable?:boolean}){
  const [items,setItems]=useState<Contact[]>(defaults);
  const [draft,setDraft]=useState<Contact[]>(defaults);
  const [busy,setBusy]=useState(false);
  const [messengers,setMessengers]=useState<Messenger[]>(fallbackMessengers);
  const [botSettings,setBotSettings]=useState<BotSettings>(envBots());
  const [botDraft,setBotDraft]=useState<BotSettings>(envBots());
  const [botBusy,setBotBusy]=useState(false);

  useEffect(()=>{let live=true;void(async()=>{try{let saved:Contact[]|undefined;if(dataAdapter.isStatic){const rows=await dataAdapter.list<Contact>('siteContacts');saved=rows.length?rows:undefined;}else{const result=await dataAdapter.request<any>('public/landing');saved=result.content?.contacts?.items;}if(live){const normalized=normalizeContacts(Array.isArray(saved)?saved:[]);setItems(normalized);setDraft(normalized);}}catch{/* Do not replace missing server contacts with stale contact details. */}})();return()=>{live=false;};},[]);
  useEffect(()=>{let live=true;void(async()=>{let links=fallbackMessengers;let bots=envBots();try{const staticLinks=await dataAdapter.loadFile<Messenger[]>('messengers.json');if(Array.isArray(staticLinks)&&staticLinks.length)links=staticLinks as Messenger[];}catch{/* use explicit channel cards */}try{if(dataAdapter.isStatic){const saved=await dataAdapter.readSnapshot<{maxUrl?:string;whatsappUrl?:string}>('messengerBotSettings');if(saved)bots={maxUrl:saved.maxUrl??bots.maxUrl,whatsappUrl:saved.whatsappUrl??bots.whatsappUrl};}else{const response=await dataAdapter.request<any>('public/landing');const landing=response.data??response;const c=landing.content??landing;const savedLinks=c.messengerLinks?.items;if(Array.isArray(savedLinks)&&savedLinks.length)links=savedLinks;const rawBots=landing.messengerBots??c.messengerBots;const serverBots=Array.isArray(rawBots)?rawBots:Array.isArray(rawBots?.items)?rawBots.items:[];for(const bot of serverBots){if(bot.id==='max'&&bot.status==='configured'&&typeof bot.url==='string'&&isHttps(bot.url))bots.maxUrl=bot.url;if(bot.id==='whatsapp'&&bot.status==='configured'&&typeof bot.url==='string'&&isHttps(bot.url))bots.whatsappUrl=bot.url;}for(const link of (Array.isArray(savedLinks)?savedLinks:[])){if(link.id==='max'&&typeof link.botUrl==='string'&&isHttps(link.botUrl))bots.maxUrl=link.botUrl;if(link.id==='whatsapp'&&typeof link.botUrl==='string'&&isHttps(link.botUrl))bots.whatsappUrl=link.botUrl;}const local=await dataAdapter.readSnapshot<BotSettings>('messengerBotSettings');if(local)bots={...bots,...local};}}catch{/* no bot URL is invented */}if(live){setMessengers(links);setBotSettings(bots);setBotDraft(bots);}})();return()=>{live=false;};},[]);

  async function save(){const safeDraft=normalizeContacts(draft);setBusy(true);try{if(dataAdapter.isStatic){for(const item of safeDraft)await dataAdapter.save('siteContacts',item);}else await dataAdapter.request('admin/landing/contacts',{method:'PATCH',body:JSON.stringify({content:{items:safeDraft}})});setItems(safeDraft);setDraft(safeDraft);message.success('Контакты сохранены');}catch(e){message.error(e instanceof Error?e.message:'Не удалось сохранить контакты');}finally{setBusy(false);}}
  async function saveBots(){setBotBusy(true);try{for(const url of [botDraft.maxUrl,botDraft.whatsappUrl])if(url&&!isHttps(url))throw new Error('Для ботов разрешены только HTTPS-ссылки без логина и пароля.');if(dataAdapter.isStatic)await dataAdapter.saveSnapshot('messengerBotSettings',botDraft);else{const response=await dataAdapter.request<any>('public/landing');const landing=response.data??response;const current=Array.isArray(landing.content?.messengerLinks?.items)?landing.content.messengerLinks.items:messengers;const next=current.map((link:Messenger)=>({...link,...(link.id==='max'?{botUrl:botDraft.maxUrl||null}:link.id==='whatsapp'?{botUrl:botDraft.whatsappUrl||null}:{})}));await dataAdapter.request('admin/landing/messengerLinks',{method:'PATCH',body:JSON.stringify({content:{items:next}})});}setBotSettings(botDraft);message.success('Ссылки ботов сохранены');}catch(e){message.error(e instanceof Error?e.message:'Не удалось сохранить ссылки ботов');}finally{setBotBusy(false);}}

  const botCards=[{id:'max',label:'Бот MAX',url:botSettings.maxUrl,field:'maxUrl' as const,action:'Открыть бот MAX'},{id:'whatsapp',label:'Бот WhatsApp',url:botSettings.whatsappUrl,field:'whatsappUrl' as const,action:'Открыть бот WhatsApp'}];
  const publishedContacts=items.filter(item=>Boolean(item.email)||Boolean(item.note));
  const publishedMessengers=messengers.filter(item=>Boolean(item.url)&&isHttps(item.url!));
  const publishedBots=botCards.filter(bot=>Boolean(bot.url)&&isHttps(bot.url!));
  return <>
    <Row gutter={[20,20]} className="public-contact-grid public-premium-contact-grid">{publishedContacts.length?publishedContacts.map(item=><Col xs={24} md={12} lg={12} key={item.id}><Card className={`public-info-card public-contact-card contact-${item.id}`} title={<RoleLabel contact={item}/>}>
      {item.email&&<div className="contact-detail"><span className="contact-detail-label">ЭЛЕКТРОННАЯ ПОЧТА</span><a className="contact-email-link" href={'mailto:'+item.email}>{item.email}</a></div>}{item.note&&<p className="contact-note">{item.note}</p>}
    </Card></Col>):<div className="public-channel-empty"><strong>Контактные данные пока не опубликованы</strong><span>Публикуется только официальный адрес электронной почты кооператива. Личные номера телефонов не размещаются.</span></div>}</Row>
    {publishedMessengers.length>0?<div className="public-messenger-grid public-premium-channel-grid" aria-label="Опубликованные официальные каналы"><Row gutter={[18,18]}>{publishedMessengers.map((item,index)=>{const label=item.id==='vk'?'ВКонтакте':item.label;return <Col xs={24} sm={12} lg={6} key={item.id}><Card className={`public-messenger-card public-channel-card messenger-${item.id}`}><div className="channel-card-heading"><span className="channel-index">{String(index+1).padStart(2,'0')}</span><span className="channel-overline">ОФИЦИАЛЬНЫЙ КАНАЛ</span><Title level={4}>{label}</Title></div>{item.note&&<Text>{item.note}</Text>}<Button type="primary" block href={item.url!} target="_blank" rel="noopener noreferrer">Открыть {label}</Button></Card></Col>;})}</Row></div>:<div className="public-channel-empty"><strong>Официальные каналы связи не подключены</strong><span>На сайте отображаются только опубликованные HTTPS-ссылки.</span></div>}
    {publishedBots.length>0?<div className="public-bot-grid public-premium-channel-grid" aria-label="Подключённые автоматические помощники"><Row gutter={[18,18]}>{publishedBots.map(bot=><Col xs={24} md={12} key={bot.id}><Card className={`public-messenger-card public-bot-card messenger-${bot.id}`}><div className="bot-card-heading"><span className="public-bot-label">БОТ</span><Title level={4}>{bot.label}</Title></div><Text>{bot.id==='max'?'Помощник для автоматизированных обращений и навигации в MAX.':'Помощник для автоматизированных обращений через WhatsApp.'}</Text><Button type="primary" href={bot.url!} target="_blank" rel="noopener noreferrer">{bot.action}</Button></Card></Col>)}</Row></div>:<div className="public-channel-empty"><strong>Автоматические помощники не подключены</strong><span>Ссылки на ботов появятся после настройки и проверки.</span></div>}
    {editable&&<Card size="small" className="public-contact-editor" title="Редактирование контактов"><Space direction="vertical" style={{width:'100%'}}>{draft.map((item,index)=><Card size="small" key={item.id} title={item.role||'Новый контакт'}><Input value={item.role} placeholder="Должность / название контакта" onChange={e=>setDraft(rows=>rows.map((row,i)=>i===index?{...row,role:e.target.value}:row))}/><Input value={item.email??''} placeholder="Электронная почта" onChange={e=>setDraft(rows=>rows.map((row,i)=>i===index?{...row,email:e.target.value}:row))} style={{marginTop:8}}/></Card>)}{draft.length===0&&<Text type="secondary">Контактов пока нет. Добавь первую запись.</Text>}</Space><Space wrap style={{marginTop:12}}><Button onClick={()=>setDraft(rows=>rows.some(row=>row.id==='board-member')?rows:[...rows,{id:'board-member',role:'Член правления'}])}>Добавить контакт</Button><Button type="primary" loading={busy} onClick={()=>void save()}>Сохранить контакты</Button></Space><Text type="secondary">В публичной части показываются только утверждённые общие роли и официальный адрес СПК. Личные телефоны и ФИО не публикуются.</Text>
      <div id="messenger-bot-settings"/><Divider/><Title level={5}>Публикация ссылок ботов</Title>{botCards.map(bot=><div key={bot.id} style={{marginBottom:12}}><Text strong>{bot.label}</Text><Input value={botDraft[bot.field]} placeholder="HTTPS-ссылка будет опубликована после проверки" onChange={e=>setBotDraft(v=>({...v,[bot.field]:e.target.value}))}/></div>)}<Button type="primary" loading={botBusy} onClick={()=>void saveBots()}>Сохранить ссылки ботов</Button>
    </Card>}
  </>;
}
