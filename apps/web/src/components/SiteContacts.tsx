import { useEffect, useState } from 'react';
import { Button, Card, Col, Input, Row, Space, Typography, message } from 'antd';
import { dataAdapter } from '../lib/dataAdapter';
const { Text, Title } = Typography;
type Contact = { id:string; role:string; phone?:string; email?:string };
const defaults:Contact[]=[
 {id:'chair',role:'Председатель',phone:'+7 925 880-32-09',email:'spk_horoshovo-1@mail.ru'},
 {id:'board',role:'Правление',email:'spk.horoshovo-1@yandex.ru'},
 {id:'board-member',role:'Член правления',phone:'+7 915 414 61 61'}
];
export default function SiteContacts({editable=false}:{editable?:boolean}){
 const [items,setItems]=useState<Contact[]>(defaults);const [draft,setDraft]=useState<Contact[]>(defaults);const [busy,setBusy]=useState(false);
 useEffect(()=>{let live=true;void(async()=>{try{let saved:Contact[]|undefined;if(dataAdapter.isStatic){const rows=await dataAdapter.list<Contact>('siteContacts');saved=rows.length?rows:undefined;}else{const result=await dataAdapter.request<any>('public/landing');saved=result.content?.contacts?.items;}if(live&&Array.isArray(saved)&&saved.length){setItems(saved);setDraft(saved);}}catch{/* defaults remain available */}})();return()=>{live=false;};},[]);
 async function save(){setBusy(true);try{if(dataAdapter.isStatic){for(const item of draft)await dataAdapter.save('siteContacts',item);}else await dataAdapter.request('admin/landing/contacts',{method:'PATCH',body:JSON.stringify({content:{items:draft}})});setItems(draft);message.success('Контакты сохранены');}catch(e){message.error(e instanceof Error?e.message:'Не удалось сохранить контакты');}finally{setBusy(false);}}
 return <><Row gutter={[12,12]}>{items.map(item=><Col xs={24} md={12} lg={8} key={item.id}><Card className="public-info-card public-contact-card" title={item.role}>{item.phone&&<Title level={5}><a href={'tel:'+item.phone.replace(/[^+\d]/g,'')}>{item.phone}</a></Title>}{item.email&&<Title level={5}><a href={'mailto:'+item.email}>{item.email}</a></Title>}</Card></Col>)}</Row>{editable&&<Card size="small" title="Редактирование контактов"><Space direction="vertical" style={{width:'100%'}}>{draft.map((item,index)=><Card size="small" key={item.id} title={item.role}><Input value={item.phone??''} placeholder="Телефон" onChange={e=>setDraft(rows=>rows.map((row,i)=>i===index?{...row,phone:e.target.value}:row))}/><Input value={item.email??''} placeholder="Электронная почта" onChange={e=>setDraft(rows=>rows.map((row,i)=>i===index?{...row,email:e.target.value}:row))} style={{marginTop:8}}/></Card>)}</Space><Button type="primary" loading={busy} onClick={()=>void save()} style={{marginTop:12}}>Сохранить контакты</Button><Text type="secondary">Изменения сохраняются через dataAdapter.</Text></Card>}</>;
}