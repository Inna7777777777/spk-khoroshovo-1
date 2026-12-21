import { useEffect, useState } from 'react';
import { Alert, Button, Card, DatePicker, Form, Input, message, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../lib/api';

type Role = 'CHAIRMAN' | 'BOARD' | 'ACCOUNTANT' | 'AUDITOR';
type UserOption = { id: string; fullName: string; phone: string };
type Appointment = {
  id: string; userId: string; role: Role; status: 'PENDING'|'APPROVED'|'REJECTED'|'REVOKED';
  basisDocument: string; protocolDate: string; validFrom: string; validTo: string;
  submittedAt: string; reviewNote?: string|null; user?: UserOption;
};
const roleLabels: Record<Role,string> = { CHAIRMAN:'Председатель', BOARD:'Член Правления', ACCOUNTANT:'Бухгалтер', AUDITOR:'Ревизор / ревизионная комиссия' };
const statusLabels: Record<Appointment['status'],string> = { PENDING:'Ожидает проверки', APPROVED:'Подтверждено', REJECTED:'Отклонено', REVOKED:'Отозвано' };
const fmt = (value:string) => new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeZone:'UTC'}).format(new Date(value));

export default function RoleAppointmentsPanel() {
  const [users,setUsers]=useState<UserOption[]>([]);
  const [rows,setRows]=useState<Appointment[]>([]);
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [form]=Form.useForm();
  async function refresh() {
    setLoading(true); setError('');
    try {
      const [u,a]=await Promise.all([api<UserOption[]>('admin/users'),api<Appointment[]>('admin/role-appointments')]);
      setUsers(u); setRows(a);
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
  async function decide(id:string,decision:'approve'|'reject'|'revoke') {
    try {
      await api('admin/role-appointments/'+id+'/'+decision,{method:'POST',body:JSON.stringify({})});
      message.success(decision==='approve'?'Полномочие подтверждено':decision==='reject'?'Заявка отклонена':'Подтверждение отозвано');
      await refresh();
    } catch(e) { message.error(e instanceof Error?e.message:'Не удалось изменить статус'); }
  }
  const columns:ColumnsType<Appointment>=[
    {title:'Человек',dataIndex:['user','fullName'],key:'user',render:(_,r)=>r.user?.fullName??r.userId},
    {title:'Полномочие',dataIndex:'role',key:'role',render:(v:Role)=>roleLabels[v]},
    {title:'Основание',dataIndex:'basisDocument',key:'basisDocument'},
    {title:'Период',key:'term',render:(_,r)=>fmt(r.validFrom)+' — '+fmt(r.validTo)},
    {title:'Статус',dataIndex:'status',key:'status',render:(v:Appointment['status'])=><Tag color={v==='APPROVED'?'success':v==='PENDING'?'processing':v==='REVOKED'?'default':'error'}>{statusLabels[v]}</Tag>},
    {title:'Действия',key:'actions',render:(_,r)=><Space wrap>
      {r.status==='PENDING'&&<><Button size="small" type="primary" onClick={()=>void decide(r.id,'approve')}>Подтвердить</Button><Button size="small" danger onClick={()=>void decide(r.id,'reject')}>Отклонить</Button></>}
      {r.status==='APPROVED'&&<Button size="small" danger onClick={()=>void decide(r.id,'revoke')}>Отозвать</Button>}
    </Space>},
  ];
  return <Space direction="vertical" size="large" style={{width:'100%'}}>
    <div><Typography.Title level={2}>Подтверждение полномочий</Typography.Title><Typography.Paragraph type="secondary">Регистрируй только документально подтверждённые решения. Подтверждение роли не заменяет само решение компетентного органа. Доступ действует только в пределах указанного срока.</Typography.Paragraph></div>
    {error&&<Alert type="error" showIcon message="Не удалось загрузить данные" description={error}/>}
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
    <Card title="Реестр подтверждений" extra={<Button onClick={()=>void refresh()} loading={loading}>Обновить</Button>}>
      <Table rowKey="id" size="small" loading={loading} columns={columns} dataSource={rows} pagination={{pageSize:10}} locale={{emptyText:'Подтверждений пока нет'}}/>
    </Card>
  </Space>;
}
