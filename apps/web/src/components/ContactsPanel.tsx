import { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, Space, Tag, Typography, message } from 'antd';
import { dataAdapter } from '../lib/dataAdapter';
import { hasPermission, type RoleCode } from '@spk/permissions';

const { Text } = Typography;
type ContactSettings = Record<string,string> & {phone:string;email:string;hours:string;mapUrl:string;telegramBotUrl:string;snowPhone:string;wastePhone:string};
const DEFAULTS:ContactSettings={phone:'+7 977 828 50 15',email:'spk.horoshovo-1@yandex.ru',hours:'',mapUrl:'https://yandex.ru/maps/?ll=38.8144%2C55.1417&z=14',telegramBotUrl:'https://t.me/SPK_Khoroshovo_Bot',snowPhone:'',wastePhone:''};
export default function ContactsPanel({role}:{role:RoleCode}){
 const [value,setValue]=useState<ContactSettings>(DEFAULTS);const [editing,setEditing]=useState(false);const [busy,setBusy]=useState(false);const canEdit=hasPermission([role],'landing:edit_messengers');
 useEffect(()=>{let active=true;dataAdapter.getContacts<ContactSettings>().then(v=>{if(active)setValue({...DEFAULTS,...v});}).catch(()=>{if(active)setValue(DEFAULTS);});return()=>{active=false;};},[]);
 const safe=(url:string)=>{try{return ['http:','https:'].includes(new URL(url).protocol)}catch{return false}};
 const save=async()=>{setBusy(true);try{if(value.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email))throw new Error('Некорректный e-mail');for(const url of [value.mapUrl,value.telegramBotUrl])if(url&&!safe(url))throw new Error('Разрешены только http:// и https://');await dataAdapter.saveContacts(value);setEditing(false);message.success(dataAdapter.isStatic?'Контакты сохранены локально в браузере.':'Контакты сохранены; изменение записано в аудит.');}catch(e){message.error(e instanceof Error?e.message:'Не удалось сохранить контакты');}finally{setBusy(false);}};
 return <Space direction="vertical" style={{width:'100%'}}>
  <Card size="small" title="Официальные контакты">
   <p>Рабочий телефон: {value.phone?<a href={'tel:'+value.phone.replace(/[^+0-9]/g,'')}>{value.phone}</a>:<Tag color="gold">Ожидает публикации</Tag>}</p>
   <p>E-mail: {value.email?<a href={'mailto:'+value.email}>{value.email}</a>:<Tag color="gold">Ожидает публикации</Tag>}</p>
   <p>Часы работы: {value.hours||'Ожидает публикации'}</p>
   <p>Карта: {safe(value.mapUrl)?<a href={value.mapUrl} target="_blank" rel="noopener noreferrer">Открыть территорию</a>:'Ожидает публикации'}</p>
   <p>Telegram-бот: {safe(value.telegramBotUrl)?<a href={value.telegramBotUrl} target="_blank" rel="noopener noreferrer">Открыть бота</a>:'Ожидает публикации'}</p>
  </Card>
  <Card size="small" title="Подрядчики">
   <p>Вывоз ТКО — ООО «Каширский региональный оператор», договор № КРО2019-9003083.</p>
   <p>Телефон диспетчерской: {value.wastePhone||'Ожидает публикации'}</p>
   <p>Расчистка снега — {value.snowPhone||'служебный контакт ожидает публикации'}</p>
  </Card>
  {dataAdapter.isStatic&&<Alert type="info" showIcon message="Локальное хранение" description="Правки контактов сохраняются только в этом браузере (IndexedDB с fallback на localStorage). На сервер не отправляются."/>}
  {canEdit&&<Button onClick={()=>setEditing(v=>!v)}>{editing?'Свернуть редактор':'Редактировать контакты'}</Button>}
  {editing&&<Card size="small" title="Редактирование">
   <Space direction="vertical" style={{width:'100%'}}>
    <Text>Рабочий телефон</Text><Input value={value.phone} onChange={e=>setValue(v=>({...v,phone:e.target.value}))}/>
    <Text>E-mail</Text><Input value={value.email} onChange={e=>setValue(v=>({...v,email:e.target.value}))}/>
    <Text>Часы работы</Text><Input value={value.hours} onChange={e=>setValue(v=>({...v,hours:e.target.value}))}/>
    <Text>Ссылка на карту</Text><Input value={value.mapUrl} onChange={e=>setValue(v=>({...v,mapUrl:e.target.value}))}/>
    <Text>Telegram-бот</Text><Input value={value.telegramBotUrl} onChange={e=>setValue(v=>({...v,telegramBotUrl:e.target.value}))}/>
    <Text>Телефон расчистки снега</Text><Input value={value.snowPhone} onChange={e=>setValue(v=>({...v,snowPhone:e.target.value}))}/>
    <Text>Телефон диспетчерской ТКО</Text><Input value={value.wastePhone} onChange={e=>setValue(v=>({...v,wastePhone:e.target.value}))}/>
    <Button type="primary" loading={busy} onClick={()=>void save()}>Сохранить</Button>
   </Space>
  </Card>}
 </Space>;
}
