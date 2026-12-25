import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Checkbox, Divider, Form, Input, InputNumber, Select, Space, Spin, Tag, Typography, message } from 'antd';
import { MinusCircleOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons';
import { BUDGET_PERIODS, calculateBudgetPeriod, dataAdapter, type BudgetPeriodId } from '../lib/dataAdapter';
import { hasPermission, type RoleCode } from '@spk/permissions';

const { Title, Text } = Typography;
const { TextArea } = Input;

const labels: Record<string, string> = {
  infrastructure: 'Статусы инфраструктуры',
  accessPoints: 'Точки доступа',
  announcements: 'Объявления',
  messengerLinks: 'Ссылки на чаты',
  membershipBudget: 'Членская смета',
  targetBudget: 'Целевая смета',
  agendaProjects: 'Проекты повесток',
  budgetApproval: 'Подтверждение исполнения / утверждения сметы',
  accountingSummary: 'Сводка БФО / ГИР БО',
  financialNotes: 'Финансовые примечания',
  revisionNotes: 'Ревизионные заключения и расхождения',
  contacts: 'Контакты и телефоны',
};
const perms: Record<string, string> = {
  infrastructure: 'landing:edit_infrastructure',
  accessPoints: 'landing:edit_access_points',
  announcements: 'landing:edit_announcements',
  messengerLinks: 'landing:edit_messengers',
  membershipBudget: 'landing:edit_projects',
  targetBudget: 'landing:edit_projects',
  agendaProjects: 'landing:edit_projects',
  budgetApproval: 'landing:edit_budget',
  accountingSummary: 'landing:edit_finance',
  financialNotes: 'landing:edit_finance',
  revisionNotes: 'landing:edit_revision',
  contacts: 'landing:edit_messengers',
};
const defaults = (key: string): Record<string, unknown> => {
  if (['infrastructure', 'accessPoints', 'announcements', 'messengerLinks', 'agendaProjects', 'revisionNotes', 'contacts'].includes(key)) return { items: [] };
  if (['membershipBudget', 'targetBudget'].includes(key)) return { lines: [] };
  if (key === 'budgetApproval') return { approved: false, protocolDate: '', protocolNumber: '', periodIds: [] };
  if (key === 'accountingSummary') return { rows: [] };
  return { note: '' };
};
const newId = (prefix: string) => `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

type LandingResponse = { content: Record<string, unknown> };
type SavedResponse = { section: string; content: unknown; updatedAt: string };

export default function LandingEditor({ roles }: { roles: RoleCode[] }) {
  const editable = useMemo(() => Object.keys(labels).filter((key) =>
    hasPermission(roles, perms[key] as never) ||
    ((key === 'membershipBudget' || key === 'targetBudget') && hasPermission(roles, 'budget:write_actuals'))
  ), [roles]);
  const canEditActuals = hasPermission(roles, 'budget:write_actuals');
  const [form] = Form.useForm<Record<string, any>>();
  const [content, setContent] = useState<Record<string, unknown>>({});
  const [section, setSection] = useState('');
  const [budgetPeriodId, setBudgetPeriodId] = useState<BudgetPeriodId>('2025-2026');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => dataAdapter.isStatic
      ? { content: { membershipBudget: { lines: await dataAdapter.list('membershipBudget') }, targetBudget: { lines: await dataAdapter.list('targetBudget') }, accessPoints: { items: await dataAdapter.list('accessPoints') }, messengerLinks: { items: await dataAdapter.list('messengers') } } }
      : await dataAdapter.request<LandingResponse>('public/landing'))
      .then(async (response) => {
        if (!active) return;
        const loaded = { ...(response.content ?? {}) } as Record<string, any>;
        for (const key of ['membershipBudget','targetBudget'] as const) {
          const periods = await Promise.all((Object.keys(BUDGET_PERIODS) as BudgetPeriodId[]).map(async periodId => [periodId, await dataAdapter.getBudgetPeriod(key, periodId)] as const));
          const previous = (loaded[key] ?? {}) as Record<string, any>;
          loaded[key] = { ...previous, lines: periods.find(([periodId]) => periodId === '2025-2026')?.[1].lines ?? previous.lines ?? [], periods: Object.fromEntries(periods) };
        }
        setContent(loaded);
        const first = editable[0] ?? '';
        setSection(first);
        form.setFieldsValue(first ? (loaded[first] as Record<string, any> | undefined) ?? defaults(first) : {});
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Не удалось загрузить данные публичной главной');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [editable, form]);

  function choose(next: string) {
    setSection(next);
    form.resetFields();
    const nextContent = (content[next] as Record<string, any> | undefined) ?? defaults(next);
    const nextPeriod = nextContent.periods?.[budgetPeriodId];
    form.setFieldsValue(next === 'membershipBudget' || next === 'targetBudget' ? { ...nextContent, lines: nextPeriod?.lines ?? [] } : nextContent);
    setError('');
  }

  async function save() {
    if (!section) return;
    setSaving(true);
    setError('');
    try {
      const values = await form.validateFields();
      const previous = (content[section] ?? {}) as Record<string, any>;
      // Preserve fields not editable by this role. In particular, chairman/board
      // may revise estimate plans but must not erase accountant-entered actuals.
      let savedContent: Record<string, any>;
      if (section === 'membershipBudget' || section === 'targetBudget') {
        const periods = { ...(previous.periods ?? {}) };
        const priorPeriod = periods[budgetPeriodId] ?? await dataAdapter.getBudgetPeriod(section, budgetPeriodId);
        const periodLines = (values.lines ?? []).map((line: Record<string, any>) => ({ ...line, id: line.id || newId(section) }));
        if (!canEditActuals) {
          const actuals = new Map((priorPeriod.lines ?? []).map((line: Record<string, any>) => [String(line.id), line.spentRub ?? null]));
          for (const line of periodLines) line.spentRub = actuals.get(String(line.id)) ?? line.spentRub ?? null;
        }
        const period = calculateBudgetPeriod(budgetPeriodId, periodLines, priorPeriod.yearTotalRub, priorPeriod.periodTotalRub);
        const saved = await dataAdapter.saveBudgetPeriod(section, period);
        periods[budgetPeriodId] = saved;
        savedContent = { ...previous, periods, ...(budgetPeriodId === '2025-2026' ? { lines: saved.lines } : {}) };
      } else {
        const payload = { ...previous, ...values };
        if (dataAdapter.isStatic && (section === 'accessPoints' || section === 'messengerLinks')) {
          const collection = section === 'accessPoints' ? 'accessPoints' : 'messengers';
          for (const item of (values.items ?? []) as Array<{id:string}>) await dataAdapter.save(collection, item);
          savedContent = payload;
        } else {
          const response: SavedResponse = await dataAdapter.request<SavedResponse>(`admin/landing/${section}`, { method: 'PATCH', body: JSON.stringify({ content: payload }) });
          savedContent = response.content as Record<string, any>;
        }
      }
      setContent((current) => ({ ...current, [section]: savedContent }));
      form.setFieldsValue(section === 'membershipBudget' || section === 'targetBudget' ? { ...savedContent, lines: savedContent.periods?.[budgetPeriodId]?.lines ?? savedContent.lines ?? [] } : savedContent);
      message.success('Сохранено. Изменение записано в журнал аудита.');
    } catch (cause) {
      const validation = cause && typeof cause === 'object' && 'errorFields' in cause;
      if (validation) {
        setError('Проверь обязательные поля и формат значений в выбранном разделе.');
      } else {
        setError(cause instanceof Error ? cause.message : 'Не удалось сохранить изменения');
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Spin size="large" />;
  if (!editable.length) return <Alert type="info" showIcon message="У назначенных ролей нет прав редактировать публичную главную." />;

  const itemList = (fields: Array<{ name: number; key: number }>, add: (defaultValue?: Record<string, unknown>) => void, remove: (index: number) => void, kind: 'infrastructure' | 'accessPoints' | 'announcements' | 'messengerLinks' | 'agendaProjects' | 'revisionNotes' | 'contacts') => {
    const fixed = kind === 'accessPoints';
    return <Space direction="vertical" style={{ width: '100%' }} size="middle">
      {fields.map((field) => <Card size="small" key={field.key} title={kind === 'accessPoints' ? `Точка доступа ${field.name + 1}` : `Запись ${field.name + 1}`} extra={!fixed && <Button danger type="text" icon={<MinusCircleOutlined />} onClick={() => remove(field.name)}>Удалить</Button>}>
        {kind !== 'messengerLinks' && <Form.Item name={[field.name, 'id']} hidden><Input /></Form.Item>}
        {kind === 'infrastructure' && <>
          <Form.Item name={[field.name, 'title']} label="Объект" rules={[{ required: true }]}><Input maxLength={160} /></Form.Item>
          <Form.Item name={[field.name, 'status']} label="Статус" rules={[{ required: true }]}><Select options={[{ value: 'ok', label: 'Работает / подтверждено' }, { value: 'seasonal', label: 'Сезонный режим' }, { value: 'warning', label: 'Есть замечания' }, { value: 'pending', label: 'Ожидает выполнения' }]} /></Form.Item>
          <Form.Item name={[field.name, 'stateLabel']} label="Краткая отметка" rules={[{ required: true }]}><Input maxLength={240} /></Form.Item>
          <Form.Item name={[field.name, 'detail']} label="Подробности"><TextArea rows={3} maxLength={2000} /></Form.Item>
        </>}
        {kind === 'accessPoints' && <>
          <Form.Item name={[field.name, 'name']} label="Название" rules={[{ required: true }]}><Input maxLength={120} /></Form.Item>
          <Form.Item name={[field.name, 'detail']} label="Описание"><Input maxLength={500} /></Form.Item>
          <Form.Item name={[field.name, 'lat']} label="Широта (lat)" rules={[{ type: 'number', min: -90, max: 90, message: 'Допустимый диапазон: −90…90' }]}><InputNumber style={{width:'100%'}} min={-90} max={90} precision={7} placeholder="Широта точки доступа" /></Form.Item>
          <Form.Item name={[field.name, 'lon']} label="Долгота (lon)" rules={[{ type: 'number', min: -180, max: 180, message: 'Допустимый диапазон: −180…180' }]}><InputNumber style={{width:'100%'}} min={-180} max={180} precision={7} placeholder="Долгота точки доступа" /></Form.Item>
          <Form.Item name={[field.name, 'xPercent']} label="Позиция на схеме по горизонтали (xPercent, %)" rules={[{ type: 'number', min: 0, max: 100 }]}><InputNumber style={{width:'100%'}} min={0} max={100} precision={2} /></Form.Item>
          <Form.Item name={[field.name, 'yPercent']} label="Позиция на схеме по вертикали (yPercent, %)" rules={[{ type: 'number', min: 0, max: 100 }]}><InputNumber style={{width:'100%'}} min={0} max={100} precision={2} /></Form.Item>
          <Form.Item name={[field.name, 'approximate']} valuePropName="checked"><Checkbox>Координаты ориентировочные (approximate)</Checkbox></Form.Item>
          <Form.Item name={[field.name, 'coordinateNote']} label="Подпись к точности координат"><Input maxLength={240} /></Form.Item>
          <Text type="secondary">ADMIN / правление может исправить lat, lon, xPercent и yPercent и сохранить точку. Для ориентировочных значений укажите необходимость уточнения.</Text>
        </>}
        {(kind === 'announcements' || kind === 'agendaProjects' || kind === 'revisionNotes') && <>
          <Form.Item name={[field.name, 'title']} label={kind === 'revisionNotes' ? 'Заголовок заключения / расхождения' : 'Заголовок'} rules={[{ required: true, whitespace: true }]}><Input maxLength={200} /></Form.Item>
          <Form.Item name={[field.name, 'body']} label={kind === 'revisionNotes' ? 'Текст заключения / примечания' : 'Текст'} rules={[{ required: true }]}><TextArea rows={4} maxLength={10000} showCount /></Form.Item>
        </>}
        {kind === 'contacts' && <>
          <Form.Item name={[field.name, 'role']} label="Должность / название контакта" rules={[{ required: true, whitespace: true }]}><Input maxLength={120} /></Form.Item>
          <Form.Item name={[field.name, 'phone']} label="Телефон"><Input maxLength={40} /></Form.Item>
          <Form.Item name={[field.name, 'email']} label="Электронная почта"><Input maxLength={254} /></Form.Item>
        </>}
        {kind === 'messengerLinks' && <>
          <Form.Item name={[field.name, 'id']} label="Канал" rules={[{ required: true }]}><Select options={[{ value: 'max', label: 'MAX' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'vk', label: 'ВКонтакте' }, { value: 'telegram', label: 'Telegram' }]} /></Form.Item>
          <Form.Item name={[field.name, 'label']} label="Название" rules={[{ required: true }]}><Input maxLength={60} /></Form.Item>
          <Form.Item name={[field.name, 'url']} label="Ссылка (HTTPS)"><Input placeholder="https://..." /></Form.Item>
          <Form.Item name={[field.name, 'note']} label="Пояснение"><Input maxLength={300} /></Form.Item>
        </>}
      </Card>)}
      {!fixed && <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add(
        kind === 'infrastructure' ? { id: newId(kind), title: '', status: 'pending', stateLabel: 'Ожидает выполнения', detail: '' } :
        kind === 'contacts' ? { id: (['chair','board','board-member'] as const)[(form.getFieldValue('items') ?? []).length] ?? 'board-member', role: (form.getFieldValue('items') ?? []).length === 0 ? 'Председатель' : '' } :
        kind === 'messengerLinks' ? (() => { const used = new Set((form.getFieldValue('items') ?? []).map((item: Record<string, unknown>) => item?.id)); const next = (['max', 'whatsapp', 'vk', 'telegram'] as const).find((id) => !used.has(id)) ?? 'max'; const labels: Record<string, string> = { max: 'MAX', whatsapp: 'WhatsApp', vk: 'VK', telegram: 'Telegram' }; return { id: next, label: labels[next], url: null, note: '' }; })() :
        { id: newId(kind), title: '', body: '' },
      )}>Добавить запись</Button>}
    </Space>;
  };

  return <Space direction="vertical" size="large" style={{ width: '100%' }}>
    <div>
      <Title level={2}>Публичная главная СПК</Title>
      <Text type="secondary">Редактируйте разделы, доступные по назначенным ролям. Каждое сохранение фиксируется в неизменяемом журнале аудита.</Text>
      <div style={{ marginTop: 8 }}><Tag color="cyan">{roles.join(' · ')}</Tag><Tag>{editable.length} доступных разделов</Tag></div>
    </div>
    {error && <Alert type="error" showIcon message="Не удалось сохранить раздел" description={error} />}
    <Card title="Редактирование раздела">
      <Select style={{ width: '100%', marginBottom: 20 }} value={section} options={editable.map((key) => ({ value: key, label: labels[key] }))} onChange={choose} />
      <Form form={form} layout="vertical" requiredMark="optional">
        {(section === 'membershipBudget' || section === 'targetBudget') && <Form.Item label="Период сметы"><Select value={budgetPeriodId} options={Object.values(BUDGET_PERIODS).map(period => ({ value: period.periodId, label: period.label + ' · ' + period.ownerPlots + ' участков' }))} onChange={async (value: BudgetPeriodId) => { setBudgetPeriodId(value); const stored = (content[section] as Record<string, any> | undefined) ?? {}; const period = stored.periods?.[value] ?? await dataAdapter.getBudgetPeriod(section, value); form.setFieldsValue({ ...stored, lines: period.lines }); }} /></Form.Item>}
        {(section === 'infrastructure' || section === 'accessPoints' || section === 'announcements' || section === 'messengerLinks' || section === 'agendaProjects' || section === 'revisionNotes' || section === 'contacts') && <Form.List name="items">
          {(fields, { add, remove }) => itemList(fields, add, remove, section)}
        </Form.List>}
        {(section === 'membershipBudget' || section === 'targetBudget') && <Form.Item shouldUpdate>{() => { const lines = (form.getFieldValue('lines') ?? []) as Array<{planRub?:number|null}>; const total = lines.reduce((sum,line)=>sum+(Number(line.planRub)||0),0); const meta = BUDGET_PERIODS[budgetPeriodId]; const year = meta.months === 17 ? total*12/17 : total; const month = total/meta.months; return <Form.Item label="Итоги выбранного периода"><Typography.Text type="secondary">За год: {year.toLocaleString('ru-RU',{maximumFractionDigits:2})} ₽ · За месяц: {month.toLocaleString('ru-RU',{maximumFractionDigits:2})} ₽ · За {meta.months} мес.: {total.toLocaleString('ru-RU',{maximumFractionDigits:2})} ₽ · На участок ({meta.ownerPlots}): {(year/meta.ownerPlots).toLocaleString('ru-RU',{maximumFractionDigits:2})} ₽/год</Typography.Text></Form.Item>; }}</Form.Item>}
        {(section === 'membershipBudget' || section === 'targetBudget') && <Form.List name="lines">
          {(fields, { add, remove }) => <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            {fields.map((field) => <Card size="small" key={field.key} title={`Статья сметы ${field.name + 1}`} extra={<Button danger type="text" icon={<MinusCircleOutlined />} onClick={() => remove(field.name)}>Удалить</Button>}>
              <Form.Item name={[field.name, 'id']} hidden><Input /></Form.Item>
              <Form.Item name={[field.name, 'label']} label="Наименование статьи" rules={[{ required: true, whitespace: true }]}><Input maxLength={240} /></Form.Item>
              <Form.Item name={[field.name, 'planRub']} label="План, ₽" rules={[{ type: 'number', min: 0, required: true }]}><InputNumber min={0} precision={2} style={{ width: '100%' }} /></Form.Item>
              {canEditActuals && <Form.Item name={[field.name, 'spentRub']} label="Фактически исполнено, ₽" rules={[{ type: 'number', min: 0 }]}><InputNumber min={0} precision={2} style={{ width: '100%' }} placeholder="Не указано" /></Form.Item>}
              <Form.Item name={[field.name, 'note']} label="Примечание"><TextArea rows={2} maxLength={1000} /></Form.Item>
            </Card>)}
            <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({ id: newId(section), label: '', planRub: 0, spentRub: null, note: '' })}>Добавить статью сметы</Button>
          </Space>}
        </Form.List>}
        {section === 'budgetApproval' && <>
          <Form.Item name="approved" label="Статус" rules={[{ required: true }]}><Select options={[{ value: false, label: 'Проект / не утверждено' }, { value: true, label: 'Утверждено Общим собранием' }]} /></Form.Item>
          <Alert type="info" showIcon message="Для статуса «Утверждено» обязательны дата, номер протокола и выбор утверждённых периодов. Неутверждённые периоды не передаются в публичный API." style={{ marginBottom: 16 }} />
          <Form.Item noStyle shouldUpdate={(a, b) => a.approved !== b.approved}>
            {({ getFieldValue }) => getFieldValue('approved') ? <>
              <Form.Item name="protocolDate" label="Дата протокола" rules={[{ required: true, message: 'Укажите дату протокола' }, { pattern: /^\d{4}-\d{2}-\d{2}$/, message: 'Формат ГГГГ-ММ-ДД' }]}><Input placeholder="ГГГГ-ММ-ДД" /></Form.Item>
              <Form.Item name="protocolNumber" label="Номер протокола" rules={[{ required: true, whitespace: true }]}><Input maxLength={80} /></Form.Item>
              <Form.Item name="periodIds" label="Утверждённые периоды сметы" rules={[{ required: true, type: 'array', min: 1, message: 'Выберите хотя бы один утверждённый период' }]}>
                <Select mode="multiple" options={Object.values(BUDGET_PERIODS).map(period => ({ value: period.periodId, label: period.label }))} placeholder="Выбери периоды из протокола" />
              </Form.Item>
            </> : null}
          </Form.Item>
        </>}
        {section === 'accountingSummary' && <Form.List name="rows">
          {(fields, { add, remove }) => <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            {fields.map((field) => <Card size="small" key={field.key} title={`Отчётный год ${field.name + 1}`} extra={<Button danger type="text" icon={<MinusCircleOutlined />} onClick={() => remove(field.name)}>Удалить</Button>}>
              <Form.Item name={[field.name, 'year']} label="Год" rules={[{ required: true, type: 'number', min: 2000, max: 2100 }]}><InputNumber min={2000} max={2100} precision={0} style={{ width: '100%' }} /></Form.Item>
              <Form.Item name={[field.name, 'receivedRub']} label="Поступило, ₽" rules={[{ required: true, type: 'number', min: 0 }]}><InputNumber min={0} precision={2} style={{ width: '100%' }} /></Form.Item>
              <Form.Item name={[field.name, 'spentRub']} label="Израсходовано, ₽" rules={[{ required: true, type: 'number', min: 0 }]}><InputNumber min={0} precision={2} style={{ width: '100%' }} /></Form.Item>
              <Form.Item name={[field.name, 'cashEndRub']} label="Остаток на конец года, ₽" rules={[{ required: true, type: 'number', min: 0 }]}><InputNumber min={0} precision={2} style={{ width: '100%' }} /></Form.Item>
            </Card>)}
            <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({ year: new Date().getFullYear(), receivedRub: 0, spentRub: 0, cashEndRub: 0 })}>Добавить год</Button>
          </Space>}
        </Form.List>}
        {section === 'financialNotes' && <Form.Item name="note" label="Финансовые примечания" rules={[{ required: true }]}><TextArea rows={8} maxLength={10000} showCount /></Form.Item>}
      </Form>
      <Divider />
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>Сохранить изменения</Button>
    </Card>
  </Space>;
}
