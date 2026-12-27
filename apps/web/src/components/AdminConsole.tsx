import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Input, Modal, Row, Select, Space, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import CabinetWeatherCalendar from './CabinetWeatherCalendar';
import SiteContacts from './SiteContacts';
import GateCameras from './GateCameras';
import { dataAdapter, type AdminRoleCode, type AdminUser, type RegistrationAdminItem } from '../lib/dataAdapter';
const { Title, Text } = Typography;
type Target={key:string;label:string;description:string};
const targets:Target[]=[
 {key:'overview',label:'Обзор',description:'Сводная панель портала'},
 {key:'member',label:'Садовод',description:'Кабинет садовода'},
 {key:'board',label:'Член правления',description:'Работа правления и записи'},
 {key:'chair',label:'Председатель',description:'Кабинет председателя'},
 {key:'audit',label:'Ревизионная комиссия',description:'Источники и журнал аудита'},
 {key:'accounting',label:'Бухгалтер',description:'Сметы, выгрузки и документы'},
 {key:'calendar',label:'Календарь',description:'События и сезонные работы'},
 {key:'chat',label:'Чат',description:'Общие сообщения'},
 {key:'forum',label:'Форум',description:'Темы и обсуждения'},
 {key:'documents',label:'Документы',description:'Реестр и публикация документов'},
 {key:'appeals',label:'Обращения',description:'Заявки и обращения участников'},
 {key:'integrations',label:'Интеграции',description:'1С и Контур.Экстерн'},
 {key:'landing',label:'Публичные разделы',description:'Редактирование содержимого сайта'},
 {key:'contacts',label:'Контакты',description:'Контакты и каналы связи'},
];
const roleLabels:Record<string,string>={ADMIN:'Администратор',GARDENER_MEMBER:'Садовод',USER_NON_MEMBER:'Нечлен СПК',BOARD:'Член правления',CHAIRMAN:'Председатель',AUDITOR:'Ревизионная комиссия',ACCOUNTANT:'Бухгалтер'};
const elevated=new Set(['BOARD','CHAIRMAN','AUDITOR','ACCOUNTANT']);
function verification(value:string|null){return value?<Tag color="gold">Подтверждён</Tag>:<Tag color="default">Не подтверждён</Tag>;}
export default function AdminConsole({onOpen}:{onOpen:(key:string)=>void}){
 const [items,setItems]=useState<RegistrationAdminItem[]>([]);const [loading,setLoading]=useState(false);const [error,setError]=useState('');
 const [users,setUsers]=useState<AdminUser[]>([]);const [usersLoading,setUsersLoading]=useState(false);const [userSaving,setUserSaving]=useState(false);
 const [editingUser,setEditingUser]=useState<AdminUser|null>(null);const [userPhone,setUserPhone]=useState('');const [userName,setUserName]=useState('');const [userPassword,setUserPassword]=useState('');
 const [userRoles,setUserRoles]=useState<AdminRoleCode[]>(['GARDENER_MEMBER']);const [userActiveRole,setUserActiveRole]=useState<AdminRoleCode>('GARDENER_MEMBER');
 const [guestQueue,setGuestQueue]=useState<Array<{id:string;body:string;createdAt:string}>>([]);const [guestQueueLoading,setGuestQueueLoading]=useState(false);
 const allRoles:AdminRoleCode[]=['ADMIN','CHAIRMAN','BOARD','ACCOUNTANT','AUDITOR','GARDENER_MEMBER','USER_NON_MEMBER'];

 const refresh=useCallback(async()=>{setLoading(true);setError('');try{setItems(await dataAdapter.listRegistrationRequests());}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить заявки');}finally{setLoading(false);}},[]);
 useEffect(()=>{void refresh();return dataAdapter.subscribe('registration-requests',()=>void refresh(),30_000);},[refresh]);
 const refreshUsers=useCallback(async()=>{setUsersLoading(true);try{setUsers(await dataAdapter.listAdminUsers());}catch(e){message.error(e instanceof Error?e.message:'Не удалось загрузить пользователей');}finally{setUsersLoading(false);}},[]);
 useEffect(()=>{void refreshUsers();return dataAdapter.subscribe('admin-users',()=>void refreshUsers(),30_000);},[refreshUsers]);
 const refreshGuestQueue=useCallback(async()=>{setGuestQueueLoading(true);try{setGuestQueue(await dataAdapter.request<Array<{id:string;body:string;createdAt:string}>>('admin/guest-chat/messages'));}catch(e){message.error(e instanceof Error?e.message:'Не удалось загрузить очередь гостевого чата');}finally{setGuestQueueLoading(false);}},[]);
 useEffect(()=>{void refreshGuestQueue();},[refreshGuestQueue]);
 async function moderateGuestMessage(id:string,status:'APPROVED'|'REJECTED'){try{await dataAdapter.request('admin/guest-chat/messages/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({status})});message.success(status==='APPROVED'?'Сообщение опубликовано':'Сообщение отклонено');await refreshGuestQueue();}catch(e){message.error(e instanceof Error?e.message:'Не удалось обработать сообщение');}}

 function resetUserForm(){setEditingUser(null);setUserPhone('');setUserName('');setUserPassword('');setUserRoles(['GARDENER_MEMBER']);setUserActiveRole('GARDENER_MEMBER');}
 function editUser(user:AdminUser){setEditingUser(user);setUserPhone(user.phone);setUserName(user.fullName);setUserPassword('');setUserRoles(user.roles);setUserActiveRole(user.activeRole);}
 async function saveUser(){
  const roles=Array.from(new Set([...userRoles,userActiveRole]));
  if(!/^\+79\d{9}$/.test(userPhone.trim())||userName.trim().length<2||userName.trim().length>200||(!editingUser&&(userPassword.length<12||userPassword.length>128))||(userPassword&&(userPassword.length<12||userPassword.length>128))||!roles.length){message.error('Проверь телефон, ФИО и пароль (12–128 символов).');return;}
  setUserSaving(true);
  try{
   const input={phone:userPhone.trim(),fullName:userName.trim(),activeRole:userActiveRole,roles,...(userPassword?{password:userPassword}:{})};
   if(editingUser)await dataAdapter.updateAdminUser(editingUser.id,input);else await dataAdapter.createAdminUser({...input,password:userPassword});
   message.success(editingUser?'Учётная запись обновлена':'Учётная запись создана');resetUserForm();await refreshUsers();
  }catch(e){message.error(e instanceof Error?e.message:'Не удалось сохранить пользователя');}
  finally{setUserSaving(false);}
 }
 const userColumns:ColumnsType<AdminUser>=[
  {title:'ФИО',dataIndex:'fullName',key:'fullName'},
  {title:'Телефон / логин',dataIndex:'phone',key:'phone'},
  {title:'Роли',dataIndex:'roles',key:'roles',render:(roles:AdminRoleCode[])=><Space wrap>{roles.map(role=><Tag key={role}>{roleLabels[role]??role}</Tag>)}</Space>},
  {title:'Активная роль',dataIndex:'activeRole',key:'activeRole',render:(role:AdminRoleCode)=><Tag color="gold">{roleLabels[role]??role}</Tag>},
  {title:'Действия',key:'actions',render:(_,user)=><Button onClick={()=>editUser(user)}>Изменить</Button>}
 ];

 async function decide(item:RegistrationAdminItem,decision:'approve'|'reject'){
  const high=elevated.has(item.requestedRole);
  Modal.confirm({title:decision==='approve'?'Одобрить заявку?':'Отклонить заявку?',content:decision==='approve'?(high?'Заявка запрашивает повышенную роль «'+(roleLabels[item.requestedRole]??item.requestedRole)+'». Подтверди, что выдача этой роли проверена и разрешена. При одобрении сервер выдаст роль только после подтверждения телефона и e-mail.':'После одобрения будет создана учётная запись с ролью «'+(roleLabels[item.requestedRole]??item.requestedRole)+'».'):'Заявка будет отклонена. Это действие нельзя отменить автоматически.',okText:decision==='approve'?(high?'Подтвердить выдачу роли':'Одобрить'):'Отклонить',cancelText:'Отмена',okButtonProps:{danger:decision==='reject'},onOk:async()=>{try{await dataAdapter.decideRegistration(item.id,decision);message.success(decision==='approve'?'Заявка одобрена':'Заявка отклонена');await refresh();}catch(e){message.error(e instanceof Error?e.message:'Не удалось обработать заявку');}}});
 }
 const columns:ColumnsType<RegistrationAdminItem>=[
  {title:'ФИО',dataIndex:'fullName',key:'fullName',render:(value:string|null|undefined)=>value||'Не указано'},
  {title:'Участок',dataIndex:'plotNumber',key:'plotNumber'},
  {title:'Членство',dataIndex:'membershipStatus',key:'membershipStatus',render:(v:string)=>v==='MEMBER'?'Член СПК':v==='NON_MEMBER'?'Не член СПК':'Не указано'},
  {title:'Статус участка',dataIndex:'plotRelation',key:'plotRelation',render:(v:string)=>v==='OWNER'?'Собственник':v==='TENANT'?'Арендатор':v==='FAMILY_MEMBER'?'Член семьи':v==='GARDENER'?'Садовод':'Не указано'},
  {title:'Базовый кабинет',dataIndex:'requestedRole',key:'requestedRole',render:(v:string)=><Text strong>{roleLabels[v]??v}</Text>},
  {title:'Телефон',dataIndex:'phoneVerifiedAt',key:'phone',render:verification},
  {title:'E-mail',dataIndex:'emailVerifiedAt',key:'email',render:verification},
  {title:'Госуслуги',dataIndex:'esiaVerifiedAt',key:'esia',render:verification},
  {title:'Отправка',dataIndex:'deliveryStatus',key:'delivery',render:(value:string|undefined,item:RegistrationAdminItem)=>item.localOnly&&value==='local_demo'?<Tag color="gold">Демо: не отправлялось</Tag>:<Tag>Серверный канал</Tag>},
  {title:'Заявка',dataIndex:'approvalStatus',key:'status',render:(v:string)=><Tag color={v==='approved'?'gold':v==='rejected'?'default':'gold'}>{v==='approved'?'Одобрена':v==='rejected'?'Отклонена':'Ожидает решения'}</Tag>},
  {title:'Дата',dataIndex:'createdAt',key:'createdAt',render:(v:string)=>new Date(v).toLocaleString('ru-RU')},
  {title:'Действия',key:'actions',render:(_,item)=><Space><Button size="small" type="primary" disabled={item.approvalStatus!=='pending_approval'||!item.phoneVerifiedAt||!item.emailVerifiedAt} onClick={()=>decide(item,'approve')}>Одобрить</Button><Button size="small" danger disabled={item.approvalStatus!=='pending_approval'} onClick={()=>decide(item,'reject')}>Отклонить</Button></Space>}
 ];
 return <Space className="portal-content admin-console spk-cabinet-premium" direction="vertical" size="large" style={{width:'100%'}}>
  <div><Title level={2}>Кабинет администратора</Title><Text type="secondary">Доступ предоставлен сервером по действующей сессии с ролью ADMIN.</Text></div>
  <Card title="Управление учётными записями" extra={<Button onClick={()=>void refreshUsers()} loading={usersLoading}>Обновить</Button>}>
   <Space direction="vertical" style={{width:'100%'}} size="middle">
    <Title level={4}>{editingUser?'Изменить пользователя':'Создать пользователя'}</Title>
    <Row gutter={[12,12]}>
     <Col xs={24} md={12}><Input aria-label="Телефон" value={userPhone} onChange={e=>setUserPhone(e.target.value)} placeholder="+79XXXXXXXXX"/></Col>
     <Col xs={24} md={12}><Input aria-label="ФИО" value={userName} onChange={e=>setUserName(e.target.value)} placeholder="Фамилия Имя Отчество"/></Col>
     <Col xs={24} md={12}><Input.Password aria-label="Пароль" value={userPassword} onChange={e=>setUserPassword(e.target.value)} placeholder={editingUser?'Новый пароль (оставь пустым без изменений)':'Пароль — минимум 12 символов'} autoComplete="new-password"/></Col>
     <Col xs={24} md={12}><Select aria-label="Набор ролей" mode="multiple" value={userRoles} onChange={setUserRoles} options={allRoles.map(role=>({value:role,label:roleLabels[role]??role}))} style={{width:'100%'}} placeholder="Роли пользователя"/></Col>
     <Col xs={24} md={12}><Select aria-label="Активная роль" value={userActiveRole} onChange={setUserActiveRole} options={allRoles.map(role=>({value:role,label:roleLabels[role]??role}))} style={{width:'100%'}}/></Col>
    </Row>
    <Space wrap><Button type="primary" loading={userSaving} onClick={()=>void saveUser()}>{editingUser?'Сохранить изменения':'Создать учётную запись'}</Button>{editingUser&&<Button onClick={resetUserForm}>Отмена</Button>}</Space>
    <Text type="secondary">Телефон используется как логин. Пароль не возвращается API и не включается в журнал аудита. При редактировании пустое поле пароля оставляет текущий пароль без изменений.</Text>
    <div className="admin-desktop-table"><Table rowKey="id" loading={usersLoading} columns={userColumns} dataSource={users} scroll={{x:850}} pagination={{pageSize:10}}/></div><div className="admin-mobile-cards">{users.map(user=><div className="admin-mobile-card" key={user.id}><div className="admin-mobile-card-heading"><strong>{user.fullName}</strong><Button size="small" onClick={()=>editUser(user)}>Изменить</Button></div><div className="admin-mobile-card-meta"><span>Телефон: {user.phone}</span><span>Активная роль: <Tag color="gold">{roleLabels[user.activeRole]??user.activeRole}</Tag></span></div><div className="admin-mobile-card-roles">{user.roles.map(role=><Tag key={role}>{roleLabels[role]??role}</Tag>)}</div></div>)}</div>
   </Space>
  </Card>
  <Card title="Заявки на регистрацию" extra={<Button onClick={()=>void refresh()} loading={loading}>Обновить</Button>}>
   <Alert type="info" showIcon message="Проверка заявок" description="Для одобрения обязательны подтверждения телефона и e-mail. Повышенные роли требуют отдельного явного подтверждения администратором. Персональные контакты заявителей в таблице не отображаются." style={{marginBottom:12}}/>
   {dataAdapter.isStatic&&<Alert type="warning" showIcon message="Автономный режим" description="Здесь отображаются только локальные демо-заявки этого браузера. Они не создают учётные записи на сервере." style={{marginBottom:12}}/>}
   {error&&<Alert type="error" message={error} showIcon style={{marginBottom:12}}/>}
   <div className="admin-desktop-table"><Table rowKey="id" size="small" loading={loading} columns={columns} dataSource={items} scroll={{x:1050}} pagination={{pageSize:10}}/></div><div className="admin-mobile-cards">{items.map(item=><div className="admin-mobile-card" key={item.id}><div className="admin-mobile-card-heading"><strong>{item.fullName||'Имя не указано'}</strong><Tag color={item.approvalStatus==='approved'?'gold':item.approvalStatus==='rejected'?'default':'gold'}>{item.approvalStatus==='approved'?'Одобрена':item.approvalStatus==='rejected'?'Отклонена':'Ожидает решения'}</Tag></div><div className="admin-mobile-card-meta"><span>Участок: {item.plotNumber||'—'}</span><span>Членство: {item.membershipStatus==='MEMBER'?'Член СПК':item.membershipStatus==='NON_MEMBER'?'Не член СПК':'Не указано'}</span><span>Отношение к участку: {item.plotRelation==='OWNER'?'Собственник':item.plotRelation==='TENANT'?'Арендатор':item.plotRelation==='FAMILY_MEMBER'?'Член семьи':item.plotRelation==='GARDENER'?'Садовод':'Не указано'}</span><span>Кабинет: {roleLabels[item.requestedRole]??item.requestedRole}</span><span>Телефон: {item.phoneVerifiedAt?'Подтверждён':'Не подтверждён'} · E-mail: {item.emailVerifiedAt?'Подтверждён':'Не подтверждён'}</span><span>Госуслуги: {item.esiaVerifiedAt?'Подтверждены':'Не подтверждены'}</span><span>Канал: {item.localOnly&&item.deliveryStatus==='local_demo'?'Демо: не отправлялось':'Серверный канал'}</span><span>Создана: {new Date(item.createdAt).toLocaleString('ru-RU')}</span></div><Space wrap style={{marginTop:10}}><Button size="small" type="primary" disabled={item.approvalStatus!=='pending_approval'||!item.phoneVerifiedAt||!item.emailVerifiedAt} onClick={()=>decide(item,'approve')}>Одобрить</Button><Button size="small" danger disabled={item.approvalStatus!=='pending_approval'} onClick={()=>decide(item,'reject')}>Отклонить</Button></Space></div>)}</div>
  </Card>
  <Card className="local-nav" title="Просмотр кабинетов и разделов"><Row gutter={[12,12]}>{targets.map(target=><Col xs={24} sm={12} lg={8} key={target.key}><Card size="small" title={target.label} extra={<Button type="link" onClick={()=>onOpen(target.key)}>Открыть</Button>}><Text type="secondary">{target.description}</Text></Card></Col>)}</Row></Card>
  <Card title="Модерация открытого чата" extra={<Button onClick={()=>void refreshGuestQueue()} loading={guestQueueLoading}>Обновить</Button>}>
   <Alert type="info" showIcon message="Гостевые сообщения" description="Сообщения посетителей не публикуются автоматически: сначала проверь содержание, затем одобри или отклони. Внутренние чаты и документы гостям недоступны." style={{marginBottom:12}}/>
   {guestQueue.length===0&&!guestQueueLoading?<Text type="secondary">Новых сообщений на модерации нет.</Text>:guestQueue.map(item=><Card key={item.id} size="small" style={{marginBottom:10}}><Text type="secondary">{new Date(item.createdAt).toLocaleString('ru-RU')}</Text><Typography.Paragraph style={{whiteSpace:'pre-wrap',marginTop:8}}>{item.body}</Typography.Paragraph><Space wrap><Button type="primary" size="small" onClick={()=>void moderateGuestMessage(item.id,'APPROVED')}>Опубликовать</Button><Button danger size="small" onClick={()=>void moderateGuestMessage(item.id,'REJECTED')}>Отклонить</Button></Space></Card>)}
  </Card>
  <Card title="Камеры Центральных и Пожарных ворот"><GateCameras editable/></Card>
  <CabinetWeatherCalendar/>
  <Alert type="info" showIcon message="Административный режим" description="Переключение кабинета не подменяет личность другого пользователя. Серверные операции проходят через проверки полномочий и журнал аудита."/><SiteContacts editable/>
  <Card title="Редактирование"><Space wrap>{[['landing','Публичные разделы'],['documents','Документы'],['calendar','Календарь'],['meetings','Собрания'],['appeals','Обращения'],['integrations','Интеграции']].map(([key,label])=><Button key={key} onClick={()=>onOpen(key)}>{label}</Button>)}</Space></Card>
 </Space>;
}
