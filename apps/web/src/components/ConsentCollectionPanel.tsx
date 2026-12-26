import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Checkbox, Divider, Input, List, Space, Spin, Tag, Typography, message } from 'antd';
import { api } from '../lib/api';

const { Title, Paragraph, Text } = Typography;
type OperatorKind = 'SPK';
type Profile = { id:string; operatorKind:OperatorKind; legalName:string; inn:string; ogrn:string; address:string; contact:string; responsible:string; responsibleBasis:string; policyVersion:string; policyUrl:string; status:'DRAFT'|'ACTIVE'|'ARCHIVED' };
type Purpose = { id:string; operatorKind:OperatorKind; code:string; version:string; title:string; purpose:string; dataCategories:string[]; operations:string[]; processingMethods:string[]; legalBasis:string; recipients:string; retention:string; consentTerm:string; withdrawalMethod:string; consentText:string; status:'DRAFT'|'ACTIVE'|'ARCHIVED'; simpleElectronicAllowed:boolean; approvedAt?:string|null };
type RecordItem = { id:string; purposeCode:string; purposeVersion:string; acceptedAt:string; evidenceSnapshot:{operator?:{legalName?:string;inn?:string;ogrn?:string;address?:string;contact?:string;responsible?:string;policyVersion?:string};purpose?:{title?:string;purpose?:string;consentText?:string;retention?:string}}; withdrawal?:{withdrawnAt:string}|null };
type Overview = { operatorKind:OperatorKind; configured:boolean; operator:Profile|null; purposes:Purpose[]; records:RecordItem[] };
type AdminOverview = { profiles:Profile[]; purposes:Purpose[] };
const operatorName='СПК «Хорошово-1»';
const emptyProfile=():Partial<Profile>=>({
 legalName:'Садоводческий потребительский кооператив «Хорошово-1»',
 inn:'7720352009',ogrn:'1167746829579',address:'115408, г. Москва, ул. Борисовские Пруды, д. 46, к. 2, кв. 295',
 contact:'+7 (915) 414-61-61',responsible:'Ответственный за организацию обработки персональных данных не указан',
 responsibleBasis:'Реквизиты документа о назначении ответственного требуют документального подтверждения оператором',
 policyVersion:'2026-12-v1',policyUrl:'/privacy'
});
const comma=(value:string)=>value.split(/[;,\\n]/).map(x=>x.trim()).filter(Boolean);
export default function ConsentCollectionPanel({isAdmin}:{isAdmin:boolean}){
 const kind:OperatorKind='SPK';
 const [data,setData]=useState<Overview|null>(null);
 const [adminData,setAdminData]=useState<AdminOverview|null>(null);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [selected,setSelected]=useState<string[]>([]);
 const [profile,setProfile]=useState<Partial<Profile>>(()=>emptyProfile());
 const [purpose,setPurpose]=useState({code:'',version:'2026-12-v1',title:'',purpose:'',dataCategories:'',operations:'',processingMethods:'',legalBasis:'',recipients:'',retention:'',consentTerm:'',withdrawalMethod:'',consentText:''});
 const [legalReview,setLegalReview]=useState(false);
 const [simpleElectronicAllowed,setSimpleElectronicAllowed]=useState<Record<string,boolean>>({});
 const refresh=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const [own,admin]=await Promise.all([
    api<Overview>('privacy/consents?operator='+kind),
    isAdmin?api<AdminOverview>('admin/privacy/consents').catch(()=>null):Promise.resolve(null)
   ]);
   setData(own);setAdminData(admin);setProfile(admin?.profiles.find(x=>x.operatorKind===kind)??emptyProfile());
  }catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить согласия');}
  finally{setLoading(false);}
 },[isAdmin]);
 useEffect(()=>{void refresh();},[refresh]);
 const saveProfile=async(activate:boolean)=>{
  setBusy(true);setError('');
  try{
   await api('admin/privacy/consents/operator',{method:'PUT',body:JSON.stringify({...profile,operatorKind:kind,activate,legalReviewConfirmed:activate&&legalReview})});
   message.success(activate?'Профиль оператора активирован':'Черновик профиля сохранён');await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить профиль');}
  finally{setBusy(false);}
 };
 const createPurpose=async()=>{
  setBusy(true);setError('');
  try{
   await api('admin/privacy/consents/purposes',{method:'POST',body:JSON.stringify({...purpose,operatorKind:kind,dataCategories:comma(purpose.dataCategories),operations:comma(purpose.operations),processingMethods:comma(purpose.processingMethods)})});
   message.success('Цель сохранена как черновик');setPurpose({code:'',version:'2026-12-v1',title:'',purpose:'',dataCategories:'',operations:'',processingMethods:'',legalBasis:'',recipients:'',retention:'',consentTerm:'',withdrawalMethod:'',consentText:''});await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить цель');}
  finally{setBusy(false);}
 };
 const activatePurpose=async(id:string)=>{
  setBusy(true);setError('');
  try{await api('admin/privacy/consents/purposes/'+id+'/activate',{method:'POST',body:JSON.stringify({legalReviewConfirmed:legalReview,simpleElectronicAllowed:simpleElectronicAllowed[id]===true})});message.success('Цель активирована');await refresh();}
  catch(e){setError(e instanceof Error?e.message:'Не удалось активировать цель');}
  finally{setBusy(false);}
 };
 const accept=async(id:string)=>{
  setBusy(true);setError('');
  try{await api('privacy/consents',{method:'POST',body:JSON.stringify({operatorKind:kind,purposeId:id,confirmed:true})});message.success('Согласие зафиксировано отдельно');setSelected(v=>v.filter(x=>x!==id));await refresh();}
  catch(e){setError(e instanceof Error?e.message:'Не удалось зафиксировать согласие');}
  finally{setBusy(false);}
 };
 const withdraw=async(id:string)=>{
  setBusy(true);setError('');
  try{await api('privacy/consents/'+id+'/withdraw',{method:'POST',body:JSON.stringify({})});message.success('Отзыв зафиксирован');await refresh();}
  catch(e){setError(e instanceof Error?e.message:'Не удалось отозвать согласие');}
  finally{setBusy(false);}
 };
 const existing=new Set((data?.records??[]).filter(r=>!r.withdrawal).map(r=>r.purposeCode+'@'+r.purposeVersion));
 return <Space direction="vertical" size="large" style={{width:'100%'}}>
  <div><Title level={2}>Отдельные согласия на обработку персональных данных</Title><Paragraph type="secondary">Согласия не объединены с регистрацией, членством, договором или подтверждением полномочий. Отказ от необязательной цели не ограничивает права и обязанности, для которых есть самостоятельное законное основание.</Paragraph></div>
  <Card>
   <Space wrap align="center"><Text strong>Оператор:</Text><Text>{operatorName}</Text></Space>
   {error&&<Alert type="error" showIcon message="Ошибка" description={error} style={{marginTop:12}}/>}
   {loading?<Spin/>:<>
    {!data?.configured?<Alert style={{marginTop:12}} type="warning" showIcon message="Сбор согласий этого оператора пока не открыт" description="Профиль оператора не активирован. Согласия не принимаются до заполнения достоверных реквизитов, подтверждения ответственного лица и утверждения конкретных целей, категорий данных, операций, получателей и сроков хранения."/>:
    <>
     <Divider/>
     <Title level={4}>{data.operator?.legalName}</Title>
     <Paragraph>ИНН {data.operator?.inn} · ОГРН {data.operator?.ogrn}<br/>Адрес: {data.operator?.address}<br/>Контакт: {data.operator?.contact}<br/>Ответственный: {data.operator?.responsible}<br/>Редакция политики: {data.operator?.policyVersion}<br/><a href={data.operator?.policyUrl}>Открыть политику обработки персональных данных</a></Paragraph>
     <Alert type="warning" showIcon message="Сведения о назначении ответственного требуют подтверждения" description="В профиле не указаны ФИО и документ о назначении ответственного за организацию обработки персональных данных. Это не блокирует техническую фиксацию добровольных согласий; оператору необходимо подтвердить и внести эти сведения по действующим документам."/>\n     <Alert type="info" showIcon message="Каждая цель — отдельный добровольный выбор" description="Пустые отметки не выбраны заранее. Перед подтверждением прочитай цель, состав данных, операции, правовое основание, получателей и срок хранения."/>
     <List dataSource={data.purposes} locale={{emptyText:'Нет утверждённых целей, для которых согласие необходимо'}} renderItem={p=><List.Item>
      <Space direction="vertical" style={{width:'100%'}}>
       <Text strong>{p.title} · версия {p.version}</Text><Paragraph>{p.purpose}</Paragraph>
       <Text>Категории данных: {p.dataCategories.join('; ')}</Text><Text>Операции: {p.operations.join('; ')}</Text><Text>Способы обработки: {p.processingMethods.join('; ')}</Text>
       <Text>Основание: {p.legalBasis}</Text><Text>Получатели: {p.recipients}</Text><Text>Срок хранения: {p.retention}</Text><Text>Срок действия согласия: {p.consentTerm}</Text><Text>Как отозвать: {p.withdrawalMethod}</Text>
       <Paragraph>{p.consentText}</Paragraph>
       {existing.has(p.code+'@'+p.version)?<Tag color="blue">Действующее согласие уже зафиксировано</Tag>:<Checkbox checked={selected.includes(p.id)} onChange={e=>setSelected(v=>e.target.checked?[...v,p.id]:v.filter(x=>x!==p.id))}>Я добровольно даю отдельное согласие на эту цель</Checkbox>}
       {!existing.has(p.code+'@'+p.version)&&<Button disabled={!selected.includes(p.id)} loading={busy} onClick={()=>void accept(p.id)}>Подтвердить только эту цель</Button>}
      </Space>
     </List.Item>}/>
    </>}
    <Divider/>
    <Title level={4}>Мои решения и отзыв</Title>
    <List dataSource={data?.records??[]} locale={{emptyText:'Согласий пока нет'}} renderItem={r=><List.Item actions={!r.withdrawal?[<Button key="withdraw" danger loading={busy} onClick={()=>void withdraw(r.id)}>Отозвать</Button>]:[]}>
     <Space direction="vertical"><Text strong>{r.evidenceSnapshot.purpose?.title??r.purposeCode} · {r.purposeVersion}</Text><Text type="secondary">Зафиксировано: {new Date(r.acceptedAt).toLocaleString('ru-RU')}</Text>{r.withdrawal&&<Tag>Отозвано: {new Date(r.withdrawal.withdrawnAt).toLocaleString('ru-RU')}</Tag>}</Space>
    </List.Item>}/>
    <Paragraph type="secondary">Отзыв прекращает обработку в той части, где основанием было именно согласие. Обработка, необходимая по закону или договору, может продолжаться на самостоятельном основании; отзыв не удаляет доказательство ранее данного согласия.</Paragraph>
   </>}
  </Card>
  {isAdmin&&<Card title="Настройка оператора и целей · только администратор">
   <Alert type="warning" showIcon message="Базовые цели СПК доступны автоматически" description="Базовые реквизиты и цели уже доступны для приёма отдельных согласий. Изменения профиля и дополнительные цели вноси только по подтверждённым документам; не указывай неподтверждённые сведения."/>
   <Title level={5}>Профиль {operatorName}</Title>
   <Space direction="vertical" style={{width:'100%'}}>
    {(['legalName','inn','ogrn','address','contact','responsible','responsibleBasis','policyVersion','policyUrl'] as const).map(field=><Input key={field} value={profile[field]??''} placeholder={{legalName:'Полное наименование',inn:'ИНН',ogrn:'ОГРН',address:'Адрес оператора',contact:'Контакт оператора',responsible:'Ответственный за организацию обработки ПДн',responsibleBasis:'Документальное основание назначения ответственного',policyVersion:'Версия политики',policyUrl:'Публичная ссылка на утверждённую политику'}[field]} onChange={e=>setProfile(v=>({...v,[field]:e.target.value}))}/>)}
    <Checkbox checked={legalReview} onChange={e=>setLegalReview(e.target.checked)}>Подтверждаю, что реквизиты, полномочия ответственного и правовые документы проверены</Checkbox>
    <Space wrap><Button loading={busy} onClick={()=>void saveProfile(false)}>Сохранить черновик профиля</Button><Button type="primary" disabled={!legalReview} loading={busy} onClick={()=>void saveProfile(true)}>Активировать профиль</Button></Space>
   </Space>
   <Divider/>
   <Title level={5}>Новая цель согласия · черновик</Title>
   <Space direction="vertical" style={{width:'100%'}}>
    <Input placeholder="Код латиницей, например optional_updates" value={purpose.code} onChange={e=>setPurpose(v=>({...v,code:e.target.value}))}/>
    <Input placeholder="Версия цели" value={purpose.version} onChange={e=>setPurpose(v=>({...v,version:e.target.value}))}/>
    <Input placeholder="Краткое название" value={purpose.title} onChange={e=>setPurpose(v=>({...v,title:e.target.value}))}/>
    <Input.TextArea placeholder="Конкретная цель обработки" value={purpose.purpose} onChange={e=>setPurpose(v=>({...v,purpose:e.target.value}))}/>
    <Input.TextArea placeholder="Категории данных через точку с запятой" value={purpose.dataCategories} onChange={e=>setPurpose(v=>({...v,dataCategories:e.target.value}))}/>
    <Input.TextArea placeholder="Операции обработки через точку с запятой" value={purpose.operations} onChange={e=>setPurpose(v=>({...v,operations:e.target.value}))}/>
    <Input.TextArea placeholder="Общее описание способов обработки" value={purpose.processingMethods} onChange={e=>setPurpose(v=>({...v,processingMethods:e.target.value}))}/>
    <Input.TextArea placeholder="Правовое основание, почему требуется именно согласие" value={purpose.legalBasis} onChange={e=>setPurpose(v=>({...v,legalBasis:e.target.value}))}/>
    <Input.TextArea placeholder="Получатели/обработчики и их роль" value={purpose.recipients} onChange={e=>setPurpose(v=>({...v,recipients:e.target.value}))}/>
    <Input placeholder="Срок хранения и событие его исчисления" value={purpose.retention} onChange={e=>setPurpose(v=>({...v,retention:e.target.value}))}/>
    <Input placeholder="Срок действия согласия" value={purpose.consentTerm} onChange={e=>setPurpose(v=>({...v,consentTerm:e.target.value}))}/>
    <Input placeholder="Способ отзыва согласия" value={purpose.withdrawalMethod} onChange={e=>setPurpose(v=>({...v,withdrawalMethod:e.target.value}))}/>
    <Input.TextArea placeholder="Полный отдельный текст согласия" value={purpose.consentText} onChange={e=>setPurpose(v=>({...v,consentText:e.target.value}))}/>
    <Button type="primary" loading={busy} onClick={()=>void createPurpose()}>Сохранить цель как черновик</Button>
   </Space>
   <Divider/>
   <Title level={5}>Сохранённые цели</Title>
   <List dataSource={adminData?.purposes.filter(p=>p.operatorKind===kind)??[]} locale={{emptyText:'Целей пока нет'}} renderItem={p=><List.Item actions={p.status==='DRAFT'?[<Space key="activate" direction="vertical"><Checkbox checked={simpleElectronicAllowed[p.id]===true} onChange={e=>setSimpleElectronicAllowed(v=>({...v,[p.id]:e.target.checked}))}>Для этой цели допустимо простое электронное подтверждение; письменная форма законом не требуется</Checkbox><Button disabled={!legalReview||simpleElectronicAllowed[p.id]!==true} loading={busy} onClick={()=>void activatePurpose(p.id)}>Активировать после правовой проверки</Button></Space>]:[]}>
    <Space direction="vertical"><Text strong>{p.title} · {p.code} · {p.version}</Text><Tag color={p.status==='ACTIVE'?'cyan':'default'}>{p.status==='ACTIVE'?'Активна':'Черновик'}</Tag></Space>
   </List.Item>}/>
  </Card>}
 </Space>;
}
