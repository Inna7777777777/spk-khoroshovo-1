import { useEffect, useState } from 'react';
import { Button, Card, Col, Divider, Input, Row, Space, Typography, message } from 'antd';
import { dataAdapter } from '../lib/dataAdapter';

const { Text, Title } = Typography;
type Contact = { id:string; role:string; phone?:string; email?:string };
type Messenger = { id:'max'|'whatsapp'|'vk'|'telegram'; label:string; url:string|null; note:string };
type BotSettings = { maxUrl:string; whatsappUrl:string };

const defaults:Contact[]=[
  {id:'chair',role:'Председатель',phone:'+7 925 880-32-09',email:'spk_horoshovo-1@mail.ru'},
  {id:'board',role:'Правление',email:'spk.horoshovo-1@yandex.ru',phone:'+7 915 414 61 61'},
];
// Keep the two public office cards canonical: legacy separate board-member rows
// are folded into the single "Правление" card and obsolete values are not rendered.
const normalizeContacts=(_rows:Contact[]):Contact[]=>defaults.map(item=>({...item}));
const fallbackMessengers:Messenger[]=[
  {id:'max',label:'MAX',url:null,note:'Группа СПК «ХОРОШОВО-1» в MAX'},
  {id:'whatsapp',label:'WhatsApp',url:null,note:'Чат СПК «ХОРОШОВО-1» в WhatsApp'},
  {id:'vk',label:'ВКонтакте',url:null,note:'Сообщество СПК «ХОРОШОВО-1» во ВКонтакте'},
  {id:'telegram',label:'Telegram',url:null,note:'Канал СПК «ХОРОШОВО-1» в Telegram'},
];
const isHttps=(value:string)=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}};
const envBots=()=>{const env=import.meta.env as ImportMetaEnv&{VITE_MAX_BOT_PUBLIC_URL?:string;VITE_WHATSAPP_BOT_PUBLIC_URL?:string};return{maxUrl:env.VITE_MAX_BOT_PUBLIC_URL??'',whatsappUrl:env.VITE_WHATSAPP_BOT_PUBLIC_URL??''};};

function ChannelIcon({id}:{id:Messenger['id']}) {
  const common={width:52,height:52,viewBox:'0 0 48 48',role:'img' as const,'aria-label':id};
  if(id==='max')return <svg {...common}>
    <defs><linearGradient id="maxBrandIcon" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#315BFF"/><stop offset="1" stopColor="#6650D9"/></linearGradient></defs>
    <rect x="1" y="1" width="46" height="46" rx="15" fill="url(#maxBrandIcon)"/>
    <path d="M10 13.5A5.5 5.5 0 0 1 15.5 8h17A5.5 5.5 0 0 1 38 13.5v15a5.5 5.5 0 0 1-5.5 5.5H22l-9 6v-7.4a5.5 5.5 0 0 1-3-4.9z" fill="#fff"/>
    <path d="m15 27 5.1-10 4.2 7 4.2-7 4.5 10" fill="none" stroke="#315BFF" strokeWidth="3.1" strokeLinecap="round" strokeLinejoin="round"/>
    <circle cx="34.5" cy="12.5" r="3" fill="#F5C76A"/>
  </svg>;
  if(id==='whatsapp')return <svg {...common}><defs><linearGradient id="waBrand" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#25D366"/><stop offset="1" stopColor="#128C7E"/></linearGradient></defs><circle cx="24" cy="24" r="22" fill="url(#waBrand)"/><path d="M10 38l2.2-7.1A16 16 0 1 1 18 37z" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinejoin="round"/><path d="M17.1 16.1c.7-1.1 1.6-1.1 2.4-.2l2.1 3.3c.4.7.1 1.3-.8 2.2 1.2 2.6 3 4.3 5.7 5.5.8-.9 1.5-1.5 2.2-1.1l3.1 1.9c1 .6 1 1.5.2 2.4-1.3 1.5-3 2-5.1 1.3-6.3-2-11.4-7.2-12.1-12.2-.2-1.2.5-2.3 2.3-3.1z" fill="#fff"/></svg>;
  if(id==='vk')return <svg {...common}><defs><linearGradient id="vkBrand" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#0077FF"/><stop offset="1" stopColor="#0057CC"/></linearGradient></defs><rect x="2" y="2" width="44" height="44" rx="13" fill="url(#vkBrand)"/><text x="24" y="30" textAnchor="middle" fill="#fff" fontSize="18" fontWeight="900" fontStyle="italic" letterSpacing="-1.5">VK</text></svg>;
  return <svg {...common}><defs><linearGradient id="tgBrand" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#2AABEE"/><stop offset="1" stopColor="#229ED9"/></linearGradient></defs><circle cx="24" cy="24" r="22" fill="url(#tgBrand)"/><path d="M10 22.5 36.5 12c1.2-.5 2.3.3 1.9 1.8l-4.5 22c-.3 1.5-1.2 1.8-2.4 1l-7.4-5.5-3.6 3.5c-.4.4-.7.7-1.4.7l.5-7.6 14-12.7c.6-.5-.1-.8-.9-.3L15.4 25.8l-7.2-2.3c-1.5-.5-1.5-1.5 1.8-2.8z" fill="#fff"/></svg>;
}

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

  useEffect(()=>{let live=true;void(async()=>{try{let saved:Contact[]|undefined;if(dataAdapter.isStatic){const rows=await dataAdapter.list<Contact>('siteContacts');saved=rows.length?rows:undefined;}else{const result=await dataAdapter.request<any>('public/landing');saved=result.content?.contacts?.items;}if(live&&Array.isArray(saved)&&saved.length){const normalized=normalizeContacts(saved);setItems(normalized);setDraft(normalized);}}catch{/* verified defaults remain available */}})();return()=>{live=false;};},[]);
  useEffect(()=>{let live=true;void(async()=>{let links=fallbackMessengers;let bots=envBots();try{const staticLinks=await dataAdapter.loadFile<Messenger[]>('messengers.json');if(Array.isArray(staticLinks)&&staticLinks.length)links=staticLinks as Messenger[];}catch{/* use explicit channel cards */}try{if(dataAdapter.isStatic){const saved=await dataAdapter.readSnapshot<{maxUrl?:string;whatsappUrl?:string}>('messengerBotSettings');if(saved)bots={maxUrl:saved.maxUrl??bots.maxUrl,whatsappUrl:saved.whatsappUrl??bots.whatsappUrl};}else{const response=await dataAdapter.request<any>('public/landing');const landing=response.data??response;const c=landing.content??landing;const savedLinks=c.messengerLinks?.items;if(Array.isArray(savedLinks)&&savedLinks.length)links=savedLinks;const rawBots=landing.messengerBots??c.messengerBots;const serverBots=Array.isArray(rawBots)?rawBots:Array.isArray(rawBots?.items)?rawBots.items:[];for(const bot of serverBots){if(bot.id==='max'&&bot.status==='configured'&&typeof bot.url==='string'&&isHttps(bot.url))bots.maxUrl=bot.url;if(bot.id==='whatsapp'&&bot.status==='configured'&&typeof bot.url==='string'&&isHttps(bot.url))bots.whatsappUrl=bot.url;}for(const link of (Array.isArray(savedLinks)?savedLinks:[])){if(link.id==='max'&&typeof link.botUrl==='string'&&isHttps(link.botUrl))bots.maxUrl=link.botUrl;if(link.id==='whatsapp'&&typeof link.botUrl==='string'&&isHttps(link.botUrl))bots.whatsappUrl=link.botUrl;}const local=await dataAdapter.readSnapshot<BotSettings>('messengerBotSettings');if(local)bots={...bots,...local};}}catch{/* no bot URL is invented */}if(live){setMessengers(links);setBotSettings(bots);setBotDraft(bots);}})();return()=>{live=false;};},[]);

  async function save(){setBusy(true);try{if(dataAdapter.isStatic){for(const item of draft)await dataAdapter.save('siteContacts',item);}else await dataAdapter.request('admin/landing/contacts',{method:'PATCH',body:JSON.stringify({content:{items:draft}})});setItems(draft);message.success('Контакты сохранены');}catch(e){message.error(e instanceof Error?e.message:'Не удалось сохранить контакты');}finally{setBusy(false);}}
  async function saveBots(){setBotBusy(true);try{for(const url of [botDraft.maxUrl,botDraft.whatsappUrl])if(url&&!isHttps(url))throw new Error('Для ботов разрешены только HTTPS-ссылки без логина и пароля.');if(dataAdapter.isStatic)await dataAdapter.saveSnapshot('messengerBotSettings',botDraft);else{const response=await dataAdapter.request<any>('public/landing');const landing=response.data??response;const current=Array.isArray(landing.content?.messengerLinks?.items)?landing.content.messengerLinks.items:messengers;const next=current.map((link:Messenger)=>({...link,...(link.id==='max'?{botUrl:botDraft.maxUrl||null}:link.id==='whatsapp'?{botUrl:botDraft.whatsappUrl||null}:{})}));await dataAdapter.request('admin/landing/messengerLinks',{method:'PATCH',body:JSON.stringify({content:{items:next}})});}setBotSettings(botDraft);message.success('Ссылки ботов сохранены');}catch(e){message.error(e instanceof Error?e.message:'Не удалось сохранить ссылки ботов');}finally{setBotBusy(false);}}

  const botCards=[{id:'max',label:'Бот MAX',url:botSettings.maxUrl,field:'maxUrl' as const,action:'Открыть бот MAX'},{id:'whatsapp',label:'Бот WhatsApp',url:botSettings.whatsappUrl,field:'whatsappUrl' as const,action:'Открыть бот WhatsApp'}];
  return <>
    <Row gutter={[16,16]} className="public-contact-grid public-premium-contact-grid">{items.map(item=><Col xs={24} md={12} lg={12} key={item.id}><Card className={`public-info-card public-contact-card contact-${item.id}`} title={<RoleLabel contact={item}/>}>
      {item.phone&&<div className="contact-detail"><span className="contact-detail-label">Телефон</span><a className="contact-phone-link" href={'tel:'+item.phone.replace(/[^+\d]/g,'')}>{item.phone}</a></div>}
      {item.email&&<div className="contact-detail"><span className="contact-detail-label">Электронная почта</span><a className="contact-email-link" href={'mailto:'+item.email}>{item.email}</a></div>}
    </Card></Col>)}</Row>
    <div className="public-messenger-grid public-premium-channel-grid" aria-label="Мессенджеры СПК"><Row gutter={[16,16]}>{(['max','whatsapp','vk','telegram'] as const).map(id=>{const item=messengers.find(row=>row.id===id)??fallbackMessengers.find(row=>row.id===id)!;return <Col xs={24} sm={12} lg={6} key={id}><Card className={`public-messenger-card messenger-${id}`} title={<Space size={12}><span className={`channel-icon channel-icon-${id}`}><ChannelIcon id={id}/></span><span>{item.label}</span></Space>}>{item.note&&<Text>{item.note}</Text>}{item.url&&isHttps(item.url)?<Button type="primary" block href={item.url} target="_blank" rel="noopener noreferrer">Открыть {item.label}</Button>:<Text className="messenger-pending">Ссылка канала ожидает публикации</Text>}</Card></Col>;})}</Row></div>
    <div className="public-bot-grid public-premium-channel-grid" aria-label="Боты СПК"><Row gutter={[16,16]}>{botCards.map(bot=><Col xs={24} md={12} key={bot.id}><Card className={`public-messenger-card public-bot-card messenger-${bot.id}`} title={<Space size={12}><span className={`channel-icon channel-icon-${bot.id}`}><ChannelIcon id={bot.id as Messenger['id']}/></span><span>{bot.label}</span><span className="public-bot-label">БОТ</span></Space>}>{bot.url&&isHttps(bot.url)?<Button type="primary" href={bot.url} target="_blank" rel="noopener noreferrer">{bot.action}</Button>:<><span className="public-bot-status">Ссылка бота ожидает публикации</span>{editable&&<Button size="small" onClick={()=>document.getElementById('messenger-bot-settings')?.scrollIntoView({behavior:'smooth',block:'center'})}>Указать ссылку</Button>}</>}</Card></Col>)}</Row></div>
    {editable&&<Card size="small" className="public-contact-editor" title="Редактирование контактов"><Space direction="vertical" style={{width:'100%'}}>{draft.map((item,index)=><Card size="small" key={item.id} title={item.role}><Input value={item.phone??''} placeholder="Телефон" onChange={e=>setDraft(rows=>rows.map((row,i)=>i===index?{...row,phone:e.target.value}:row))}/><Input value={item.email??''} placeholder="Электронная почта" onChange={e=>setDraft(rows=>rows.map((row,i)=>i===index?{...row,email:e.target.value}:row))} style={{marginTop:8}}/></Card>)}</Space><Button type="primary" loading={busy} onClick={()=>void save()} style={{marginTop:12}}>Сохранить контакты</Button><Text type="secondary">Изменения сохраняются через dataAdapter.</Text>
      <div id="messenger-bot-settings"/><Divider/><Title level={5}>Публикация ссылок ботов</Title>{botCards.map(bot=><div key={bot.id} style={{marginBottom:12}}><Text strong>{bot.label}</Text><Input value={botDraft[bot.field]} placeholder="HTTPS-ссылка будет опубликована после проверки" onChange={e=>setBotDraft(v=>({...v,[bot.field]:e.target.value}))}/></div>)}<Button type="primary" loading={botBusy} onClick={()=>void saveBots()}>Сохранить ссылки ботов</Button>
    </Card>}
  </>;
}
