import { useEffect, useState } from 'react';
import { Alert, Button, Card, Checkbox, DatePicker, Form, Input, message, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../lib/api';

type Role = 'ADMIN' | 'CHAIRMAN' | 'BOARD' | 'ACCOUNTANT' | 'AUDITOR';
type UserOption = { id: string; fullName: string; phone: string };
type Membership = { id:string; userId:string; status:string; joinedAt:string; endedAt?:string|null; protocolRef?:string|null; exitProtocolRef?:string|null; memberBookNo?:string|null; user?:UserOption };
type Appointment = {
  id: string; userId: string; role: Role; status: 'PENDING'|'AWAITING_CONFIRMATION'|'APPROVED'|'REJECTED'|'REVOKED';
  basisDocument: string; protocolDate: string; validFrom: string; validTo: string;
  submittedAt: string; reviewNote?: string|null; evidenceType?: 'ORIGINAL'|'CERTIFIED_COPY'|null; evidenceCheckedAt?: string|null; user?: UserOption;
};
const roleLabels: Record<Role,string> = { ADMIN:'Технический администратор (по решению Общего собрания)', CHAIRMAN:'Председатель', BOARD:'Член Правления', ACCOUNTANT:'Бухгалтер', AUDITOR:'Член ревизионной комиссии / ревизор' };
const statusLabels: Record<Appointment['status'],string> = { PENDING:'Ожидает проверки оригинала / заверенной копии', AWAITING_CONFIRMATION:'Ожидает личного подтверждения документов', APPROVED:'Активно в пределах срока полномочий', REJECTED:'Отклонено', REVOKED:'Отозвано' };
const fmt = (value:string) => new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeZone:'UTC'}).format(new Date(value));

export default function RoleAppointmentsPanel() {
  const [users,setUsers]=useState<UserOption[]>([]);
  const [rows,setRows]=useState<Appointment[]>([]);
  const [memberships,setMemberships]=useState<Membership[]>([]);
  const [membershipForm]=Form.useForm();
  const [membershipExitForm]=Form.useForm();
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [form]=Form.useForm();
  async function refresh() {
    setLoading(true); setError('');
    try {
      const [u,a,m]=await Promise.all([api<UserOption[]>('admin/users'),api<Appointment[]>('admin/role-appointments'),api<Membership[]>('admin/memberships')]);
      setUsers(u); setRows(a); setMemberships(m);
    } catch(e) { setError(e instanceof Error?e.message:'Не удалось загрузить подтверждения'); }
    finally { setLoading(false); }
  }
  useEffect(()=>{void refresh();},[]);
  async function submit(values:any) {
    setSaving(true);
    try {
      await api('admin/role-appointments',{method:'POST',body:JSON.stringify({
        userId:values.userId, role:values.role, basisDocument:values.basisDocument,
        protocolDate:values.protocolDate.format('YYYY-MM-DD'), validFrom:values.validFrom.format('YYYY-MM-DD'), validTo:values.validTo.format('YYYY-MM-DD'),
      })});
      form.resetFields(); message.success('Основание зарегистрировано и ожидает проверки'); await refresh();
    } catch(e) { message.error(e instanceof Error?e.message:'Не удалось сохранить основание'); }
    finally { setSaving(false); }
  }
  async function confirmMembership(values:any) {
    try {
      await api('admin/memberships/'+values.userId+'/confirm',{method:'POST',body:JSON.stringify({protocolRef:values.protocolRef,joinedAt:values.joinedAt.format('YYYY-MM-DD'),memberBookNo:values.memberBookNo})});
      membershipForm.resetFields(); message.success('Членство подтверждено по реквизитам решения Общего собрания'); await refresh();
    } catch(e) { message.error(e instanceof Error?e.message:'Не удалось подтвердить членство'); }
  }
  async function exitMembership(values:any) {
    const membership=memberships.find(item=>item.id===values.membershipId);
    if (!membership || membership.status!=='ACTIVE') { message.error('Выбери действующее членство'); return; }
    try {
      await api('admin/memberships/'+membership.id+'/exit',{method:'POST',body:JSON.stringify({protocolRef:values.protocolRef,endedAt:values.endedAt.format('YYYY-MM-DD')})});
      membershipExitForm.resetFields(); message.success('Прекращение членства зарегистрировано; история приёма сохранена'); await refresh();
    } catch(e) { message.error(e instanceof Error?e.message:'Не удалось зарегистрировать прекращение членства'); }
  }
  async function decide(id:string,decision:'approve'|'reject'|'revoke',evidence?:{evidenceType?:'ORIGINAL'|'CERTIFIED_COPY';evidenceChecked?:true;note?:string}) {
    const result=await api<Appointment>('admin/role-appointments/'+id+'/'+decision,{method:'POST',body:JSON.stringify(evidence??{})});
    message.success(decision==='approve'?(result.status==='AWAITING_CONFIRMATION'?'Решение принято; ждём личного подтверждения документов':'Полномочие активировано'):decision==='reject'?'Заявка отклонена':'Подтверждение отозвано');
    await refresh();
  }
  function requestRejection(id:string) {
    let note='';
    Modal.confirm({
      title:'Причина отклонения заявки',
      okText:'Отклонить заявку',
      cancelText:'Отмена',
      content:<Input.TextArea rows={4} maxLength={2000} placeholder="Укажи конкретную причину отклонения" onChange={event=>{note=event.target.value;}}/>,
      onOk:async()=>{
        if(note.trim().length<3){message.error('Укажи причину отклонения (не менее 3 символов).');throw new Error('REJECTION_REASON_REQUIRED');}
        try{await decide(id,'reject',{note});}
        catch(error){message.error(error instanceof Error?error.message:'Не удалось отклонить заявку');throw error;}
      },
    });
  }
  function requestApproval(id:string) {
    let evidenceType:'ORIGINAL'|'CERTIFIED_COPY'='ORIGINAL';
    let evidenceChecked=false;
    Modal.confirm({
      title:'Ручная сверка документа-основания',
      okText:'Подтвердить сверку и одобрить',
      cancelText:'Отмена',
      content:<Space direction="vertical">
        <Typography.Text>Сверь представленный документ с оригиналом или надлежащим образом заверенной копией. Одобрение без фактической сверки недоступно.</Typography.Text>
        <Select defaultValue="ORIGINAL" style={{width:280}} options={[{value:'ORIGINAL',label:'Оригинал'},{value:'CERTIFIED_COPY',label:'Заверенная копия'}]} onChange={value=>{evidenceType=value as 'ORIGINAL'|'CERTIFIED_COPY';}}/>
        <Checkbox onChange={event=>{evidenceChecked=event.target.checked;}}>Подтверждаю, что лично сверил документ и реквизиты.</Checkbox>
      </Space>,
      onOk:async()=>{
        if(!evidenceChecked){message.error('Отметь факт личной сверки документа.');throw new Error('ROLE_EVIDENCE_VERIFICATION_REQUIRED');}
        try{await decide(id,'approve',{evidenceType,evidenceChecked:true});}
        catch(error){message.error(error instanceof Error?error.message:'Не удалось одобрить назначение');throw error;}
      },
    });
  }
  const columns:ColumnsType<Appointment>=[
    {title:'Человек',dataIndex:['user','fullName'],key:'user',render:(_,r)=>r.user?.fullName??r.userId},
    {title:'Полномочие',dataIndex:'role',key:'role',render:(v:Role)=>roleLabels[v]},
    {title:'Основание',dataIndex:'basisDocument',key:'basisDocument'},
    {title:'Период',key:'term',render:(_,r)=>fmt(r.validFrom)+' — '+fmt(r.validTo)},
    {title:'Статус',dataIndex:'status',key:'status',render:(v:Appointment['status'])=><Tag color={v==='APPROVED'?'gold':(v==='PENDING'||v==='AWAITING_CONFIRMATION')?'gold':v==='REVOKED'?'default':'gold'}>{statusLabels[v]}</Tag>},
    {title:'Действия',key:'actions',render:(_,r)=><Space wrap>
      {r.status==='PENDING'&&<><Button size="small" type="primary" onClick={()=>requestApproval(r.id)}>Подтвердить</Button><Button size="small" danger onClick={()=>requestRejection(r.id)}>Отклонить</Button></>}
      {r.status==='APPROVED'&&r.role!=='ADMIN'&&<Button size="small" danger onClick={()=>void decide(r.id,'revoke').catch(e=>message.error(e instanceof Error?e.message:'Не удалось отозвать полномочие'))}>Отозвать</Button>}
    </Space>},
  ];
  return <Space direction="vertical" size="large" style={{width:'100%'}}>
    <div><Typography.Title level={2}>Подтверждение полномочий</Typography.Title><Typography.Paragraph type="secondary">Регистрируй только документально подтверждённые решения. Один человек может совмещать несколько ролей, если каждое полномочие отдельно оформлено и подтверждено: например, председатель или член Правления может также исполнять обязанности бухгалтера. Для этого зарегистрируй отдельное основание ACCOUNTANT наряду с BOARD и/или CHAIRMAN; бухгалтерские права появятся только после отдельного подтверждения. По п. 10.17 Устава председатель входит в состав Правления: если протокол избирает человека и в Правление, и председателем, зарегистрируй ему два отдельных основания — BOARD и CHAIRMAN. Каждому избранному члену Правления назначается BOARD; каждому члену ревизионной комиссии — отдельный AUDITOR. Технического администратора избирает Общее собрание отдельным решением; председатель не назначает и не снимает его. Администратор проверяет реквизиты протокола и срок. Передача ADMIN выполняется подтверждением нового назначения; отдельный отзыв единственного администратора запрещён.</Typography.Paragraph></div>
    {error&&<Alert type="error" showIcon message="Не удалось загрузить данные" description={error}/>}
    {rows.filter(row=>row.status==='PENDING').length>0&&<Alert type="warning" showIcon message={`Новые заявки требуют ручной сверки: ${rows.filter(row=>row.status==='PENDING').length}`} description="Администратору необходимо сверить документ-основание с оригиналом или заверенной копией и зафиксировать вид проверенного документа."/>}
    <Card title="Зарегистрировать основание">
      <Form form={form} layout="vertical" onFinish={submit}>
        <Form.Item name="userId" label="Пользователь" rules={[{required:true,message:'Выбери пользователя'}]}><Select showSearch optionFilterProp="label" placeholder="Выбери пользователя" options={users.map(u=>({value:u.id,label:u.fullName+' · '+u.phone}))}/></Form.Item>
        <Form.Item name="role" label="Полномочие" rules={[{required:true}]}><Select placeholder="Выбери должность" options={Object.entries(roleLabels).map(([value,label])=>({value,label}))}/></Form.Item>
        <Form.Item name="basisDocument" label="Документ-основание (номер протокола / реквизиты)" rules={[{required:true,min:3,max:500}]}><Input maxLength={500} placeholder="Например: протокол Общего собрания № … от …"/></Form.Item>
        <Form.Item name="protocolDate" label="Дата решения / протокола" rules={[{required:true}]}><DatePicker style={{width:'100%'}} format="DD.MM.YYYY"/></Form.Item>
        <Space wrap style={{width:'100%'}}>
          <Form.Item name="validFrom" label="Начало полномочий" rules={[{required:true}]}><DatePicker format="DD.MM.YYYY"/></Form.Item>
          <Form.Item name="validTo" label="Окончание полномочий" rules={[{required:true}]}><DatePicker format="DD.MM.YYYY"/></Form.Item>
        </Space>
        <Button type="primary" htmlType="submit" loading={saving}>Сохранить на проверку</Button>
      </Form>
    </Card>
    <Card title="Членство в СПК — решения Общего собрания">
      <Alert type="info" showIcon message="Садовод и член СПК — не одно и то же" description="Регистрация или наличие участка не создают членство. Для выдачи роли «Садовод — член СПК» нужны реквизиты решения Общего собрания о приёме. Пользователь без подтверждённого членства остаётся в кабинете правообладателя/пользователя без членства и не получает право голоса." />
      <Form form={membershipForm} layout="vertical" onFinish={confirmMembership} style={{marginTop:16}}>
        <Form.Item name="userId" label="Пользователь" rules={[{required:true}]}><Select showSearch optionFilterProp="label" placeholder="Выбери пользователя" options={users.map(u=>({value:u.id,label:u.fullName+' · '+u.phone}))}/></Form.Item>
        <Form.Item name="protocolRef" label="Решение / протокол Общего собрания" rules={[{required:true,min:3,max:500}]}><Input maxLength={500} placeholder="Номер и дата протокола о приёме в члены СПК"/></Form.Item>
        <Form.Item name="joinedAt" label="Дата приёма в члены" rules={[{required:true}]}><DatePicker format="DD.MM.YYYY"/></Form.Item>
        <Form.Item name="memberBookNo" label="Номер членской книжки (если есть)"><Input maxLength={100}/></Form.Item>
        <Button type="primary" htmlType="submit">Подтвердить членство</Button>
      </Form>
      <Table rowKey="id" size="small" style={{marginTop:16}} dataSource={memberships} pagination={{pageSize:8}} columns={[
        {title:'Член СПК',dataIndex:['user','fullName'],key:'name',render:(_:unknown,r:Membership)=>r.user?.fullName??r.userId},
        {title:'Статус',dataIndex:'status',key:'status'},
        {title:'Основание приёма',dataIndex:'protocolRef',key:'protocol'},
        {title:'Дата приёма',dataIndex:'joinedAt',key:'joined',render:(v:string)=>fmt(v)},
        {title:'Книжка',dataIndex:'memberBookNo',key:'book'},
      ]} locale={{emptyText:'Подтверждённых записей о членстве пока нет'}}/>
      <Typography.Title level={5} style={{marginTop:20}}>Зафиксировать выход из членов СПК</Typography.Title>
      <Alert type="warning" showIcon message="Нужны реквизиты отдельного решения / документа о прекращении членства" description="Первоначальная запись о приёме не удаляется. Прекращение членства фиксируется отдельной записью и сохраняется в истории." />
      <Form form={membershipExitForm} layout="vertical" onFinish={exitMembership} style={{marginTop:16}}>
        <Form.Item name="membershipId" label="Действующее членство" rules={[{required:true}]}><Select showSearch optionFilterProp="label" placeholder="Выбери действующее членство" options={memberships.filter(m=>m.status==='ACTIVE').map(m=>({value:m.id,label:(m.user?.fullName??m.userId)+' · '+fmt(m.joinedAt)}))}/></Form.Item>
        <Form.Item name="protocolRef" label="Решение / документ о прекращении членства" rules={[{required:true,min:3,max:500}]}><Input maxLength={500} placeholder="Номер и дата протокола / документа"/></Form.Item>
        <Form.Item name="endedAt" label="Дата прекращения членства" rules={[{required:true}]}><DatePicker format="DD.MM.YYYY"/></Form.Item>
        <Button danger htmlType="submit">Зафиксировать прекращение членства</Button>
      </Form>
    </Card>
    <Card title="Реестр подтверждений" extra={<Button onClick={()=>void refresh()} loading={loading}>Обновить</Button>}>
      <Table rowKey="id" size="small" loading={loading} columns={columns} dataSource={rows} pagination={{pageSize:10}} locale={{emptyText:'Подтверждений пока нет'}}/>
    </Card>
  </Space>;
}
