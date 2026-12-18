import { useEffect, useState } from 'react';
type Props = { onNavigate?: () => void; href?: string };
function formatMoscow(now: Date) {
 const time = new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(now);
 const date = new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short'}).format(now);
 return {time,date};
}
export default function MoscowClock({onNavigate,href='#meetings'}:Props) {
 const [now,setNow]=useState(()=>new Date());
 useEffect(()=>{const timer=window.setInterval(()=>setNow(new Date()),1000);return()=>window.clearInterval(timer);},[]);
 const value=formatMoscow(now);
 return <a className="moscow-clock moscow-clock-link tabular-nums" href={href} onClick={onNavigate?event=>{event.preventDefault();onNavigate();}:undefined} aria-label={`Текущее время в Москве ${value.time}, ${value.date} — перейти к календарю и собраниям`}>
   <span className="moscow-clock-dot" aria-hidden="true" /><time className="moscow-clock-time" dateTime={now.toISOString()}>{value.time}</time>
   <small className="moscow-clock-meta">МСК · {value.date}</small>
 </a>;
}
