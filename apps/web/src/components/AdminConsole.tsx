import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Modal, Row, Space, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import CabinetWeatherCalendar from './CabinetWeatherCalendar';
import SiteContacts from './SiteContacts';
import { dataAdapter, type RegistrationAdminItem } from '../lib/dataAdapter';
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
const roleLabels:Record<string,string>={GARDENER_MEMBER:'Садовод',USER_NON_MEMBER:'Нечлен СПК',BOARD:'Член правления',CHAIRMAN:'Председатель',AUDITOR:'Ревизионная комиссия',ACCOUNTANT:'Бухгалтер'};
const elevated=new Set(['BOARD','CHAIRMAN','AUDITOR','ACCOUNTANT']);
function verification(value:string|null){return value?<Tag color="cyan">Подтверждён</Tag>:<Tag color="default">Не подтверждён</Tag>;}
export default function AdminConsole({onOpen}:{onOpen:(key:string)=>void}){
 const [items,setItems]=useState<RegistrationAdminItem[]>([]);const [loading,setLoading]=useState(false);const [error,setError]=useState('');
 const refresh=useCallback(async()=>{setLoading(true);setError('');try{setItems(await dataAdapter.listRegistrationRequests());}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить заявки');}finally{setLoading(false);}},[]);
 useEffect(()=>{void refresh();return dataAdapter.subscribe('registration-requests',()=>void refresh(),30_000);},[refresh]);
 async function decide(item:RegistrationAdminItem,decision:'approve'|'reject'){
  const high=elevated.has(item.requestedRole);
  Modal.confirm({title:decision==='approve'?'Одобрить заявку?':'Отклонить заявку?',content:decision==='approve'?(high?'Заявка запрашивает повышенную роль «'+(roleLabels[item.requestedRole]??item.requestedRole)+'». Подтверди, что выдача этой роли проверена и разрешена. При одобрении сервер выдаст роль только после подтверждения телефона и e-mail.':'После одобрения будет создана учётная запись с ролью «'+(roleLabels[item.requestedRole]??item.requestedRole)+'».'):'Заявка будет отклонена. Это действие нельзя отменить автоматически.',okText:decision==='approve'?(high?'Подтвердить выдачу роли':'Одобрить'):'Отклонить',cancelText:'Отмена',okButtonProps:{danger:decision==='reject'},onOk:async()=>{try{await dataAdapter.decideRegistration(item.id,decision);message.success(decision==='approve'?'Заявка одобрена':'Заявка отклонена');await refresh();}catch(e){message.error(e instanceof Error?e.message:'Не удалось обработать заявку');}}});
 }
 const columns:ColumnsType<RegistrationAdminItem>=[
  {title:'Участок',dataIndex:'plotNumber',key:'plotNumber'},
  {title:'Желаемый кабинет',dataIndex:'requestedRole',key:'requestedRole',render:(v:string)=><Text strong>{roleLabels[v]??v}</Text>},
  {title:'Телефон',dataIndex:'phoneVerifiedAt',key:'phone',render:verification},
  {title:'E-mail',dataIndex:'emailVerifiedAt',key:'email',render:verification},
  {title:'Госуслуги',dataIndex:'esiaVerifiedAt',key:'esia',render:verification},
  {title:'Отправка',dataIndex:'deliveryStatus',key:'delivery',render:(value:string|undefined,item:RegistrationAdminItem)=>item.localOnly&&value==='local_demo'?<Tag color="gold">Демо: не отправлялось</Tag>:<Tag>Серверный канал</Tag>},
  {title:'Заявка',dataIndex:'approvalStatus',key:'status',render:(v:string)=><Tag color={v==='approved'?'cyan':v==='rejected'?'default':'gold'}>{v==='approved'?'Одобрена':v==='rejected'?'Отклонена':'Ожидает решения'}</Tag>},
  {title:'Дата',dataIndex:'createdAt',key:'createdAt',render:(v:string)=>new Date(v).toLocaleString('ru-RU')},
  {title:'Действия',key:'actions',render:(_,item)=><Space><Button size="small" type="primary" disabled={item.approvalStatus!=='pending_approval'||!item.phoneVerifiedAt||!item.emailVerifiedAt} onClick={()=>decide(item,'approve')}>Одобрить</Button><Button size="small" danger disabled={item.approvalStatus!=='pending_approval'} onClick={()=>decide(item,'reject')}>Отклонить</Button></Space>}
 ];
 return <Space className="portal-content admin-console" direction="vertical" size="large" style={{width:'100%'}}>
  <div><Title level={2}>Кабинет администратора</Title><Text type="secondary">Доступ предоставлен сервером по действующей сессии с ролью ADMIN.</Text></div>
  <Card title="Заявки на регистрацию" extra={<Button onClick={()=>void refresh()} loading={loading}>Обновить</Button>}>
   <Alert type="info" showIcon message="Проверка заявок" description="Для одобрения обязательны подтверждения телефона и e-mail. Повышенные роли требуют отдельного явного подтверждения администратором. Персональные контакты заявителей в таблице не отображаются." style={{marginBottom:12}}/>
   {dataAdapter.isStatic&&<Alert type="warning" showIcon message="Автономный режим" description="Здесь отображаются только локальные демо-заявки этого браузера. Они не создают учётные записи на сервере." style={{marginBottom:12}}/>}
   {error&&<Alert type="error" message={error} showIcon style={{marginBottom:12}}/>}
   <Table rowKey="id" size="small" loading={loading} columns={columns} dataSource={items} scroll={{x:1050}} pagination={{pageSize:10}}/>
  </Card>
  <Card className="local-nav" title="Просмотр кабинетов и разделов"><Row gutter={[12,12]}>{targets.map(target=><Col xs={24} sm={12} lg={8} key={target.key}><Card size="small" title={target.label} extra={<Button type="link" onClick={()=>onOpen(target.key)}>Открыть</Button>}><Text type="secondary">{target.description}</Text></Card></Col>)}</Row></Card>
  <CabinetWeatherCalendar/>
  <Alert type="info" showIcon message="Административный режим" description="Переключение кабинета не подменяет личность другого пользователя. Серверные операции проходят через проверки полномочий и журнал аудита."/><SiteContacts editable/>
  <Card title="Редактирование"><Space wrap>{[['landing','Публичные разделы'],['documents','Документы'],['calendar','Календарь'],['meetings','Собрания'],['appeals','Обращения'],['integrations','Интеграции']].map(([key,label])=><Button key={key} onClick={()=>onOpen(key)}>{label}</Button>)}</Space></Card>
 </Space>;
}
