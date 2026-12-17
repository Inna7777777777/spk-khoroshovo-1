import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Input, Select, Slider, Space, Tag, Typography, message } from 'antd';
import { dataAdapter } from '../lib/dataAdapter';

const { Title, Text, Paragraph } = Typography;
type CalendarEvent = { id:string; title:string; date:string; category:string; description:string; target:'calendar'|'meetings'|'billing'|'contacts' };
const monthNames = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const monthIndex:Record<string,number> = {января:0,февраля:1,марта:2,апреля:3,мая:4,июня:5,июля:6,августа:7,сентября:8,октября:9,ноября:10,декабря:11};
function dateKey(date:Date){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');}
function parseDate(value:string):Date|null {
  const iso=value.match(/^(\\d{4})-(\\d{2})-(\\d{2})/);
  if(iso) return new Date(Number(iso[1]),Number(iso[2])-1,Number(iso[3]));
  const numeric=value.match(/^(\\d{1,2})[.](\\d{1,2})[.](\\d{4})$/);
  if(numeric) return new Date(Number(numeric[3]),Number(numeric[2])-1,Number(numeric[1]));
  const ru=value.toLocaleLowerCase('ru-RU').match(/(\\d{1,2})\\s+([а-яё]+)\\s+(\\d{4})/);
  if(ru && monthIndex[ru[2]]!==undefined) return new Date(Number(ru[3]),monthIndex[ru[2]],Number(ru[1]));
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
  if(parts[0]==='album'&&/^\\d+$/.test(parts[1]??'')){
   path='/iframe/#album/'+parts[1];
   if(parts[2]==='track'&&/^\\d+$/.test(parts[3]??''))path+='/track/'+parts[3];
  }else if(parts[0]==='users'&&parts[1]&&parts[2]==='playlists'&&/^[\\w-]+$/.test(parts[3]??'')){path='/iframe/#playlist/'+encodeURIComponent(parts[1])+'/'+encodeURIComponent(parts[3]);}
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
 if(trimmed.startsWith('<')){const match=trimmed.match(/<iframe\\b[^>]*\\bsrc\\s*=\\s*["']([^"']+)["']/i);if(!match)return null;const src=safeHttpsUrl(match[1]!);if(!src||src.hostname.toLowerCase()!=='vk.com'||!src.pathname.startsWith('/audio_playlist'))return null;return {provider:'vk',kind:'embed',embedUrl:src.toString(),openUrl:src.toString()};}
 return parseMusicPlaylistLink(trimmed);
}
function ExternalMusicPlayer(){
 const [source,setSource]=useState<'site'|'yandex'|'vk'>('site');
 const [raw,setRaw]=useState('');
 const [saved,setSaved]=useState('');
 const [player,setPlayer]=useState<MusicEmbed|null>(null);
 const [needsLogin,setNeedsLogin]=useState(false);
 const [busy,setBusy]=useState(false);
 const local=dataAdapter.isStatic;
 useEffect(()=>{let alive=true;(async()=>{try{const value=local?await dataAdapter.readSnapshot<string>('musicPlaylistLink'):((await dataAdapter.request<{content?:{radioSettings?:{playlistUrl?:string}}}>('public/landing')).content?.radioSettings?.playlistUrl??'');if(alive&&value){setSaved(value);const parsed=parseMusicInput(value);if(parsed)setPlayer(parsed);}}catch{/* optional shared setting */}})();return()=>{alive=false;};},[local]);
 async function save(){const parsed=parseMusicInput(raw);if(!parsed){message.error('Укажи поддерживаемую HTTPS-ссылку на Яндекс Музыку или VK Музыку либо код iframe VK.');return;}setBusy(true);setNeedsLogin(false);try{if(local)await dataAdapter.saveSnapshot('musicPlaylistLink',raw.trim());else await dataAdapter.request('admin/landing/radioSettings',{method:'PATCH',body:JSON.stringify({content:{playlistUrl:raw.trim()}})});setSaved(raw.trim());setPlayer(parsed);setSource(parsed.provider);message.success('Плейлист сохранён.');}catch(error){if(error instanceof Error&&['SESSION_EXPIRED','ACCESS_DENIED'].includes(error.message))setNeedsLogin(true);else message.error('Не удалось сохранить плейлист.');}finally{setBusy(false);}}
 const quickYandex='https://music.yandex.ru/search?text='+encodeURIComponent('Я, ты, он, она');
 const quickVk='https://vk.com/audio?q='+encodeURIComponent('Я, ты, он, она');
 return <Card size="small" className="public-external-music-card" title="Яндекс Музыка и VK Музыка">
  <Select aria-label="Источник музыки" value={source} onChange={value=>setSource(value as typeof source)} style={{width:'100%'}} options={[{value:'site',label:'Радио и мелодии сайта'},{value:'yandex',label:'Яндекс Музыка'},{value:'vk',label:'VK Музыка'}]}/>
  {source==='site'?<Text type="secondary">Выбери «Яндекс Музыка» или «VK Музыка», чтобы подключить свой плейлист. Радио и локальные мелодии сайта работают выше.</Text>:<>
   <Input value={raw} onChange={event=>setRaw(event.target.value)} placeholder="https://music.yandex.ru/album/… или ссылка VK" aria-label="Подключить свой плейлист или трек"/>
   <Space wrap><Button type="primary" loading={busy} onClick={()=>void save()}>Подключить свой плейлист или трек</Button>{saved&&<Button onClick={()=>{setRaw(saved);const p=parseMusicInput(saved);if(p)setPlayer(p);}}>Загрузить сохранённый</Button>}</Space>
   {needsLogin&&<Alert type="warning" showIcon message="Для сохранения общего плейлиста портала нужно войти с правами редактирования настроек." action={<Button type="primary" onClick={()=>window.dispatchEvent(new CustomEvent('spk:open-login'))}>Войти</Button>}/>}
   {player&&player.provider===source&&player.kind==='embed'&&player.embedUrl&&<iframe className="external-music-iframe" title={player.provider==='yandex'?'Плеер Яндекс Музыки':'Плеер VK Музыки'} src={player.embedUrl} loading="lazy" allow="clipboard-write" />}
   {player&&player.provider===source&&player.kind==='open'&&<div className="external-music-open-card"><Text>Для этой ссылки VK не предоставил адрес встраивания с hash. Открой плейлист на официальном сайте.</Text><a href={player.openUrl} target="_blank" rel="noopener noreferrer"><Button type="primary">Открыть в VK Музыке</Button></a></div>}
  </>}
  <div className="external-music-quick-links"><Text strong>Песня «Я, ты, он, она»</Text><Space wrap><a href={quickYandex} target="_blank" rel="noopener noreferrer"><Button>Яндекс Музыка</Button></a><a href={quickVk} target="_blank" rel="noopener noreferrer"><Button>VK Музыка</Button></a></Space></div>
  {local&&<Text type="secondary">В локальном режиме плейлист сохраняется только в этом браузере.</Text>}
 </Card>;
}

export default function PublicCalendarRadio({events=[]}:{events?:CalendarEvent[]}) {
  const today=new Date();
  const [view,setView]=useState(new Date(today.getFullYear(),today.getMonth(),1));
  const [selected,setSelected]=useState(dateKey(today));
  const [activeEvent,setActiveEvent]=useState<CalendarEvent|null>(null);
  const [station,setStation]=useState('paradise');
  const [playing,setPlaying]=useState(false);
  const [volume,setVolume]=useState(35);
  const [streamError,setStreamError]=useState(false);
  const [repeat,setRepeat]=useState(false);
  const [shuffle,setShuffle]=useState(false);
  const audioRef=useRef<HTMLAudioElement|null>(null);
  const audioContextRef=useRef<AudioContext|null>(null);
  const oscillatorsRef=useRef<OscillatorNode[]>([]);
  const gainRef=useRef<GainNode|null>(null);
  const melodyTimerRef=useRef<number|undefined>(undefined);
  const mixIndexRef=useRef(0);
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
    {value:'groovesalad',label:'SomaFM — Groove Salad',url:'https://ice1.somafm.com/groovesalad-128-mp3'},
    {value:'missioncontrol',label:'SomaFM — Mission Control',url:'https://ice1.somafm.com/missioncontrol-128-mp3'},
    {value:'jazz',label:'SomaFM — Smooth Jazz',url:'https://ice1.somafm.com/fluid-128-mp3'},
    {value:'classical',label:'Classical Radio — спокойная классика',url:'https://streams.ilovemusic.de/iloveradio17.mp3'},
    {value:'acoustic',label:'SomaFM — Folk Forward (акустика)',url:'https://ice1.somafm.com/folkfwd-128-mp3'},
    {value:'ambient',label:'SomaFM — Drone Zone (эмбиент)',url:'https://ice1.somafm.com/dronezone-128-mp3'},
    {value:'instrumental',label:'SomaFM — Deep Space One',url:'https://ice1.somafm.com/deepspaceone-128-mp3'},
    {value:'dacha',label:'Радио Дача (92,4 FM)',url:''}
  ];
  function stopGenerated(){if(melodyTimerRef.current!==undefined)window.clearTimeout(melodyTimerRef.current);melodyTimerRef.current=undefined;oscillatorsRef.current.forEach(o=>{try{o.stop();}catch{}});oscillatorsRef.current=[];gainRef.current?.disconnect();gainRef.current=null;}
  async function playGenerated(track:string=station){
    const AudioContextClass=window.AudioContext;
    if(!AudioContextClass)return;
    const context=audioContextRef.current??new AudioContextClass();
    audioContextRef.current=context;
    await context.resume();
    stopGenerated();
    const gain=context.createGain();gain.gain.value=volume/100*0.12;gain.connect(context.destination);gainRef.current=gain;
    const melodies:Record<string,number[]>={local:[174.61,220,261.63,220,196,220,261.63,293.66],'local-piano':[261.63,329.63,392,329.63,293.66,349.23,440,392],'local-bells':[523.25,659.25,783.99,659.25,587.33,698.46,880,783.99],'local-rain':[146.83,196,246.94,196,164.81,220,261.63,220],'local-garden':[261.63,329.63,392,523.25,392,329.63,293.66,349.23],'local-pond':[196,246.94,293.66,392,293.66,246.94,220,261.63],'local-rain-warm':[174.61,207.65,261.63,311.13,261.63,207.65,196,233.08],'local-pine':[146.83,185,220,293.66,220,185,164.81,196],'local-breeze':[220,277.18,329.63,440,329.63,277.18,246.94,293.66]};
    const funMix:number[][]=[[261.63,329.63,392,523.25,493.88,392,329.63,392,440,523.25,587.33,523.25],[293.66,369.99,440,587.33,554.37,440,369.99,440,493.88,587.33,659.25,587.33],[329.63,415.3,493.88,659.25,622.25,493.88,415.3,493.88,523.25,659.25,783.99,659.25]];
    const notes=track==='fun-mix'?funMix[mixIndexRef.current++%funMix.length]!:melodies[track]??melodies.local;
    notes.forEach((frequency,index)=>{const oscillator=context.createOscillator();const voice=context.createGain();oscillator.type=station==='local-bells'||track==='fun-mix'?'triangle':'sine';oscillator.frequency.value=frequency;const at=context.currentTime+index*0.72;voice.gain.setValueAtTime(0.0001,at);voice.gain.linearRampToValueAtTime(volume/100*0.10,at+0.08);voice.gain.exponentialRampToValueAtTime(0.0001,at+0.65);oscillator.connect(voice);voice.connect(gain);oscillator.start(at);oscillator.stop(at+0.7);oscillatorsRef.current.push(oscillator);});
    setPlaying(true);
    melodyTimerRef.current=window.setTimeout(()=>{if(track==='fun-mix')void playGenerated('fun-mix');else if(repeat)void playGenerated(track);else if(shuffle)nextStation();else setPlaying(false);},notes.length*560);
  }
  async function togglePlayback(){
    if(station==='dacha'){setStreamError(true);setPlaying(false);return;}
    if(station.startsWith('local')||station==='fun-mix'){if(playing){stopGenerated();setPlaying(false);}else await playGenerated();return;}
    if(!audioRef.current)return;
    if(playing){audioRef.current.pause();setPlaying(false);}else{try{await audioRef.current.play();setStreamError(false);setPlaying(true);}catch{setStreamError(true);setPlaying(false);}}
  }
  function chooseStation(value:string){if(audioRef.current)audioRef.current.pause();stopGenerated();setPlaying(false);setStreamError(false);setStation(value);}
  function nextStation(){const options=[...streams.map(s=>s.value),'fun-mix','local-garden','local-pond','local-rain-warm','local-pine','local-breeze'];const current=options.indexOf(station);const next=shuffle?options[Math.floor(Math.random()*options.length)]!:options[(current+1)%options.length]!;chooseStation(next);if(next.startsWith('local')||next==='fun-mix')void playGenerated(next);else if(next==='dacha')setStreamError(true);}
  function changeVolume(value:number){setVolume(value);if(gainRef.current)gainRef.current.gain.value=value/100*0.12;if(audioRef.current)audioRef.current.volume=value/100;}
  return <section className="public-calendar-radio-grid">
    <Card className="public-calendar-card" title={<Title level={3}>Календарь событий</Title>}>
      <div className="public-calendar-controls">
        <Button onClick={()=>setView(new Date(year,month-1,1))} aria-label="Предыдущий месяц">‹</Button>
        <Select aria-label="Месяц" value={month} onChange={m=>setView(new Date(year,m,1))} options={monthNames.map((label,value)=>({label,value}))} />
        <Select aria-label="Год" value={year} onChange={y=>setView(new Date(y,month,1))} options={years.map(value=>({label:String(value),value}))}/>
        <Button onClick={()=>setView(new Date(year,month+1,1))} aria-label="Следующий месяц">›</Button>
        <Button onClick={()=>{setView(new Date(today.getFullYear(),today.getMonth(),1));setSelected(dateKey(today));setActiveEvent(null);}}>Сегодня</Button>
      </div>
      <div className="public-calendar-grid" role="grid" aria-label={monthNames[month]+' '+year}>
        {['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(day=><strong className="public-calendar-weekday" key={day}>{day}</strong>)}
        {cells.map((day,index)=>{const valid=day>0&&day<=daysInMonth;const key=valid?dateKey(new Date(year,month,day)):'';const has=valid&&(calendarEvents.get(key)?.length??0)>0;return <button key={index} type="button" disabled={!valid} className={`public-calendar-day ${key===selected?'is-selected':''} ${has?'has-events':''} ${valid&&key===dateKey(today)?'is-today':''}`} onClick={()=>{if(valid){setSelected(key);setActiveEvent(null);}}} aria-label={valid?new Date(year,month,day).toLocaleDateString('ru-RU')+(has?', есть события':''):undefined}>{valid?day:''}{has&&<i/>}</button>;})}
      </div>
      <div className="public-calendar-event-list"><strong>События на {new Date(selected+'T12:00:00').toLocaleDateString('ru-RU',{dateStyle:'long'})}</strong>
        {selectedEvents.length?selectedEvents.map(event=><button type="button" key={event.id} className="public-calendar-event" onClick={()=>setActiveEvent(event)}><span>{event.title}</span><Tag color="gold">{event.category}</Tag></button>):<Text type="secondary">На эту дату опубликованных событий нет.</Text>}
      </div>
      {activeEvent&&<div className="public-calendar-detail"><Title level={4}>{activeEvent.title}</Title><Text strong>{activeEvent.date} · {activeEvent.category}</Text><Paragraph>{activeEvent.description}</Paragraph><a href={activeEvent.target==='billing'?'#budget':activeEvent.target==='contacts'?'#contacts':'#meetings'}>Перейти к разделу <span aria-hidden="true">→</span></a></div>}
    </Card>
    <Card className="public-radio-card" title={<Title level={3}>Радио и музыка</Title>}>
      <audio ref={audioRef} src={station.startsWith('local')||station==='fun-mix'||station==='dacha'?undefined:streams.find(s=>s.value===station)?.url} preload="none" onError={()=>{setStreamError(true);setPlaying(false);}} onEnded={()=>{if(repeat&&audioRef.current){audioRef.current.currentTime=0;void audioRef.current.play().catch(()=>setStreamError(true));}else{setPlaying(false);if(shuffle)nextStation();}}}/>
      <Space direction="vertical" size="middle" style={{width:'100%'}}>
        <Select value={station} onChange={chooseStation} options={[...streams.map(s=>({value:s.value,label:s.label})),{value:'local',label:'Тёплый эмбиент (офлайн)'},{value:'local-piano',label:'Мягкие клавиши (офлайн)'},{value:'local-bells',label:'Хрустальные колокольчики (офлайн)'},{value:'local-rain',label:'Дождливый вечер (офлайн)'},{value:'local-garden',label:'Утро в саду (офлайн)'},{value:'local-pond',label:'Вечер у пруда (офлайн)'},{value:'local-rain-warm',label:'Тёплый дождь (офлайн)'},{value:'local-pine',label:'Сосновый бор (офлайн)'},{value:'local-breeze',label:'Летний бриз (офлайн)'},{value:'fun-mix',label:'Автосмена / Весёлый микс'}]} />
        <Space wrap><Button type="primary" onClick={()=>void togglePlayback()}>{playing?'Пауза':'Играть'}</Button><span className={'radio-equalizer'+(playing?' is-playing':'')} aria-label={playing?'Музыка играет':'Плеер остановлен'}><span/><span/><span/><span/></span><Button onClick={nextStation}>Следующая станция / мелодия</Button><Button type={repeat?'primary':'default'} onClick={()=>setRepeat(v=>!v)}>Повтор: {repeat?'вкл':'выкл'}</Button><Button type={shuffle?'primary':'default'} onClick={()=>setShuffle(v=>!v)}>Перемешивание: {shuffle?'вкл':'выкл'}</Button></Space>
        {streamError&&<div className="public-radio-error" role="status">{station==='dacha'?'Для Радио Дача используй официальный веб-плеер: правообладатель запрещает стороннее встраивание и трансляцию прямого потока.':'Этот поток временно недоступен в браузере (возможны сеть, CORS или региональные ограничения). Переключись на соседнюю станцию или локальную мелодию.'}<Space wrap style={{marginTop:8}}>{station==='dacha'&&<a href="https://www.radiodacha.ru/player.htm" target="_blank" rel="noopener noreferrer"><Button type="primary">Открыть официальный плеер Радио Дача</Button></a>}<Button onClick={nextStation}>Переключиться на другую станцию</Button></Space></div>}
        <label className="public-radio-volume">Громкость <Slider min={0} max={100} value={volume} onChange={changeVolume}/></label>
        {(station.startsWith('local')||station==='fun-mix')&&<Text type="secondary">Оригинальные мелодии генерируются на устройстве после нажатия «Играть». Весёлый микс автоматически меняет ритмичные мажорные темы.</Text>}
        <ExternalMusicPlayer />\n        <Card size="small" title="Песня «Я, ты, он, она»"><Text type="secondary">Официальное прослушивание на музыкальных платформах — без копирования аудиофайла на сайт.</Text><Space wrap style={{marginTop:10}}><a href="https://music.yandex.ru/search?text=%D0%AF%2C%20%D1%82%D1%8B%2C%20%D0%BE%D0%BD%2C%20%D0%BE%D0%BD%D0%B0" target="_blank" rel="noopener noreferrer"><Button>Яндекс Музыка</Button></a><a href="https://vk.com/audio?q=%D0%AF%2C%20%D1%82%D1%8B%2C%20%D0%BE%D0%BD%2C%20%D0%BE%D0%BD%D0%B0" target="_blank" rel="noopener noreferrer"><Button>VK Музыка</Button></a></Space></Card>
      </Space>
    </Card>
  </section>;
}
