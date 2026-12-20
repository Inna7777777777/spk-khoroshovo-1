import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Card, Input, Select, Slider, Space, Tag, Typography, message } from 'antd';
import { dataAdapter } from '../lib/dataAdapter';

const { Title, Text, Paragraph } = Typography;
type CalendarEvent = { id:string; title:string; date:string; category:string; description:string; target:'calendar'|'meetings'|'billing'|'contacts' };
const monthNames = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const monthIndex:Record<string,number> = {января:0,февраля:1,марта:2,апреля:3,мая:4,июня:5,июля:6,августа:7,сентября:8,октября:9,ноября:10,декабря:11};
function dateKey(date:Date){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');}
function parseDate(value:string):Date|null {
  const valid=(year:number,month:number,day:number)=>{const date=new Date(year,month,day);return date.getFullYear()===year&&date.getMonth()===month&&date.getDate()===day?date:null;};
  const iso=value.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  if(iso) return valid(Number(iso[1]),Number(iso[2])-1,Number(iso[3]));
  const numeric=value.match(/^(\d{1,2})[.](\d{1,2})[.](\d{4})$/);
  if(numeric) return valid(Number(numeric[3]),Number(numeric[2])-1,Number(numeric[1]));
  const ru=value.toLocaleLowerCase('ru-RU').match(/(\d{1,2})\s+([а-яё]+)\s+(\d{4})/);
  if(ru && monthIndex[ru[2]]!==undefined) return valid(Number(ru[3]),monthIndex[ru[2]],Number(ru[1]));
  return null;
}

type MusicEmbed = { provider:'yandex'|'vk'; embedUrl?:string; openUrl:string; kind:'embed'|'open' };
const YANDEX_HOSTS=['music.yandex.ru','music.yandex.by','music.yandex.kz'];
const VK_HOSTS=['vk.com','vk.ru','m.vk.com'];
function safeHttpsUrl(value:string):URL|null{try{const url=new URL(value.trim());return url.protocol==='https:'&&!url.username&&!url.password?url:null;}catch{return null;}}
export function parseMusicPlaylistLink(raw:string):MusicEmbed|null{
 const url=safeHttpsUrl(raw);if(!url)return null;
 const host=url.hostname.toLowerCase();
 if(YANDEX_HOSTS.includes(host)){
  const parts=url.pathname.split('/').filter(Boolean);
  let path='';
  if(parts[0]==='album'&&/^\d+$/.test(parts[1]??'')){
   path='/iframe/#album/'+parts[1];
   if(parts[2]==='track'&&/^\d+$/.test(parts[3]??''))path='/iframe/#track/'+parts[3]+'/'+parts[1];
  }else if(parts[0]==='users'&&parts[1]&&parts[2]==='playlists'&&/^[\w-]+$/.test(parts[3]??'')){path='/iframe/#playlist/'+encodeURIComponent(parts[1])+'/'+encodeURIComponent(parts[3]);}
  else return null;
  return {provider:'yandex',kind:'embed',embedUrl:'https://music.yandex.ru'+path,openUrl:url.toString()};
 }
 if(VK_HOSTS.includes(host)){
  const rawSrc=url.searchParams.get('src');
  if(rawSrc){const nested=safeHttpsUrl(rawSrc);if(nested&&nested.hostname.toLowerCase()==='vk.com'&&nested.pathname.startsWith('/audio_playlist'))return {provider:'vk',kind:'embed',embedUrl:nested.toString(),openUrl:url.toString()};}
  if(url.pathname.startsWith('/audio_playlist')&&url.hash.length>1)return {provider:'vk',kind:'embed',embedUrl:'https://vk.com'+url.pathname+url.search+url.hash,openUrl:url.toString()};
  return {provider:'vk',kind:'open',openUrl:url.toString()};
 }
 return null;
}
function parseMusicInput(raw:string):MusicEmbed|null{
 const trimmed=raw.trim();
 if(trimmed.startsWith('<')){const match=trimmed.match(/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i);if(!match)return null;const src=safeHttpsUrl(match[1]!);if(!src||src.hostname.toLowerCase()!=='vk.com'||!src.pathname.startsWith('/audio_playlist'))return null;return {provider:'vk',kind:'embed',embedUrl:src.toString(),openUrl:src.toString()};}
 return parseMusicPlaylistLink(trimmed);
}
function ExternalMusicPlayer({onLogin}:{onLogin?:()=>void}){
 const [source,setSource]=useState<'site'|'yandex'|'vk'>('site');
 const [raw,setRaw]=useState('');
 const [saved,setSaved]=useState('');
 const [player,setPlayer]=useState<MusicEmbed|null>(null);
 const [needsLogin,setNeedsLogin]=useState(false);
 const [busy,setBusy]=useState(false);
 const local=dataAdapter.isStatic;
 useEffect(()=>{let alive=true;(async()=>{try{const value=await dataAdapter.getMusicPlaylist();if(alive&&value){setSaved(value);const parsed=parseMusicInput(value);if(parsed){setPlayer(parsed);setSource(parsed.provider);setRaw(value);}}}catch{/* optional shared setting */}})();return()=>{alive=false;};},[local]);
 async function save(){const parsed=parseMusicInput(raw);if(!parsed){message.error('Укажи поддерживаемую HTTPS-ссылку на Яндекс Музыку или VK Музыку либо код iframe VK.');return;}const valueToSave=raw.trim().startsWith('<')?(parsed.embedUrl??parsed.openUrl):raw.trim();setBusy(true);setNeedsLogin(false);try{await dataAdapter.saveMusicPlaylist(valueToSave);setSaved(valueToSave);setPlayer(parsed);setSource(parsed.provider);message.success('Плейлист сохранён.');}catch(error){if(error instanceof Error&&['SESSION_EXPIRED','ACCESS_DENIED'].includes(error.message))setNeedsLogin(true);else message.error('Не удалось сохранить плейлист.');}finally{setBusy(false);}}
 return <Card size="small" className="public-external-music-card" title="Плейлисты Яндекс Музыки и VK Музыки">
  <Select aria-label="Источник музыки" value={source} onChange={value=>setSource(value as typeof source)} style={{width:'100%'}} options={[{value:'site',label:'Интернет-радио'},{value:'yandex',label:'Яндекс Музыка'},{value:'vk',label:'VK Музыка'}]}/>
  {source==='site'?<Text type="secondary">Выбери музыкальную платформу, чтобы подключить свой плейлист. Радиостанции доступны выше.</Text>:<>
   <Input value={raw} onChange={event=>setRaw(event.target.value)} placeholder="HTTPS-ссылка на плейлист Яндекс Музыки или VK" aria-label="Подключить свой плейлист"/>
   <Space wrap><Button type="primary" loading={busy} onClick={()=>void save()}>Подключить плейлист</Button>{saved&&<Button onClick={()=>{setRaw(saved);const p=parseMusicInput(saved);if(p)setPlayer(p);}}>Загрузить сохранённый</Button>}</Space>
   {needsLogin&&<Alert type="warning" showIcon message="Для сохранения общего плейлиста портала нужно войти с правами редактирования настроек." action={<Button type="primary" onClick={()=>onLogin?.()}>Войти</Button>}/>}
   {player&&player.provider===source&&player.kind==='embed'&&player.embedUrl&&<iframe className="external-music-iframe" title={player.provider==='yandex'?'Плеер Яндекс Музыки':'Плеер VK Музыки'} src={player.embedUrl} loading="lazy" allow="clipboard-write"/>}
   {player&&player.provider===source&&player.kind==='open'&&<div className="external-music-open-card"><Text>Для этой ссылки VK не предоставлен адрес встраивания. Открой плейлист на официальном сайте.</Text><a href={player.openUrl} target="_blank" rel="noopener noreferrer"><Button type="primary">Открыть в VK Музыке</Button></a></div>}
  </>}
  {local&&<Text type="secondary">В локальном режиме плейлист сохраняется только в этом браузере.</Text>}
 </Card>;
}

export default function PublicCalendarRadio({events=[],onLogin,weather}:{events?:CalendarEvent[];onLogin?:()=>void;weather?:ReactNode}) {
  const today=new Date();
  const [view,setView]=useState(new Date(today.getFullYear(),today.getMonth(),1));
  const [selected,setSelected]=useState(dateKey(today));
  const [activeEvent,setActiveEvent]=useState<CalendarEvent|null>(null);
  const [station,setStation]=useState('paradise');
  const [playing,setPlaying]=useState(false);
  const [volume,setVolume]=useState(35);
  const [streamError,setStreamError]=useState(false);
  const [dachaRequested,setDachaRequested]=useState(false);
  const audioRef=useRef<HTMLAudioElement|null>(null);
  const years=Array.from({length:11},(_,i)=>today.getFullYear()-3+i);
  const calendarEvents=useMemo(()=>{
    const result=new Map<string,CalendarEvent[]>();
    const add=(key:string,event:CalendarEvent)=>result.set(key,[...(result.get(key)??[]),event]);
    events.forEach(event=>{const d=parseDate(event.date);if(d)add(dateKey(d),event);});
    for(let year=view.getFullYear()-1;year<=view.getFullYear()+1;year++){
      for(let month=0;month<12;month++){
        add(dateKey(new Date(year,month,10)),{id:'dues-'+year+'-'+month,title:'Срок оплаты членского взноса',date:'10 число месяца',category:'Платежи',description:'Членский взнос оплачивается не позднее 10-го числа следующего месяца.',target:'billing'});
        const last=new Date(year,month+1,0);
        if(month===10||month===11||month===0||month===1||month===2||month===3){
          for(let day=1;day<=last.getDate();day++){const d=new Date(year,month,day);if(d.getDay()===1)add(dateKey(d),{id:'tko-'+dateKey(d),title:'Вывоз ТКО — зимний график',date:d.toLocaleDateString('ru-RU'),category:'ТКО',description:'Зимний график вывоза ТКО — по понедельникам. Время и возможные изменения уточняются у регионального оператора.',target:'contacts'});}
        }
      }
    }
    return result;
  },[events,view]);
  const year=view.getFullYear(),month=view.getMonth();
  const offset=(new Date(year,month,1).getDay()+6)%7;
  const daysInMonth=new Date(year,month+1,0).getDate();
  const cells=Array.from({length:Math.ceil((offset+daysInMonth)/7)*7},(_,i)=>i-offset+1);
  const selectedEvents=calendarEvents.get(selected)??[];
  const streams=[
    {value:'paradise',label:'Radio Paradise',url:'https://stream.radioparadise.com/aac-320'},
    {value:'groovesalad',label:'SomaFM Groove Salad',url:'https://ice1.somafm.com/groovesalad-128-mp3'},
    {value:'swiss-jazz',label:'Radio Swiss Jazz',url:'https://stream.srg-ssr.ch/m/rsj/mp3_128'},
    {value:'swiss-classic',label:'Radio Swiss Classic',url:'https://stream.srg-ssr.ch/m/rsc_de/mp3_128'},
    {value:'fip',label:'FIP Radio France',url:'https://icecast.radiofrance.fr/fip-midfi.mp3'},
    {value:'dacha',label:'Радио Дача (92,4 FM)',url:''},
  ];
  function chooseStation(value:string){audioRef.current?.pause();setPlaying(false);setStreamError(false);setDachaRequested(false);setStation(value);}
  async function togglePlayback(){
    if(station==='dacha'){
      const popup=window.open('https://www.radiodacha.ru/player.htm','_blank');
      if(popup)popup.opener=null;
      setDachaRequested(!popup);
      setPlaying(false);
      setStreamError(!popup);
      return;
    }
    const audio=audioRef.current;
    if(!audio)return;
    if(playing){audio.pause();setPlaying(false);return;}
    try{await audio.play();setStreamError(false);setPlaying(true);}catch{setStreamError(true);setPlaying(false);}
  }
  function changeVolume(value:number){setVolume(value);if(audioRef.current)audioRef.current.volume=value/100;}
  return <section className="public-calendar-radio-grid">
    <div className="public-calendar-weather-grid">
    <Card className="public-calendar-card" title={<Title level={3}>Календарь событий</Title>}>
      <div className="public-calendar-controls">
        <Button onClick={()=>setView(new Date(year,month-1,1))} aria-label="Предыдущий месяц">‹</Button>
        <Select aria-label="Месяц" value={month} onChange={m=>setView(new Date(year,m,1))} options={monthNames.map((label,value)=>({label,value}))}/>
        <Select aria-label="Год" value={year} onChange={y=>setView(new Date(y,month,1))} options={years.map(value=>({label:String(value),value}))}/>
        <Button onClick={()=>setView(new Date(year,month+1,1))} aria-label="Следующий месяц">›</Button>
        <Button onClick={()=>{setView(new Date(today.getFullYear(),today.getMonth(),1));setSelected(dateKey(today));setActiveEvent(null);}}>Сегодня</Button>
      </div>
      <div className="public-calendar-grid" role="grid" aria-colcount={7} aria-rowcount={Math.ceil(cells.length/7)+1} aria-label={monthNames[month]+' '+year}>
        {['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(day=><strong className="public-calendar-weekday" key={day}>{day}</strong>)}
        {cells.map((day,index)=>{const valid=day>0&&day<=daysInMonth;const key=valid?dateKey(new Date(year,month,day)):'';const has=valid&&(calendarEvents.get(key)?.length??0)>0;return <button key={index} type="button" disabled={!valid} className={`public-calendar-day ${key===selected?'is-selected':''} ${has?'has-events':''} ${valid&&key===dateKey(today)?'is-today':''}`} onClick={()=>{if(valid){setSelected(key);setActiveEvent(null);}}} aria-label={valid?new Date(year,month,day).toLocaleDateString('ru-RU')+(has?', есть события':''):undefined}>{valid?day:''}{has&&<i/>}</button>;})}
      </div>
      <div className="public-calendar-event-list"><strong>События на {new Date(selected+'T12:00:00').toLocaleDateString('ru-RU',{dateStyle:'long'})}</strong>
        {selectedEvents.length?selectedEvents.map(event=><button type="button" key={event.id} className="public-calendar-event" onClick={()=>setActiveEvent(event)}><span>{event.title}</span><Tag color="gold">{event.category}</Tag></button>):<Text type="secondary">На эту дату опубликованных событий нет.</Text>}
      </div>
      {activeEvent&&<div className="public-calendar-detail"><Title level={4}>{activeEvent.title}</Title><Text strong>{activeEvent.date} · {activeEvent.category}</Text><Paragraph>{activeEvent.description}</Paragraph><a href={activeEvent.target==='billing'?'#budget':activeEvent.target==='contacts'?'#contacts':'#meetings'}>Перейти к разделу <span aria-hidden="true">→</span></a></div>}
    </Card>
    {weather && <div className="public-calendar-weather-slot">{weather}</div>}
    </div>
    <Card className="public-radio-card" title={<Title level={3}>Радио и музыка</Title>}>
      <audio ref={audioRef} src={station==='dacha'?undefined:streams.find(s=>s.value===station)?.url} preload="none" onError={()=>{setStreamError(true);setPlaying(false);}} onEnded={()=>setPlaying(false)} />
      <Space direction="vertical" size="middle" style={{width:'100%'}}>
        <Select aria-label="Радиостанция" value={station} onChange={chooseStation} style={{width:'100%'}} options={streams.map(s=>({value:s.value,label:s.label}))}/>
        <Space wrap>
          <Button type="primary" onClick={()=>void togglePlayback()}>{playing?'Пауза':'Играть'}</Button>
          {playing&&<span className="radio-equalizer is-playing" aria-label="Музыка играет"><span/><span/><span/><span/></span>}
        </Space>
        {station==='dacha'&&dachaRequested&&<Alert type="info" showIcon message="Браузер заблокировал открытие плеера. Перейди на официальный сайт Радио Дача." action={<a href="https://www.radiodacha.ru/player.htm" target="_blank" rel="noopener noreferrer"><Button type="primary">Перейти к плееру Радио Дача</Button></a>}/>}
        {streamError&&station!=='dacha'&&<Alert type="warning" showIcon message="Поток не удалось воспроизвести в этом браузере. Попробуй другую станцию."/>}
        <label className="public-radio-volume">Громкость <Slider min={0} max={100} value={volume} onChange={changeVolume}/></label>
        <ExternalMusicPlayer onLogin={onLogin}/>
      </Space>
    </Card>
  </section>;
}
