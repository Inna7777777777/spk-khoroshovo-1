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
const formatRub = (value: number) => value.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });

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
        setMeetings(upcoming);
      })
      .catch(() => {
        if (!active) return;
        setMeetings(SITE_CONTENT.meetings.map(m => ({ id: m.id, title: m.title, date: m.date, detail: m.quorum })));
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
        <div className="public-budget-copy"><SafetyCertificateOutlined className="public-large-icon"/><Title level={3}>Каждый рубль должен быть объясним</Title><Paragraph>Плановые и фактические показатели ниже заполняются вручную в едином файле данных. Незаполненные суммы не заменяются макетными значениями.</Paragraph></div>
        <div className="public-budget-lines">
          {SITE_CONTENT.budget.map(item => {
            const ready = typeof item.planRub === 'number' && Number.isFinite(item.planRub) && item.planRub > 0 &&
              typeof item.spentRub === 'number' && Number.isFinite(item.spentRub) && item.spentRub >= 0;
            const percent = ready ? Math.round((item.spentRub! / item.planRub!) * 1000) / 10 : 0;
            return <div className="public-budget-line" key={item.id}>
              <div className="public-budget-line-heading"><strong>{item.label}</strong></div>
              {ready ? <>
                <div className="public-budget-values">
                  <span>План: <b className="tabular-nums">{formatRub(item.planRub!)}</b></span>
                  <span>Факт: <b className="tabular-nums">{formatRub(item.spentRub!)}</b></span>
                  <span>Исполнение: <b className="tabular-nums">{percent.toLocaleString('ru-RU')}%</b></span>
                </div>
                <Progress percent={Math.min(percent, 100)} status={percent > 100 ? 'exception' : 'normal'} showInfo={false}/>
              </> : <Tag color="gold">Ожидает внесения данных</Tag>}
              {item.note && <Text type="secondary">{item.note}</Text>}
            </div>;
          })}
        </div>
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
      <div className="public-help-action"><div className="public-channel-label">Канал для новостей и уведомлений</div><div className="public-channel-switch" role="group" aria-label="Выбор канала"><>{channels.map(item => <Button key={item.key} type={channel===item.key?'primary':'default'} onClick={() => setChannel(item.key)}>{item.label}</Button>)}</></div><Text type="secondary">Выбранный канал: {channels.find(item => item.key===channel)?.label}. Переключатель демонстрирует выбор; управление подпиской на уведомления выполняется отдельно.</Text><Button type="primary" size="large" onClick={onLogin}>Обратиться в правление <ArrowRightOutlined/></Button></div>
    </section>

    <footer className="public-footer"><span>© СПК «Хорошово-1»</span><span>Открытость · Ответственность · Соседство</span><Button type="link" onClick={onLogin}>Войти в кабинет</Button></footer>
  </main>;
}
