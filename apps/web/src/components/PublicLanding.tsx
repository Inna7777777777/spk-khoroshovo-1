import { useEffect, useState } from 'react';
import { Button, Card, Col, Progress, Row, Space, Tag, Typography } from 'antd';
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

export default function PublicLanding({ onLogin }: { onLogin: () => void }) {
  const [contrast, setContrast] = useState(false);
  const [channel, setChannel] = useState<(typeof channels)[number]['key']>('max');
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [weatherUnavailable, setWeatherUnavailable] = useState(false);
  const [meetings, setMeetings] = useState<PublicMeeting[]>([]);
  const [meetingsUnavailable, setMeetingsUnavailable] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.contrast = contrast ? 'high' : 'normal';
    return () => { document.documentElement.dataset.contrast = 'normal'; };
  }, [contrast]);

  useEffect(() => {
    let active = true;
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
        const publishedRecords = SITE_CONTENT.meetings.map(m => ({ id: m.id, title: m.title, date: m.date, detail: [m.quorum, ...m.points].join(' · ') }));
        setMeetings([...publishedRecords, ...upcoming]);
      })
      .catch(() => {
        if (!active) return;
        setMeetings(SITE_CONTENT.meetings.map(m => ({ id: m.id, title: m.title, date: m.date, detail: [m.quorum, ...m.points].join(' · ') })));
        setMeetingsUnavailable(true);
      });
    return () => { active = false; };
  }, []);

  const weatherFlags = weather?.flags;
  return <main className="public-landing">
    <header className="public-topbar">
      <a className="public-brand" href="#top" aria-label="СПК Хорошово-1 — главная">
        <span className="public-brand-mark">Х1</span>
        <span><strong>{SITE_CONTENT.organization}</strong><small>Официальный портал кооператива</small></span>
      </a>
      <Space wrap>
        <Button icon={<EyeOutlined />} onClick={() => setContrast(v => !v)}>{contrast ? 'Обычный вид' : 'Крупно и контрастно'}</Button>
        <Button type="primary" onClick={onLogin}>Войти в кабинет <ArrowRightOutlined /></Button>
      </Space>
    </header>

    <section className="public-hero" id="top">
      <div className="public-hero-copy">
        <Tag className="public-kicker">МОСКОВСКАЯ ОБЛАСТЬ · КОЛОМЕНСКИЙ ОКРУГ</Tag>
        <Title>Хорошово —<br/><em>территория добрососедства</em></Title>
        <Paragraph>СПК «Хорошово-1» — открытая информация о жизни кооператива, инфраструктуре, собраниях и общих решениях.</Paragraph>
        <Space wrap>
          <Button type="primary" size="large" onClick={onLogin}>Войти в кабинет <ArrowRightOutlined /></Button>
          <Button size="large" href="#open-info">Открытая информация</Button>
        </Space>
        <div className="public-location"><EnvironmentOutlined /> Вблизи сёл Чанки и Нижнее Хорошово</div>
      </div>
      <div className="public-hero-art" aria-hidden="true">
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
          <span>ОГРН: <b className="tabular-nums">{SITE_CONTENT.legal.ogrn}</b></span><span>ИНН: <b className="tabular-nums">{SITE_CONTENT.legal.inn}</b></span><span>КПП: <b className="tabular-nums">{SITE_CONTENT.legal.kpp}</b></span><span>ОКПО: <b className="tabular-nums">{SITE_CONTENT.legal.okpo}</b></span><span>ОКВЭД: <b>{SITE_CONTENT.legal.okved}</b></span>
        </div>
        <Paragraph>{SITE_CONTENT.legal.fullName}. Регистрация: {SITE_CONTENT.legal.registeredAt}. Устав утверждён {SITE_CONTENT.legal.charterApprovedAt}.</Paragraph>
        <Paragraph>Кадастровый массив: {SITE_CONTENT.legal.cadastralArray}. {SITE_CONTENT.legal.planningOrder}.</Paragraph>
        <Paragraph>Территория массива: {SITE_CONTENT.territoryStats.arrayAreaHa.toLocaleString('ru-RU')} га; площадь площадки: {SITE_CONTENT.territoryStats.siteAreaHa.toLocaleString('ru-RU')} га; земли общего пользования: {SITE_CONTENT.territoryStats.commonLandSqm.toLocaleString('ru-RU')} м².</Paragraph>
        <Paragraph>Проектируемые участки: {SITE_CONTENT.territoryStats.plannedPlots}; с правообладателями: {SITE_CONTENT.territoryStats.ownedPlots}; без правообладателя: {SITE_CONTENT.territoryStats.unownedPlots}.</Paragraph>
      </Card>
    </section>

    <section className="public-section" id="open-info">
      <div className="public-section-heading"><div><Text className="public-eyebrow">СЕЙЧАС НА ТЕРРИТОРИИ</Text><Title level={2}>Что происходит</Title></div><Text type="secondary">Публичная информация кооператива</Text></div>
      <Row gutter={[16,16]}>
        <Col xs={24} md={12}>
          <Card className="public-info-card" title={<><ThunderboltOutlined/> Состояние инфраструктуры</>}>
            {SITE_CONTENT.infrastructure.map(item =>
              <div className="public-status-row" key={item.id}>
                <div><strong>{item.title}</strong><div><Text type="secondary">{item.detail}</Text></div></div>
                <Tag color={statusColors[item.status]}>{item.stateLabel}</Tag>
              </div>
            )}
            <Text type="secondary">Показываем только подтверждённые сведения. Актуальные статусы появятся после публикации ответственными лицами.</Text>
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card className="public-info-card public-weather-card" title={<><WifiOutlined/> Погода · Хорошово-1</>}>
            {weather ? <>
              <div className="public-weather-main"><strong>{weather.current.temperatureC}°C</strong><span>Сейчас</span></div>
              <div className="public-weather-stats"><span>Ветер <b>{weather.current.windSpeedKmh} км/ч</b></span><span>Осадки <b>{weather.current.precipitationMm} мм</b></span></div>
              <Space wrap>{weatherFlags?.frost && <Tag color="blue">Заморозки</Tag>}{weatherFlags?.strongWind && <Tag color="orange">Сильный ветер</Tag>}{weatherFlags?.snowfall && <Tag color="blue">Снег</Tag>}{weatherFlags?.rain && <Tag color="cyan">Дождь</Tag>}</Space>
            </> : <Text type="secondary">{weatherUnavailable ? 'Публичный прогноз временно недоступен.' : 'Загружаем актуальный прогноз…'}</Text>}
          </Card>
        </Col>
      </Row>
    </section>

    <section className="public-section public-budget-section">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОТКРЫТОСТЬ И ОТЧЁТНОСТЬ</Text><Title level={2}>Исполнение сметы · {SITE_CONTENT.budgetPeriod}</Title></div><Tag color="green">Открытый контроль</Tag></div>
      <Card className="public-budget-card">
        <div className="public-budget-copy">
          <SafetyCertificateOutlined className="public-large-icon"/>
          <Title level={3}>Членская смета · {SITE_CONTENT.budgetPeriod}</Title>
          <Paragraph>Плановые показатели приведены по проекту ФЭО. В документах не заполнены дата и номер протокола утверждения общим собранием. Фактическое исполнение по статьям ожидает сверки; оно не подменяется данными сводной бухгалтерской отчётности.</Paragraph>
          <Title level={3} className="tabular-nums">{formatRub(SITE_CONTENT.budgetTotals.membershipPlanYearRub)}</Title>
          <Text type="secondary">План за год · {formatRub(SITE_CONTENT.budgetTotals.membershipPlanMonthRub)} в месяц</Text>
        </div>
        <div className="public-budget-lines">
          {SITE_CONTENT.budget.map(item => {
            const ready = typeof item.planRub === 'number' && item.planRub > 0 && typeof item.spentRub === 'number' && item.spentRub >= 0;
            const percent = ready ? Math.round((item.spentRub! / item.planRub!) * 1000) / 10 : 0;
            return <div className="public-budget-line" key={item.id}>
              <div className="public-budget-line-heading"><strong>{item.label}</strong></div>
              <div className="public-budget-values"><span>План: <b className="tabular-nums">{item.planRub === null ? '—' : formatRub(item.planRub)}</b></span><span>Факт: <b className="tabular-nums">{ready ? formatRub(item.spentRub!) : 'Ожидает сверки'}</b></span>{ready && <span>Исполнение: <b className="tabular-nums">{percent.toLocaleString('ru-RU')}%</b></span>}</div>
              {ready ? <Progress percent={Math.min(percent, 100)} status={percent > 100 ? 'exception' : 'normal'} showInfo={false}/> : <Tag color="gold">Фактическое исполнение по статье не опубликовано</Tag>}
              {item.note && <Text type="secondary">{item.note}</Text>}
            </div>;
          })}
        </div>
        <div className="public-budget-copy">
          <Title level={3}>Целевая смета</Title>
          <Paragraph>Плановые расходы по проекту ФЭО. Фактическое исполнение по каждой статье не подтверждено постатейной бухгалтерской расшифровкой.</Paragraph>
          <Title level={3} className="tabular-nums">{formatRub(SITE_CONTENT.budgetTotals.targetPlanYearRub)}</Title>
          <Text type="secondary">Расчётный целевой взнос на участок: {formatRub(SITE_CONTENT.budgetTotals.targetPerPlotCalculatedRub)}</Text>
        </div>
        <div className="public-budget-lines">
          {SITE_CONTENT.targetBudget.map(item => {
            const ready = typeof item.planRub === 'number' && item.planRub > 0 && typeof item.spentRub === 'number' && item.spentRub >= 0;
            const percent = ready ? Math.round((item.spentRub! / item.planRub!) * 1000) / 10 : 0;
            return <div className="public-budget-line" key={item.id}>
              <div className="public-budget-line-heading"><strong>{item.label}</strong></div>
              <div className="public-budget-values"><span>План: <b className="tabular-nums">{item.planRub === null ? '—' : formatRub(item.planRub)}</b></span><span>Факт: <b className="tabular-nums">{ready ? formatRub(item.spentRub!) : 'Ожидает сверки'}</b></span>{ready && <span>Исполнение: <b className="tabular-nums">{percent.toLocaleString('ru-RU')}%</b></span>}</div>
              {ready ? <Progress percent={Math.min(percent, 100)} status={percent > 100 ? 'exception' : 'normal'} showInfo={false}/> : <Tag color="gold">Фактическое исполнение по статье не опубликовано</Tag>}
              {item.note && <Text type="secondary">{item.note}</Text>}
            </div>;
          })}
        </div>
        <div className="public-budget-copy">
          <Title level={3}>Сводные показатели бухгалтерской отчётности · ГИР БО</Title>
          <Paragraph>Значения показаны в рублях по сводным строкам справки ГИР БО. Это не постатейная расшифровка сметы.</Paragraph>
        </div>
        <div className="public-budget-lines">
          {SITE_CONTENT.accountingSummaryGirBo.map(row => <div className="public-budget-line" key={row.year}>
            <strong>{row.year} год</strong>
            <div className="public-budget-values"><span>Поступления: <b className="tabular-nums">{formatRub(row.receivedRub)}</b></span><span>Расходы: <b className="tabular-nums">{formatRub(row.spentRub)}</b></span><span>Остаток: <b className="tabular-nums">{formatRub(row.cashEndRub)}</b></span></div>
          </div>)}
        </div>
        <div className="public-audit-note"><CheckCircleOutlined/><div><strong>Оговорка к бухгалтерской сводке</strong><span>{SITE_CONTENT.accountingNote}</span></div></div>
        <div className="public-audit-note"><CheckCircleOutlined/><div><strong>Журнал аудита защищён от изменения задним числом</strong><span>На уровне базы данных проверяются запреты UPDATE / DELETE / TRUNCATE для журнала аудита. Проверка включена в CI.</span></div></div>
      </Card>
    </section>

    <section className="public-section">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОБЩИЕ РЕШЕНИЯ</Text><Title level={2}>Собрания кооператива</Title></div><CalendarOutlined className="public-heading-icon"/></div>
      <Card className="public-info-card">
        {meetings.length ? <div className="public-meetings">{meetings.map(item => <div className="public-meeting" key={item.id}><CalendarOutlined/><div><strong>{item.title}</strong><span>{item.date} {item.detail ? '· ' + item.detail : ''}</span></div></div>)}</div> :
          <Text type="secondary">{meetingsUnavailable ? 'Ближайшие собрания пока не внесены в публичные данные.' : 'Опубликованных ближайших собраний нет.'}</Text>}
        <div className="public-card-footer"><Text type="secondary">Решения и право голоса учитываются в действующем портале.</Text><Button type="link" onClick={onLogin}>Перейти в кабинет <ArrowRightOutlined/></Button></div>
      </Card>
    </section>

    <section className="public-section">
      <div className="public-section-heading"><div><Text className="public-eyebrow">НАША ТЕРРИТОРИЯ</Text><Title level={2}>Рядом друг с другом</Title></div></div>
      <Row gutter={[16,16]}>
        {SITE_CONTENT.territoryPoints.map(point => <Col xs={24} md={8} key={point.id}><Card className="public-place-card"><EnvironmentOutlined/><Title level={4}>{point.name}</Title><Text>{point.detail}</Text></Card></Col>)}
      </Row>
    </section>

    <section className="public-help">
      <div><Text className="public-eyebrow">СОСЕДСКАЯ ПОМОЩЬ</Text><Title level={2}>Хорошово начинается с участия</Title><Paragraph>Нужно сообщить о проблеме, предложить помощь или задать вопрос правлению? Используй обращение и чат в личном кабинете.</Paragraph>
        {SITE_CONTENT.localHelpers.length > 0 ? <div className="public-helper-list">{SITE_CONTENT.localHelpers.map(helper => <div className="public-helper" key={helper.id}><strong>{helper.role}</strong><span>{helper.contact}</span>{helper.note && <small>{helper.note}</small>}</div>)}</div> : <Text type="secondary">Контакты соседской помощи пока не опубликованы.</Text>}
      </div>
      <div className="public-help-action">
          <div className="public-channel-label">Чаты и каналы кооператива</div>
          <div className="public-channel-switch" role="group" aria-label="Выбор канала">
            {SITE_CONTENT.messengerLinks.map(item => <Button key={item.id} type={channel===item.id?'primary':'default'} onClick={() => setChannel(item.id)}>{item.label}</Button>)}
          </div>
          {SITE_CONTENT.messengerLinks.map(item => <div className="public-channel-link" key={item.id}>
            {item.url ? <Button href={item.url} target="_blank" rel="noopener noreferrer" type={channel===item.id?'primary':'default'}>{'Открыть ' + item.label} <ArrowRightOutlined/></Button> : <><Button disabled>{item.label}</Button><Text type="secondary">Ожидает публикации</Text></>}
          </div>)}
          <Text type="secondary">{SITE_CONTENT.messengerLinks.find(item => item.id===channel)?.note}</Text>
          <Button type="primary" size="large" onClick={onLogin}>Обратиться в правление <ArrowRightOutlined/></Button>
        </div>
    </section>

    <footer className="public-footer"><span>© СПК «Хорошово-1»</span><span>Открытость · Ответственность · Соседство</span><Button type="link" onClick={onLogin}>Войти в кабинет</Button></footer>
  </main>;
}
