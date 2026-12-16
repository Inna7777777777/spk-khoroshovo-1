import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Modal, Progress, Row, Segmented, Space, Tag, Typography } from 'antd';
import {
  ArrowRightOutlined, CalendarOutlined, EnvironmentOutlined,
  EyeOutlined, SafetyCertificateOutlined, ThunderboltOutlined, WifiOutlined,
} from '@ant-design/icons';
import { api } from '../lib/api';
import { SITE_CONTENT, type NetworkStatus } from '../data/siteContent';

const { Title, Text, Paragraph } = Typography;
type WeatherData = {
  current: { temperatureC: number; windSpeedKmh: number; precipitationMm: number };
  flags?: { frost?: boolean; strongWind?: boolean; snowfall?: boolean; rain?: boolean };
};
type Announcement = { id?: string; title: string; body: string; publishedAt?: string };
type ApiMeeting = { id: string; title: string; startsAt: string; form?: string };
type PublicMeeting = { id: string; title: string; date: string; detail?: string };
type PublicOverrides = {
  announcements?: Announcement[];
  infrastructure?: typeof SITE_CONTENT.infrastructure;
  accessPoints?: typeof SITE_CONTENT.accessPoints;
  messengerLinks?: typeof SITE_CONTENT.messengerLinks;
  budget?: typeof SITE_CONTENT.budget;
  targetBudget?: typeof SITE_CONTENT.targetBudget;
  meetings?: PublicMeeting[];
  weather?: WeatherData;
};
const statusColors: Record<NetworkStatus, string> = { ok: 'green', seasonal: 'blue', warning: 'orange', pending: 'gold' };
const formatRub = (value: number) => value.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });
const navItems = [
  ['#open-info', 'Новости'], ['#budget', 'Сметы'], ['#meetings', 'Собрания'],
  ['#territory', 'Территория'], ['#help', 'Помощь'],
] as const;
const fallbackWeather = 'Погодные данные появятся здесь после подключения источника прогноза.';

export default function PublicLanding({ onLogin }: { onLogin: () => void }) {
  const [contrast, setContrast] = useState(false);
  const [largeText, setLargeText] = useState(false);
  const [content, setContent] = useState(SITE_CONTENT);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [meetings, setMeetings] = useState<PublicMeeting[]>([]);
  const [budgetMode, setBudgetMode] = useState<'membership' | 'target'>('membership');
  const [channel, setChannel] = useState('max');
  const [selectedPoint, setSelectedPoint] = useState(0);
  const [territoryPlanOpen, setTerritoryPlanOpen] = useState(false);
  const imageBase = `${import.meta.env.BASE_URL}images/`;

  useEffect(() => {
    document.documentElement.dataset.contrast = contrast ? 'high' : 'normal';
  }, [contrast]);

  useEffect(() => {
    document.documentElement.dataset.largeText = largeText ? 'true' : 'false';
    return () => { delete document.documentElement.dataset.largeText; };
  }, [largeText]);

  useEffect(() => {
    const nodes = document.querySelectorAll<HTMLElement>('.public-reveal');
    if (!('IntersectionObserver' in window)) {
      nodes.forEach(node => node.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -35px 0px' });
    nodes.forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    const applyOverrides = (data: PublicOverrides) => {
      if (!active || !data || typeof data !== 'object') return;
      setAnnouncements(Array.isArray(data.announcements) ? data.announcements : []);
      setContent(current => ({
        ...current,
        ...(Array.isArray(data.infrastructure) ? { infrastructure: data.infrastructure } : {}),
        ...(Array.isArray(data.accessPoints) ? { accessPoints: data.accessPoints } : {}),
        ...(Array.isArray(data.messengerLinks) ? { messengerLinks: data.messengerLinks } : {}),
        ...(Array.isArray(data.budget) ? { budget: data.budget } : {}),
        ...(Array.isArray(data.targetBudget) ? { targetBudget: data.targetBudget } : {}),
      }));
      if (Array.isArray(data.meetings)) setMeetings(data.meetings);
      if (data.weather) setWeather(data.weather);
    };

    // Локальное хранилище и JSON работают на GitHub Pages без API.
    try {
      const saved = localStorage.getItem('spk-public-content');
      if (saved) applyOverrides(JSON.parse(saved) as PublicOverrides);
    } catch { /* Повреждённые локальные данные не мешают загрузке страницы. */ }

    fetch(`${import.meta.env.BASE_URL}data/public-content.json`, { headers: { Accept: 'application/json' } })
      .then(response => response.ok ? response.json() as Promise<PublicOverrides> : null)
      .then(data => { if (data) applyOverrides(data); })
      .catch(() => undefined);

    api<{ content?: Record<string, unknown>; weather?: WeatherData | null; meetings?: ApiMeeting[] }>('public/landing')
      .then(value => {
        if (!active) return;
        const c = value.content ?? {};
        const notice = c.announcements as { items?: Announcement[] } | undefined;
        const infrastructure = c.infrastructure as { items?: typeof SITE_CONTENT.infrastructure } | undefined;
        const accessPoints = c.accessPoints as { items?: typeof SITE_CONTENT.accessPoints } | undefined;
        const messengerLinks = c.messengerLinks as { items?: typeof SITE_CONTENT.messengerLinks } | undefined;
        const membershipBudget = c.membershipBudget as { lines?: typeof SITE_CONTENT.budget } | undefined;
        const targetBudget = c.targetBudget as { lines?: typeof SITE_CONTENT.targetBudget } | undefined;
        if (Array.isArray(notice?.items)) setAnnouncements(notice.items);
        setContent(current => ({
          ...current,
          ...(Array.isArray(infrastructure?.items) ? { infrastructure: infrastructure.items } : {}),
          ...(Array.isArray(accessPoints?.items) ? { accessPoints: accessPoints.items } : {}),
          ...(Array.isArray(messengerLinks?.items) ? { messengerLinks: messengerLinks.items } : {}),
          ...(Array.isArray(membershipBudget?.lines) ? { budget: membershipBudget.lines } : {}),
          ...(Array.isArray(targetBudget?.lines) ? { targetBudget: targetBudget.lines } : {}),
        }));
        if (value.weather) setWeather(value.weather);
        if (Array.isArray(value.meetings)) {
          const upcoming = value.meetings
            .filter(item => Number.isFinite(Date.parse(item.startsAt)) && Date.parse(item.startsAt) >= Date.now())
            .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
            .slice(0, 3)
            .map(item => ({ id: item.id, title: item.title, date: new Date(item.startsAt).toLocaleString('ru-RU'), detail: item.form }));
          if (upcoming.length) setMeetings(upcoming);
        }
      })
      .catch(() => undefined);

    api<WeatherData>('weather').then(value => { if (active) setWeather(value); }).catch(() => undefined);
    api<ApiMeeting[]>('meetings').then(value => {
      if (!active || !Array.isArray(value)) return;
      const upcoming = value.filter(item => Number.isFinite(Date.parse(item.startsAt)) && Date.parse(item.startsAt) >= Date.now())
        .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).slice(0, 3)
        .map(item => ({ id: item.id, title: item.title, date: new Date(item.startsAt).toLocaleString('ru-RU'), detail: item.form }));
      if (upcoming.length) setMeetings(upcoming);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const selectedMessenger = content.messengerLinks.find(item => item.id === channel);
  const budgetLines = budgetMode === 'membership' ? content.budget : content.targetBudget;
  const budgetTotal = budgetMode === 'membership' ? content.budgetTotals.membershipPlanYearRub : content.budgetTotals.targetPlanYearRub;
  const staticMeetings = useMemo(() => content.meetings.map(item => ({
    id: item.id, title: item.title, date: item.date, detail: item.quorum,
  })), [content.meetings]);
  const visibleMeetings = meetings.length ? meetings : staticMeetings;

  return <main className="public-landing" id="main-content" tabIndex={-1}>\n    <a className="public-skip-link" href="#main-content">Перейти к основному содержимому</a>
    <header className="public-topbar">
      <a className="public-brand" href="#top" aria-label="СПК Хорошово-1 — главная">
        <img className="public-brand-logo" src={`${imageBase}logo-khoroshovo-1.png`} alt="" />
        <span><strong>{content.organization}</strong><small>Официальный портал кооператива</small></span>
      </a>
      <nav className="public-desktop-nav" aria-label="Основная навигация">
        {navItems.map(([href, label]) => <a href={href} key={href}>{label}</a>)}
      </nav>
      <Space wrap>
        <Button icon={<EyeOutlined />} aria-pressed={contrast || largeText} onClick={() => { setContrast(value => !value); setLargeText(value => !value); }}>{contrast ? 'Обычный вид' : 'Крупно и контрастно'}</Button>
        <Button type="primary" onClick={onLogin}>Личный кабинет <ArrowRightOutlined /></Button>
      </Space>
    </header>

    <section className="public-hero" id="top">
      <div className="public-hero-copy">
        <Tag className="public-kicker"><span className="public-live-dot" /> МОСКОВСКАЯ ОБЛАСТЬ · КОЛОМЕНСКИЙ ОКРУГ</Tag>
        <Title><span className="hero-title-line">Хорошово —</span><em className="hero-title-line hero-title-accent">территория</em><em className="hero-title-line hero-title-accent hero-title-last">добрососедства</em></Title>
        <Paragraph>Место, где важны земля, природа и люди рядом. Открытая информация о жизни СПК «Хорошово-1» — для каждого садовода.</Paragraph>
        <Space wrap className="public-hero-actions">
          <Button className="public-cta-primary" type="primary" size="large" onClick={onLogin}>Войти в кабинет <ArrowRightOutlined /></Button>
          <Button size="large" href="#open-info">Узнать о кооперативе</Button>
        </Space>
        <div className="public-location"><EnvironmentOutlined /> Вблизи сёл Чанки и Нижнее Хорошово</div>
      </div>
      <div className="public-hero-art">
        <img className="public-hero-image" src={`${imageBase}hero-forest.webp`} alt="Природный пейзаж территории Хорошово" width="1600" height="1000" loading="eager" decoding="async" />
        <div className="public-hero-image-shade" />
        <div className="public-art-caption">ХОРОШОВО · НАШЕ МЕСТО</div>
      </div>
    </section>

    <section className="public-facts public-reveal" aria-label="О кооперативе в цифрах">
      <div><strong>{content.territoryStats.arrayAreaHa.toLocaleString('ru-RU')} га</strong><span>территория массива</span></div>
      <div><strong>{content.territoryStats.commonLandSqm.toLocaleString('ru-RU')} м²</strong><span>земли общего пользования</span></div>
      <div><strong>{content.territoryStats.plannedPlots}</strong><span>проектируемых участков</span></div>
      <div><strong>{content.territoryStats.ownedPlots}</strong><span>участков с правообладателями</span></div>
    </section>

    <section className="public-section public-reveal" id="open-info">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ЖИЗНЬ КООПЕРАТИВА</Text><Title level={2}>Что происходит</Title></div><Text type="secondary">Публичные сведения и полезные обновления</Text></div>
      <Row gutter={[18, 18]}>
        <Col xs={24} lg={14}>
          <Card className="public-info-card public-infrastructure-card" title={<><ThunderboltOutlined /> Инфраструктура</>}>
            {content.infrastructure.map(item => <div className="public-status-row" key={item.id}>
              <div><strong>{item.title}</strong><p>{item.detail}</p></div>
              <Tag color={statusColors[item.status]}>{item.stateLabel}</Tag>
            </div>)}
            <p className="public-source-note">Статусы и пояснения приведены по имеющимся документам и обращениям. Это не онлайн-мониторинг оборудования.</p>
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card className="public-weather-card public-bento-card" title={<><WifiOutlined /> Погода в Хорошово</>}>
            {weather ? <>
              <div className="public-weather-main"><strong>{weather.current.temperatureC}°</strong><span>Текущая температура</span></div>
              <div className="public-weather-stats"><span>Ветер <b>{weather.current.windSpeedKmh} км/ч</b></span><span>Осадки <b>{weather.current.precipitationMm} мм</b></span></div>
              <Space wrap>{weather.flags?.frost && <Tag color="blue">Заморозки</Tag>}{weather.flags?.strongWind && <Tag color="orange">Сильный ветер</Tag>}{weather.flags?.snowfall && <Tag color="blue">Снег</Tag>}{weather.flags?.rain && <Tag color="cyan">Дождь</Tag>}</Space>
            </> : <div className="public-weather-fallback"><span className="weather-sun">☀</span><strong>Погода меняется — планы остаются</strong><p>{fallbackWeather}</p></div>}
          </Card>
          <Card className="public-info-card public-announcements-card" title={<><CalendarOutlined /> Объявления</>}>
            {announcements.length ? announcements.map((item, index) => <article className="public-announcement" key={item.id ?? index}>
              <strong>{item.title}</strong><p>{item.body}</p>{item.publishedAt && <small>{item.publishedAt}</small>}
            </article>) : <p className="public-empty-state">Здесь будут появляться объявления правления и важные новости кооператива.</p>}
          </Card>
        </Col>
      </Row>
    </section>

    <section className="public-section public-budget-section public-reveal" id="budget">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ФИНАНСОВАЯ ОТКРЫТОСТЬ</Text><Title level={2}>Сметы и отчётность</Title></div><Tag color="green">Плановые показатели</Tag></div>
      <Card className="public-budget-card">
        <div className="budget-switch-row">
          <Segmented size="large" block value={budgetMode} onChange={value => setBudgetMode(value as 'membership' | 'target')}
            options={[{ label: 'Членская смета', value: 'membership' }, { label: 'Целевая смета', value: 'target' }]} />
        </div>
        <div className="budget-total-panel">
          <div><Text className="public-eyebrow">{budgetMode === 'membership' ? 'ЧЛЕНСКАЯ СМЕТА' : 'ЦЕЛЕВАЯ СМЕТА'}</Text>
            <Title level={2}>{formatRub(budgetTotal)}</Title><Text>Плановая сумма за год</Text>
          </div><SafetyCertificateOutlined className="public-large-icon" />
        </div>
        <Paragraph className="budget-disclaimer">{budgetMode === 'membership'
          ? 'Показатели приведены по проекту ФЭО 2025–2026 гг. Дата и номер протокола утверждения в представленном проекте не заполнены; план не следует считать утверждённой сметой.'
          : 'Плановые расходы приведены по проекту ФЭО. Расчёт целевого взноса на участок — ориентир проекта, а не подтверждение фактического начисления.'}</Paragraph>
        <div className="public-budget-meta">{budgetMode === 'membership'
          ? <>План в месяц: <strong>{formatRub(content.budgetTotals.membershipPlanMonthRub)}</strong></>
          : <>Расчётный целевой взнос на участок: <strong>{formatRub(content.budgetTotals.targetPerPlotCalculatedRub)}</strong></>}</div>
        <div className="public-budget-lines">{budgetLines.map(item => {
          const hasFact = typeof item.spentRub === 'number' && typeof item.planRub === 'number' && item.planRub > 0;
          const percent = hasFact ? Math.round((item.spentRub! / item.planRub!) * 1000) / 10 : 0;
          return <div className="public-budget-line" key={item.id}>
            <strong>{item.label}</strong>
            <div className="public-budget-values"><span>План <b>{item.planRub === null ? '—' : formatRub(item.planRub)}</b></span>
              {hasFact && <><span>Факт <b>{formatRub(item.spentRub!)}</b></span><span>Исполнение <b>{percent.toLocaleString('ru-RU')}%</b></span></>}
            </div>
            {hasFact && <Progress percent={Math.min(percent, 100)} status={percent > 100 ? 'exception' : 'normal'} showInfo={false} />}
            {item.note && <small>{item.note}</small>}
          </div>;
        })}</div>
        <div className="budget-accounting-summary"><Title level={4}>Сводные показатели ГИР БО</Title>
          <p>Сводные строки бухгалтерской отчётности — отдельно от постатейного исполнения смет.</p>
          <div className="accounting-years">{content.accountingSummaryGirBo.map(row => <div key={row.year}>
            <strong>{row.year}</strong><span>Поступления <b>{formatRub(row.receivedRub)}</b></span>
            <span>Расходы <b>{formatRub(row.spentRub)}</b></span><span>Остаток <b>{formatRub(row.cashEndRub)}</b></span>
          </div>)}</div>
          <Alert type="info" showIcon message="Пояснение к сводным данным" description={content.accountingNote} />
        </div>
      </Card>
    </section>

    <section className="public-section public-reveal" id="meetings">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОБЩИЕ РЕШЕНИЯ</Text><Title level={2}>Собрания и заседания</Title></div></div>
      <Card className="public-info-card">
        <div className="public-meetings">{visibleMeetings.map(item => <article className="public-meeting" key={item.id}>
          <CalendarOutlined /><div><strong>{item.title}</strong><span>{item.date}{item.detail ? ` · ${item.detail}` : ''}</span></div>
        </article>)}</div>
        <p className="public-source-note">В списке могут отображаться как опубликованные сведения, так и действующие регламентные положения. Проект протокола не означает, что документ подписан.</p>
        <Button type="link" onClick={onLogin}>Документы и решения в кабинете <ArrowRightOutlined /></Button>
      </Card>
    </section>

    <section className="public-section public-reveal" id="territory">
      <div className="public-section-heading"><div><Text className="public-eyebrow">НАША ТЕРРИТОРИЯ</Text><Title level={2}>Ключевые точки</Title></div><Text type="secondary">План территории и точки доступа</Text></div>
      <Card className="territory-map-card">
        <div className="territory-plan-preview">
          <button type="button" className="territory-plan-image-button" onClick={() => setTerritoryPlanOpen(true)} aria-label="Увеличить план территории">
            <img src={`${imageBase}territory-plan.png`} alt="План территории СПК Хорошово-1" width="1600" height="1100" loading="lazy" decoding="async" /><span>Открыть крупнее</span>
          </button>
          <div className="territory-map-details">{content.accessPoints.map((point, index) => <button type="button"
            className={`territory-point ${selectedPoint === index ? 'is-active' : ''}`} key={point.id}
            onClick={() => setSelectedPoint(index)} aria-pressed={selectedPoint === index}>
            <span className="territory-point-number">{index + 1}</span><span><strong>{point.name}</strong><small>{point.detail}</small></span>
          </button>)}</div>
        </div>
        <details className="topo-plan-details"><summary>Инженерная схема и отметки рельефа</summary>
          <img src={`${imageBase}topo-plan.png`} alt="Инженерная схема территории и отметки рельефа" width="1600" height="1100" loading="lazy" decoding="async" /></details>
      </Card>
      <figure className="public-nature-panel"><Text className="public-eyebrow">ПЕЙЗАЖИ И ВПЕЧАТЛЕНИЯ</Text><Title level={3}>Природа и настроение</Title>
        <img className="public-nature-image" src={`${imageBase}Cartina.png`} alt="Художественный пейзаж: река и деревянный мостик" width="1200" height="675" loading="lazy" decoding="async" />
        <figcaption>Художественный пейзаж: река и деревянный мостик (Dejan Trajkovic, Connecting People)</figcaption>
      </figure>
      <Modal open={territoryPlanOpen} onCancel={() => setTerritoryPlanOpen(false)} footer={null} title="План территории СПК «Хорошово-1»" width="min(1100px, 96vw)">
        <img className="territory-plan-modal-image" src={`${imageBase}territory-plan.png`} alt="Увеличенный план территории" />
      </Modal>
    </section>

    <section className="public-help public-reveal" id="help">
      <div><Text className="public-eyebrow">СОСЕДСКАЯ ПОМОЩЬ</Text>
        <img className="public-help-meadow-image" src={`${imageBase}meadow-bright.webp`} alt="Зелёный луг и деревья" width="1200" height="525" loading="lazy" decoding="async" />
        <Title level={2}>Хорошово начинается с участия</Title>
        <Paragraph>Есть вопрос, идея или желание помочь? Выбери удобный канал связи или направь обращение через личный кабинет.</Paragraph>
        <div className="public-helper-list">{content.localHelpers.map(helper => <div className="public-helper" key={helper.id}>
          <strong>{helper.role}</strong><span>{helper.contact}</span>{helper.note && <small>{helper.note}</small>}
        </div>)}</div>
      </div>
      <div className="public-help-action"><strong>Чаты и каналы кооператива</strong>
        <div className="public-channel-switch" role="group" aria-label="Выбор канала связи">
          {content.messengerLinks.map(item => <Button key={item.id} className="public-channel-button" type={channel === item.id ? 'primary' : 'default'} onClick={() => setChannel(item.id)}>{item.label}</Button>)}
        </div>
        <p>{selectedMessenger?.note}</p>
        {selectedMessenger?.url && <Button href={selectedMessenger.url} target="_blank" rel="noopener noreferrer" size="large">Открыть {selectedMessenger.label} <ArrowRightOutlined /></Button>}
        <Button type="primary" size="large" onClick={onLogin}>Обратиться в правление <ArrowRightOutlined /></Button>
      </div>
    </section>

    <nav className="public-mobile-nav" aria-label="Быстрая навигация">
      <a href="#top"><span>⌂</span>Главная</a><a href="#open-info"><span>◈</span>Новости</a><a href="#budget"><span>₽</span>Сметы</a>
      <a href="#meetings"><span>▦</span>Собрания</a><a href="#territory"><span>⌖</span>План</a>
    </nav>
    <footer className="public-footer"><div><strong>{content.organization}</strong><span>{content.legal.fullName}</span></div>
      <span>Открытость · Ответственность · Соседство</span><Button type="link" onClick={onLogin}>Войти в кабинет <ArrowRightOutlined /></Button>
    </footer>
  </main>;
}
