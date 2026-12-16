import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Modal, Progress, Row, Segmented, Space, Tag, Typography } from 'antd';
import { ArrowRightOutlined, CalendarOutlined, CheckCircleOutlined, EnvironmentOutlined, EyeOutlined, SafetyCertificateOutlined, ThunderboltOutlined, WifiOutlined } from '@ant-design/icons';
import { api } from '../lib/api';
import { SITE_CONTENT, type NetworkStatus } from '../data/siteContent';

const { Title, Text, Paragraph } = Typography;

type WeatherData = {
  current: { temperatureC: number; windSpeedKmh: number; precipitationMm: number };
  flags?: { frost?: boolean; strongWind?: boolean; snowOrRain?: boolean; snowfall?: boolean; rain?: boolean };
};
type ApiMeeting = { id: string; title: string; startsAt: string; form?: string; status?: string };
type PublicMeeting = { id: string; title: string; date: string; detail?: string };

const statusColors: Record<NetworkStatus, string> = { ok: 'green', seasonal: 'blue', warning: 'orange', pending: 'gold' };
const formatRub = (value: number) => value.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });

const channels = [
  { key: 'max', label: 'MAX' },
  { key: 'vk', label: 'ВКонтакте' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'whatsapp', label: 'WhatsApp' },
] as const;

const demoPreviews: Record<string, { metrics: string[]; rows: string[] }> = {
  'Кабинет садовода': {
    metrics: ['Лицевой счёт · демонстрация', 'Начисления · условные', 'Обращения · пример'],
    rows: ['Сводка по участку: демонстрационная запись', 'История начислений: условный период', 'Документы и уведомления: макет списка'],
  },
  'Правление': {
    metrics: ['Повестка · пример', 'Поручения · условные', 'Документы · макет'],
    rows: ['Проект решения: демонстрационная карточка', 'Контроль исполнения: условный статус', 'Протокол заседания: пример структуры'],
  },
  'Бухгалтерия': {
    metrics: ['Поступления · пример', 'Платежи · условные', 'Сверка · макет'],
    rows: ['Реестр операций: обезличенные строки', 'Сверка платежей: демонстрационный статус', 'Отчётный период: пример представления'],
  },
  'Ревизионная комиссия': {
    metrics: ['Проверки · пример', 'Замечания · условные', 'Отчёты · макет'],
    rows: ['План проверки: демонстрационная запись', 'Результат сверки: условный статус', 'Заключение: пример структуры'],
  },
  'Календарь': {
    metrics: ['События · пример', 'Заседания · условные', 'Напоминания · макет'],
    rows: ['Общее событие: демонстрационная карточка', 'Заседание: условная запись', 'Уведомление: пример интерфейса'],
  },
  'Обращения': {
    metrics: ['Открытые · пример', 'В работе · условные', 'Ответы · макет'],
    rows: ['Обращение № DEMO-01: демонстрационный статус', 'Ответ правления: условная запись', 'История: обезличенный пример'],
  },
  'Чат': {
    metrics: ['Каналы · пример', 'Сообщения · условные', 'Участники · не отображаются'],
    rows: ['Общий канал: демонстрационное сообщение', 'Объявления: пример карточки', 'Личные данные участников скрыты'],
  },
};

export default function PublicLanding({ onLogin }: { onLogin: () => void }) {
  const [contrast, setContrast] = useState(false);
  const [landingContent, setLandingContent] = useState(SITE_CONTENT);
  const [announcements, setAnnouncements] = useState<Array<{id?:string;title:string;body:string;publishedAt?:string}>>([]);
  const [channel, setChannel] = useState<(typeof channels)[number]['key']>('max');
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [weatherUnavailable, setWeatherUnavailable] = useState(false);
  const [meetings, setMeetings] = useState<PublicMeeting[]>([]);
  const [meetingsUnavailable, setMeetingsUnavailable] = useState(false);
  const [apiUnavailable, setApiUnavailable] = useState(false);
  const [budgetMode, setBudgetMode] = useState<'membership' | 'target'>('membership');
  const [demoOpen, setDemoOpen] = useState(false);
  const [territoryPlanOpen, setTerritoryPlanOpen] = useState(false);
  const imageBase = `${import.meta.env.BASE_URL}images/`;
  const [demoSection, setDemoSection] = useState('Кабинет садовода');
  const activeDemo = demoPreviews[demoSection] ?? demoPreviews['Кабинет садовода'];

  useEffect(() => {
    document.documentElement.dataset.contrast = contrast ? 'high' : 'normal';
    return () => { document.documentElement.dataset.contrast = 'normal'; };
  }, [contrast]);

  useEffect(() => {
    let active = true;
    api<{content?:Record<string,unknown>;weather?:WeatherData|null;meetings?:ApiMeeting[]}>('public/landing').then(value=>{
      if(!active)return; const c=value.content??{};
      const announcementData=c.announcements as {items?:Array<{id?:string;title:string;body:string;publishedAt?:string}>};
      if(Array.isArray(announcementData?.items))setAnnouncements(announcementData.items);
      setLandingContent(current=>({...current,
        ...(Array.isArray((c.infrastructure as {items?:unknown[]})?.items)?{infrastructure:(c.infrastructure as {items:typeof landingContent.infrastructure}).items}:{}),
        ...(Array.isArray((c.accessPoints as {items?:unknown[]})?.items)?{accessPoints:(c.accessPoints as {items:typeof landingContent.accessPoints}).items}:{}),
        ...(Array.isArray((c.messengerLinks as {items?:unknown[]})?.items)?{messengerLinks:(c.messengerLinks as {items:typeof landingContent.messengerLinks}).items}:{}),
        ...(Array.isArray((c.membershipBudget as {lines?:unknown[]})?.lines)?{budget:(c.membershipBudget as {lines:typeof landingContent.budget}).lines}:{}),
        ...(Array.isArray((c.targetBudget as {lines?:unknown[]})?.lines)?{targetBudget:(c.targetBudget as {lines:typeof landingContent.targetBudget}).lines}:{}),
        ...(Array.isArray((c.accountingSummary as {rows?:unknown[]})?.rows)?{accountingSummaryGirBo:(c.accountingSummary as {rows:typeof landingContent.accountingSummaryGirBo}).rows}:{}),
        ...(typeof (c.financialNotes as {note?:unknown})?.note==='string'?{accountingNote:(c.financialNotes as {note:string}).note}:{})
      }));
      if(value.weather)setWeather(value.weather);
      if(Array.isArray(value.meetings))setMeetings(value.meetings.map(m=>({id:m.id,title:m.title,date:new Date(m.startsAt).toLocaleString('ru-RU'),detail:m.form})));
      setApiUnavailable(false);
    }).catch(()=>{if(active)setApiUnavailable(true);});
    api<{ esiaEnabled: boolean }>('auth/esia/status')
      .then(() => { if (active) setApiUnavailable(false); })
      .catch(() => { if (active) setApiUnavailable(true); });
    api<WeatherData>('weather')
      .then(value => { if (active) setWeather(value); })
      .catch(() => { if (active) setWeatherUnavailable(true); });
    api<ApiMeeting[]>('meetings')
      .then(value => {
        if (!active) return;
        const upcoming = Array.isArray(value)
          ? value.filter(m => Number.isFinite(Date.parse(m.startsAt)) && Date.parse(m.startsAt) >= Date.now())
            .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).slice(0, 3)
            .map(m => ({ id: m.id, title: m.title, date: new Date(m.startsAt).toLocaleString('ru-RU'), detail: m.form }))
          : [];
        const publishedRecords = landingContent.meetings.map(m => ({ id: m.id, title: m.title, date: m.date, detail: [m.quorum, ...m.points].join(' · ') }));
        setMeetings([...publishedRecords, ...upcoming]);
      })
      .catch(() => {
        if (!active) return;
        setMeetings(landingContent.meetings.map(m => ({ id: m.id, title: m.title, date: m.date, detail: [m.quorum, ...m.points].join(' · ') })));
        setMeetingsUnavailable(true);
      });
    return () => { active = false; };
  }, []);

  const weatherFlags = weather?.flags;
  return <main className="public-landing">
    <header className="public-topbar">
      <a className="public-brand" href="#top" aria-label="СПК Хорошово-1 — главная">
        <img className="public-brand-logo" src={`${imageBase}logo-khoroshovo-1.png`} alt="Логотип СПК Хорошово-1" />
        <span><strong>{landingContent.organization}</strong><small>Официальный портал кооператива</small></span>
      </a>
      <Space wrap>
        <Button icon={<EyeOutlined />} onClick={() => setContrast(v => !v)}>{contrast ? 'Обычный вид' : 'Крупно и контрастно'}</Button>
        {apiUnavailable && <Button onClick={() => setDemoOpen(true)}>Демо-просмотр для жюри</Button>}
        <Button type="primary" onClick={onLogin}>Войти в кабинет <ArrowRightOutlined /></Button>
      </Space>
    </header>

    <section className="public-hero" id="top">
      <div className="public-hero-copy">
        <Tag className="public-kicker"><span className="public-live-dot" aria-hidden="true" /> МОСКОВСКАЯ ОБЛАСТЬ · КОЛОМЕНСКИЙ ОКРУГ</Tag>
        <Title>Хорошово —<br/><em>территория добрососедства</em></Title>
        <Paragraph>СПК «Хорошово-1» — открытая информация о жизни кооператива, инфраструктуре, собраниях и общих решениях.</Paragraph>
        <Space wrap>
          <Button className="public-cta-primary" type="primary" size="large" onClick={onLogin}>Войти в кабинет <ArrowRightOutlined /></Button>
          <Button size="large" href="#open-info">Открытая информация</Button>
        </Space>
        <div className="public-location"><EnvironmentOutlined /> Вблизи сёл Чанки и Нижнее Хорошово</div>
      </div>
      <div className="public-hero-art" aria-hidden="true">
        <img className="public-hero-image" src={`${import.meta.env.BASE_URL}images/hero-forest.png`} alt="" />
        <div className="public-sun"/>
        <div className="public-hill public-hill-back"/>
        <div className="public-hill public-hill-front"/>
        <div className="public-house"><span/><i/></div>
        <div className="public-tree public-tree-one"/><div className="public-tree public-tree-two"/>
        <div className="public-art-caption">ПРИОКСКОЕ ХОРОШОВО</div>
      </div>
    </section>

    <section className="public-section public-legal-section">
      <div className="public-section-heading"><div><Text className="public-eyebrow">СВЕДЕНИЯ О КООПЕРАТИВЕ</Text><Title level={2}>Основная информация</Title></div></div>
      <Card className="public-info-card">
        <div className="public-budget-values">
          <span>ОГРН: <b className="tabular-nums">{landingContent.legal.ogrn}</b></span><span>ИНН: <b className="tabular-nums">{landingContent.legal.inn}</b></span><span>КПП: <b className="tabular-nums">{landingContent.legal.kpp}</b></span><span>ОКПО: <b className="tabular-nums">{landingContent.legal.okpo}</b></span><span>ОКВЭД: <b>{landingContent.legal.okved}</b></span>
        </div>
        <Paragraph>{landingContent.legal.fullName}. Регистрация: {landingContent.legal.registeredAt}. Устав утверждён {landingContent.legal.charterApprovedAt}.</Paragraph>
        <Paragraph>Кадастровый массив: {landingContent.legal.cadastralArray}. {landingContent.legal.planningOrder}.</Paragraph>
        <Paragraph>Территория массива: {landingContent.territoryStats.arrayAreaHa.toLocaleString('ru-RU')} га; площадь площадки: {landingContent.territoryStats.siteAreaHa.toLocaleString('ru-RU')} га; земли общего пользования: {landingContent.territoryStats.commonLandSqm.toLocaleString('ru-RU')} м².</Paragraph>
        <Paragraph>Проектируемые участки: {landingContent.territoryStats.plannedPlots}; с правообладателями: {landingContent.territoryStats.ownedPlots}; без правообладателя: {landingContent.territoryStats.unownedPlots}.</Paragraph>
      </Card>
    </section>

    <section className="public-section" id="open-info">
      <div className="public-section-heading"><div><Text className="public-eyebrow">СЕЙЧАС НА ТЕРРИТОРИИ</Text><Title level={2}>Что происходит</Title></div><Text type="secondary">Публичная информация кооператива</Text></div>
      <Row gutter={[16,16]}>
        <Col xs={24} md={12}>
          <Card className="public-info-card" title={<><ThunderboltOutlined/> Состояние инфраструктуры</>}>
            {landingContent.infrastructure.map(item =>
              <div className="public-status-row" key={item.id}>
                <div><strong>{item.title}</strong><div><Text type="secondary">{item.detail}</Text></div></div>
                <Tag color={statusColors[item.status]}>{item.stateLabel}</Tag>
              </div>
            )}
            <Text type="secondary">Показываем только подтверждённые сведения. Актуальные статусы появятся после публикации ответственными лицами.</Text>
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card className="public-info-card public-weather-card public-bento-card public-bento-sun" title={<><WifiOutlined/> Погода · Хорошово-1</>}>
            {weather ? <>
              <div className="public-weather-main"><strong>{weather.current.temperatureC}°C</strong><span>Сейчас</span></div>
              <div className="public-weather-stats"><span>Ветер <b>{weather.current.windSpeedKmh} км/ч</b></span><span>Осадки <b>{weather.current.precipitationMm} мм</b></span></div>
              <Space wrap>{weatherFlags?.frost && <Tag color="blue">Заморозки</Tag>}{weatherFlags?.strongWind && <Tag color="orange">Сильный ветер</Tag>}{weatherFlags?.snowfall && <Tag color="blue">Снег</Tag>}{weatherFlags?.rain && <Tag color="cyan">Дождь</Tag>}</Space>
            </> : <Text type="secondary">{weatherUnavailable ? 'Публичный прогноз временно недоступен.' : 'Загружаем актуальный прогноз…'}</Text>}
          </Card>
        </Col>
      </Row>
      <Card className="public-info-card public-announcements-card public-bento-card public-bento-meadow" title={<><CalendarOutlined/> Объявления кооператива</>}>
        {announcements.length ? announcements.map((item,index)=><div className="public-status-row" key={item.id??index}>
          <div><strong>{item.title}</strong><div><Text type="secondary">{item.body}</Text></div></div>
          {item.publishedAt && <Tag>{item.publishedAt}</Tag>}
        </div>) : <Text type="secondary">Новых опубликованных объявлений пока нет.</Text>}
      </Card>
    </section>

    <section className="public-section public-budget-section" id="budget">
      <div className="public-section-heading">
        <div><Text className="public-eyebrow">ОТКРЫТОСТЬ И ОТЧЁТНОСТЬ</Text><Title level={2}>Сметы · {landingContent.budgetPeriod}</Title></div>
        <Tag color="green">Плановые показатели</Tag>
      </div>
      <Card className="public-budget-card bento-budget-card">
        <div className="budget-switch-row">
          <Segmented size="large" value={budgetMode} onChange={value => setBudgetMode(value as 'membership' | 'target')}
            options={[{ label: 'Членская смета', value: 'membership' }, { label: 'Целевая смета', value: 'target' }]} />
          <Text type="secondary">Выбери вид сметы</Text>
        </div>
        <div className="budget-total-panel">
          <div>
            <Text className="public-eyebrow">{budgetMode === 'membership' ? 'ЧЛЕНСКАЯ СМЕТА' : 'ЦЕЛЕВАЯ СМЕТА'}</Text>
            <Title level={2} className="tabular-nums">{formatRub(budgetMode === 'membership' ? landingContent.budgetTotals.membershipPlanYearRub : landingContent.budgetTotals.targetPlanYearRub)}</Title>
            <Text type="secondary">План за год · фактическое исполнение по строкам не опубликовано</Text>
          </div>
          <SafetyCertificateOutlined className="public-large-icon"/>
        </div>
        <Paragraph className="budget-disclaimer">
          {budgetMode === 'membership'
            ? 'Плановые показатели приведены по проекту ФЭО. В документах не заполнены дата и номер протокола утверждения общим собранием. Фактическое исполнение ожидает сверки.'
            : 'Плановые расходы приведены по проекту ФЭО. Фактическое исполнение по каждой статье не подтверждено постатейной бухгалтерской расшифровкой.'}
        </Paragraph>
        {budgetMode === 'membership' && <Text type="secondary">План в месяц: {formatRub(landingContent.budgetTotals.membershipPlanMonthRub)}</Text>}
        {budgetMode === 'target' && <Text type="secondary">Расчётный целевой взнос на участок: {formatRub(landingContent.budgetTotals.targetPerPlotCalculatedRub)}</Text>}
        <div className="public-budget-lines">
          {(budgetMode === 'membership' ? landingContent.budget : landingContent.targetBudget).map(item => {
            const ready = typeof item.planRub === 'number' && item.planRub > 0 && typeof item.spentRub === 'number' && item.spentRub >= 0;
            const percent = ready ? Math.round((item.spentRub! / item.planRub!) * 1000) / 10 : 0;
            return <div className="public-budget-line" key={item.id}>
              <div className="public-budget-line-heading"><strong>{item.label}</strong></div>
              <div className="public-budget-values">
                <span>План: <b className="tabular-nums">{item.planRub === null ? '—' : formatRub(item.planRub)}</b></span>
                <span>Факт: <b className="tabular-nums">{ready ? formatRub(item.spentRub!) : 'Не опубликовано'}</b></span>
                {ready && <span>Исполнение: <b className="tabular-nums">{percent.toLocaleString('ru-RU')}%</b></span>}
              </div>
              {ready ? <Progress percent={Math.min(percent, 100)} status={percent > 100 ? 'exception' : 'normal'} showInfo={false}/> : <Tag color="gold">Фактическое исполнение по статье не опубликовано</Tag>}
              {item.note && <Text type="secondary">{item.note}</Text>}
            </div>;
          })}
        </div>
        <div className="budget-accounting-summary">
          <Title level={4}>Сводные показатели бухгалтерской отчётности · ГИР БО</Title>
          <Paragraph>Значения показаны по сводным строкам справки ГИР БО. Это не постатейная расшифровка сметы.</Paragraph>
          {landingContent.accountingSummaryGirBo.map(row => <div className="public-budget-line" key={row.year}>
            <strong>{row.year} год</strong>
            <div className="public-budget-values"><span>Поступления: <b className="tabular-nums">{formatRub(row.receivedRub)}</b></span><span>Расходы: <b className="tabular-nums">{formatRub(row.spentRub)}</b></span><span>Остаток: <b className="tabular-nums">{formatRub(row.cashEndRub)}</b></span></div>
          </div>)}
        </div>
        <div className="public-audit-note"><CheckCircleOutlined/><div><strong>Оговорка к бухгалтерской сводке</strong><span>{landingContent.accountingNote}</span></div></div>
        <div className="public-audit-note"><CheckCircleOutlined/><div><strong>Журнал аудита защищён от изменения задним числом</strong><span>На уровне базы данных проверяются запреты UPDATE / DELETE / TRUNCATE для журнала аудита. Проверка включена в CI.</span></div></div>
      </Card>
    </section>

    <section className="public-section" id="meetings">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОБЩИЕ РЕШЕНИЯ</Text><Title level={2}>Собрания кооператива</Title></div><CalendarOutlined className="public-heading-icon"/></div>
      <Card className="public-info-card">
        {meetings.length ? <div className="public-meetings">{meetings.map(item => <div className="public-meeting" key={item.id}><CalendarOutlined/><div><strong>{item.title}</strong><span>{item.date} {item.detail ? '· ' + item.detail : ''}</span></div></div>)}</div> :
          <Text type="secondary">{meetingsUnavailable ? 'Ближайшие собрания пока не внесены в публичные данные.' : 'Опубликованных ближайших собраний нет.'}</Text>}
        <div className="public-card-footer"><Text type="secondary">Решения и право голоса учитываются в действующем портале.</Text><Button type="link" onClick={onLogin}>Перейти в кабинет <ArrowRightOutlined/></Button></div>
      </Card>
    </section>

    <section className="public-section" id="territory">
      <div className="public-section-heading"><div><Text className="public-eyebrow">НАША ТЕРРИТОРИЯ</Text><Title level={2}>Ключевые точки СПК</Title></div><Text type="secondary">Схематичное расположение · не кадастровый план</Text></div>
      <Card className="territory-map-card">
        <div className="territory-plan-preview">
          <button type="button" className="territory-plan-image-button" onClick={() => setTerritoryPlanOpen(true)} aria-label="Увеличить схему территории">
            <img src={`${imageBase}territory-plan.png`} alt="План территории СПК Хорошово-1 с точками доступа" />
            <span>Нажми, чтобы увеличить схему</span>
          </button>
          <div className="territory-map-details">
            {landingContent.accessPoints.map((point,index) => <div className="territory-point" key={point.id}>
              <span className="territory-point-number">{index+1}</span><span><strong>{point.name}</strong><small>{point.detail}</small></span>
            </div>)}
          </div>
        </div>
        <details className="topo-plan-details">
          <summary>Инженерная схема и отметки рельефа</summary>
          <img src={`${imageBase}topo-plan.png`} alt="Инженерная схема территории и отметки рельефа" loading="lazy" />
        </details>
      </Card>
      <figure className="public-nature-panel">
        <div className="public-nature-heading">
          <Text className="public-eyebrow">ПЕЙЗАЖИ И ВПЕЧАТЛЕНИЯ</Text>
          <Title level={3}>Природа и настроение</Title>
        </div>
        <img
          className="public-nature-image"
          src={`${import.meta.env.BASE_URL}images/Cartina.png`}
          alt="Художественный пейзаж: река и деревянный мостик"
          loading="lazy"
        />
        <figcaption>Художественный пейзаж: река и деревянный мостик (Dejan Trajkovic, Connecting People)</figcaption>
      </figure>
      <Modal open={territoryPlanOpen} onCancel={() => setTerritoryPlanOpen(false)} footer={null} title="План территории СПК «Хорошово-1»" width="min(1100px, 96vw)">
        <img className="territory-plan-modal-image" src={`${imageBase}territory-plan.png`} alt="Увеличенный план территории с точками доступа" />
        <div className="territory-plan-modal-legend">
          {landingContent.accessPoints.map((point,index) => <div key={point.id}><strong>{index+1}. {point.name}</strong><span>{point.detail}</span></div>)}
        </div>
      </Modal>
    </section>

    <section className="public-help public-bento-card">
      <div><Text className="public-eyebrow">СОСЕДСКАЯ ПОМОЩЬ</Text>
        <img className="public-help-meadow-image" src={`${imageBase}meadow-bright.png`} alt="Солнечный цветущий луг среди берёз и сосен Хорошовского леса" /><Title level={2}>Хорошово начинается с участия</Title><Paragraph>Нужно сообщить о проблеме, предложить помощь или задать вопрос правлению? Используй обращение и чат в личном кабинете.</Paragraph>
        {landingContent.localHelpers.length > 0 ? <div className="public-helper-list">{landingContent.localHelpers.map(helper => <div className="public-helper" key={helper.id}><strong>{helper.role}</strong><span>{helper.contact}</span>{helper.note && <small>{helper.note}</small>}</div>)}</div> : <Text type="secondary">Контакты соседской помощи пока не опубликованы.</Text>}
      </div>
      <div className="public-help-action">
          <div className="public-channel-label">Чаты и каналы кооператива</div>
          <div className="public-channel-switch" role="group" aria-label="Выбор канала">
            {landingContent.messengerLinks.map(item => <Button className={`public-channel-button public-channel-${item.id}`} key={item.id} type={channel===item.id?'primary':'default'} onClick={() => setChannel(item.id)}>{item.label}</Button>)}
          </div>
          {landingContent.messengerLinks.map(item => <div className="public-channel-link" key={item.id}>
            {item.url ? <Button href={item.url} target="_blank" rel="noopener noreferrer" type={channel===item.id?'primary':'default'}>{'Открыть ' + item.label} <ArrowRightOutlined/></Button> : <><Button disabled>{item.label}</Button><Text type="secondary">Ожидает публикации</Text></>}
          </div>)}
          <Text type="secondary">{landingContent.messengerLinks.find(item => item.id===channel)?.note}</Text>
          <Button type="primary" size="large" onClick={onLogin}>Обратиться в правление <ArrowRightOutlined/></Button>
        </div>
    </section>

    <nav className="public-mobile-nav" aria-label="Быстрая навигация">
      <a href="#top"><span>⌂</span>Главная</a>
      <a href="#open-info"><span>◈</span>Новости</a>
      <a href="#budget"><span>₽</span>Сметы</a>
      <a href="#meetings"><span>▦</span>Собрания</a>
      <a href="#territory"><span>⌖</span>Территория</a>
    </nav>
    <Modal open={demoOpen} onCancel={() => setDemoOpen(false)} footer={<Button type="primary" onClick={() => setDemoOpen(false)}>Закрыть просмотр</Button>} title="Демо-просмотр для жюри" width={760}>
      <Alert type="info" showIcon message="Обезличенный демонстрационный режим" description="Это статический предпросмотр интерфейсов на условных примерах. Он не подключается к базе данных, не создаёт сессию и не предоставляет доступ к функциям кабинета."/>
      <div className="demo-preview">
        <div className="demo-preview-tabs">{['Кабинет садовода','Правление','Бухгалтерия','Ревизионная комиссия','Календарь','Обращения','Чат'].map(name => <Button key={name} type={demoSection===name?'primary':'default'} onClick={() => setDemoSection(name)}>{name}</Button>)}</div>
        <div className="demo-preview-panel">
          <Text className="public-eyebrow">ПРИМЕР ЭКРАНА · ДАННЫЕ УСЛОВНЫЕ</Text>
          <Title level={4}>{demoSection}</Title>
          <div className="demo-preview-grid">
            {activeDemo.metrics.map((metric,index) => <div key={metric}><small>Показатель {index+1}</small><strong>{metric}</strong></div>)}
          </div>
          <div className="demo-preview-rows">{activeDemo.rows.map(row => <div key={row}>{row}</div>)}</div>
          <Paragraph>Это макет раздела «{demoSection}» на условных данных. Реальные сведения и операции доступны только после входа через штатную авторизацию портала.</Paragraph>
        </div>
      </div>
    </Modal>
    <footer className="public-footer"><span>© СПК «Хорошово-1»</span><span>Открытость · Ответственность · Соседство</span><Button type="link" onClick={onLogin}>Войти в кабинет</Button></footer>
  </main>;
}
