import { Button, Card, Col, Row, Space, Typography, Alert } from 'antd';
import CabinetWeatherCalendar from './CabinetWeatherCalendar';

import SiteContacts from './SiteContacts';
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
export default function AdminConsole({onOpen}:{onOpen:(key:string)=>void}){
 return <Space className="portal-content admin-console" direction="vertical" size="large" style={{width:'100%'}}>
  <div><Title level={2}>Кабинет администратора</Title><Text type="secondary">Доступ предоставлен сервером по действующей сессии с ролью ADMIN.</Text></div>
  <Card className="local-nav" title="Просмотр кабинетов и разделов"><Row gutter={[12,12]}>{targets.map(target=><Col xs={24} sm={12} lg={8} key={target.key}><Card size="small" title={target.label} extra={<Button type="link" onClick={()=>onOpen(target.key)}>Открыть</Button>}><Text type="secondary">{target.description}</Text></Card></Col>)}</Row></Card>
  <div className="cabinet-widgets"><CabinetWeatherCalendar/></div>
  <Alert type="info" showIcon message="Административный режим" description="Выбирай кабинет для просмотра и редактирования. Серверные операции должны проходить через проверки полномочий и журнал аудита; переключение не подменяет личность другого пользователя."/><SiteContacts editable/>
  <Card title="Редактирование"><Space wrap>{[['landing','Публичные разделы'],['documents','Документы'],['calendar','Календарь'],['meetings','Собрания'],['appeals','Обращения'],['integrations','Интеграции']].map(([key,label])=><Button key={key} onClick={()=>onOpen(key)}>{label}</Button>)}</Space></Card>
 </Space>;
}
