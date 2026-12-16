import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Input, Modal, Progress, Row, Segmented, Skeleton, Space, Tag, Typography } from 'antd';
import {
  ArrowRightOutlined, CalendarOutlined, EnvironmentOutlined,
  EyeOutlined, SafetyCertificateOutlined, ThunderboltOutlined, WifiOutlined,
} from '@ant-design/icons';

const { Title, Text, Paragraph } = Typography;
type NetworkStatus = 'ok' | 'seasonal' | 'warning' | 'pending';
type WeatherData = {
  current: { temperatureC: number; windSpeedKmh: number; precipitationMm: number };
  flags?: { frost?: boolean; strongWind?: boolean; snowfall?: boolean; rain?: boolean };
};
type Announcement = { id?: string; title: string; body: string; publishedAt?: string };
type PublicMeeting = { id: string; title: string; date: string; detail?: string; startsAt?: string };
type MeetingData = { id: string; title: string; date?: string; quorum?: string; points?: string[]; startsAt?: string; form?: string; documents?: PublicDocument[] };
type BudgetLine = { id: string; label: string; planRub: number | null; spentRub: number | null; note?: string; documents?: PublicDocument[] };
type InfrastructureItem = { id: string; title: string; status: NetworkStatus; stateLabel: string; detail: string };
type AccessPoint = { id: string; name: string; detail: string };
type MessengerLink = { id: string; label: string; url: string | null; note: string };
type LocalHelper = { id: string; role: string; contact: string; note: string };
type AccountingYear = { year: number; receivedRub: number; spentRub: number; cashEndRub: number };
type PublicDocument = { id: string; title: string; fileName: string; path: string; sizeLabel?: string; sha256?: string };
type DemoDocument = PublicDocument & { size: number; mimeType: string; role: DemoRole; demoOnly: true };
type PublicContent = {
  organization: string;
  legal: { fullName: string; [key: string]: string };
  location: string;
  territoryStats: {
    arrayAreaHa: number; siteAreaHa: number; commonLandSqm: number; individualLandSqm: number;
    plotAreaSqm: string; plannedPlots: number; ownedPlots: number; unownedPlots: number;
  };
  budgetPeriod: string;
  budgetTotals: {
    membershipPlanYearRub: number; membershipPlanMonthRub: number;
    targetPlanYearRub: number; targetPerPlotCalculatedRub: number;
  };
  accountingSummaryGirBo: AccountingYear[];
  accountingNote: string;
  localHelpers: LocalHelper[];
  infrastructure: InfrastructureItem[];
  budget: BudgetLine[];
  targetBudget: BudgetLine[];
  accessPoints: AccessPoint[];
  messengerLinks: MessengerLink[];
  documents?: PublicDocument[];
};
type DemoRole = 'CHAIRMAN' | 'BOARD' | 'ACCOUNTANT' | 'AUDITOR' | 'GARDENER_MEMBER';
type DemoRoleData = { role: DemoRole; label: string; title: string; description: string; panels: Array<{ label: string; value: string; detail: string }>; permissions: string[] };
type LoadedPublicData = {
  content: PublicContent;
  announcements: Announcement[];
  meetings: PublicMeeting[];
  weather: WeatherData | null;
  weatherFallback: string;
  updatedAt: string;
};
const USE_API = import.meta.env.VITE_USE_API !== 'false';
const DATA_SOURCE = USE_API && import.meta.env.VITE_DATA_SOURCE === 'api' ? 'api' : 'static';
const API_BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const CACHE_KEY = `spk-public-data:v2:${DATA_SOURCE}:${API_BASE_URL}:${import.meta.env.BASE_URL}`;
const CACHE_TTL_MS = 5 * 60 * 1000;
const statusColors: Record<NetworkStatus, string> = { ok: 'green', seasonal: 'blue', warning: 'orange', pending: 'gold' };
const formatRub = (value: number) => value.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });
const isSafeExternalUrl = (value: string | null | undefined): value is string => { if (!value) return false; try { return new URL(value).protocol === 'https:'; } catch { return false; } };
const formatUpdatedTime = (value: string) => new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }).format(new Date(value));
const navItems = [
  ['#open-info', 'Новости'], ['#budget', 'Сметы'], ['#meetings', 'Собрания'],
  ['#territory', 'Территория'], ['#help', 'Помощь'],
] as const;


function readCachedData(): LoadedPublicData | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as { savedAt: number; data: LoadedPublicData };
    if (!cached.data?.content || !cached.savedAt || Date.now() - cached.savedAt > CACHE_TTL_MS) return null;
    return cached.data;
  } catch {
    return null;
  }
}

function saveCachedData(data: LoadedPublicData): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // Private browsing or a full storage quota must not break the public page.
  }
}

async function fetchJson<T>(path: string, force: boolean, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      headers: { Accept: 'application/json' },
      cache: force ? 'no-store' : 'default',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${path}`);
    return await response.json() as T;
  } finally {
    window.clearTimeout(timeout);
  }
}

function normaliseMeetings(items: MeetingData[]): PublicMeeting[] {
  return items.map(item => {
    if (item.startsAt) {
      const timestamp = Date.parse(item.startsAt);
      return {
        id: item.id, title: item.title,
        date: Number.isFinite(timestamp) ? new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' }).format(new Date(timestamp)) : item.startsAt,
        startsAt: item.startsAt, detail: item.form,
      };
    }
    return { id: item.id, title: item.title, date: item.date ?? 'Дата не указана', detail: item.quorum };
  });
}

type LandingApiPayload = {
  landing: Omit<PublicContent, 'infrastructure' | 'budget' | 'targetBudget' | 'accessPoints' | 'messengerLinks'>;
  infrastructure?: InfrastructureItem[];
  budgetMembership?: BudgetLine[];
  budgetTarget?: BudgetLine[];
  announcements?: Announcement[];
  meetings?: MeetingData[];
  messengers?: MessengerLink[];
  accessPoints?: AccessPoint[];
  weather?: WeatherData | null;
  weatherFallback?: string;
  data?: LandingApiPayload;
};

async function fetchApiData(force: boolean): Promise<LoadedPublicData> {
  if (!API_BASE_URL) throw new Error('VITE_API_URL не задана');
  const base = `${API_BASE_URL}/public`;
  const request = <T,>(path: string) => fetchJson<T>(`${base}${path}`, force);
  const landingResponse = await request<LandingApiPayload>('/landing');
  const landing = landingResponse.data ?? landingResponse;

  const optional = async <T,>(path: string, fallback: T): Promise<T> => {
    try { return await request<T>(path); } catch { return fallback; }
  };
  const [infrastructure, budgetMembership, budgetTarget, announcements, meetings, messengers, accessPoints, weather] = await Promise.all([
    optional('/infrastructure', landing.infrastructure ?? []),
    optional('/budget-membership', landing.budgetMembership ?? []),
    optional('/budget-target', landing.budgetTarget ?? []),
    optional('/announcements', landing.announcements ?? []),
    optional('/meetings', landing.meetings ?? []),
    optional('/messengers', landing.messengers ?? []),
    optional('/access-points', landing.accessPoints ?? []),
    optional<WeatherData | null>('/weather', landing.weather ?? null),
  ]);

  if (!landing.landing || !Array.isArray(infrastructure) || !Array.isArray(budgetMembership) ||
      !Array.isArray(budgetTarget) || !Array.isArray(announcements) || !Array.isArray(meetings) ||
      !Array.isArray(messengers) || !Array.isArray(accessPoints)) {
    throw new Error('Ответ API не соответствует контракту публичных данных');
  }
  const result: LoadedPublicData = {
    content: {
      ...landing.landing,
      infrastructure,
      budget: budgetMembership,
      targetBudget: budgetTarget,
      accessPoints,
      messengerLinks: messengers,
    },
    announcements,
    meetings: normaliseMeetings(meetings),
    weather,
    weatherFallback: landing.weatherFallback ?? (await fetchJson<{ message?: string }>(`${import.meta.env.BASE_URL}data/weather-fallback.json`, force)).message ?? '',
    updatedAt: new Date().toISOString(),
  };
  saveCachedData(result);
  return result;
}

/**
 * Единая точка загрузки публичных данных.
 * VITE_DATA_SOURCE=api: API-first, затем fallback на public/data/*.json.
 * VITE_DATA_SOURCE=static: только локальные JSON-файлы.
 */
export async function loadPublicData(force = false): Promise<LoadedPublicData> {
  if (!force) {
    const cached = readCachedData();
    if (cached) return cached;
  }

  if (DATA_SOURCE === 'api') {
    try {
      const apiData = await fetchApiData(force);
      return apiData;
    } catch (error) {
      console.warn('Public API unavailable; falling back to static JSON.', error);
    }
  }

  const dataBase = `${import.meta.env.BASE_URL}data/`;
  const [landing, infrastructure, budget, targetBudget, announcements, meetings, messengers, accessPoints, weatherFallbackData] = await Promise.all([
    fetchJson<Omit<PublicContent, 'infrastructure' | 'budget' | 'targetBudget' | 'accessPoints' | 'messengerLinks'>>(`${dataBase}landing.json`, force),
    fetchJson<InfrastructureItem[]>(`${dataBase}infrastructure.json`, force),
    fetchJson<BudgetLine[]>(`${dataBase}budget-membership.json`, force),
    fetchJson<BudgetLine[]>(`${dataBase}budget-target.json`, force),
    fetchJson<Announcement[]>(`${dataBase}announcements.json`, force),
    fetchJson<MeetingData[]>(`${dataBase}meetings.json`, force),
    fetchJson<MessengerLink[]>(`${dataBase}messengers.json`, force),
    fetchJson<AccessPoint[]>(`${dataBase}access-points.json`, force),
    fetchJson<{ message?: string }>(`${dataBase}weather-fallback.json`, force),
  ]);

  const result: LoadedPublicData = {
    content: { ...landing, infrastructure, budget, targetBudget, accessPoints, messengerLinks: messengers },
    announcements,
    meetings: normaliseMeetings(meetings),
    weather: null,
    weatherFallback: weatherFallbackData.message ?? '',
    updatedAt: new Date().toISOString(),
  };
  saveCachedData(result);
  return result;
}

function getPrerenderedData(): LoadedPublicData | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as Window & { __SPK_PUBLIC_INITIAL_DATA__?: LoadedPublicData }).__SPK_PUBLIC_INITIAL_DATA__;
}

export default function PublicLanding({ onLogin, apiEnabled = true, initialData = getPrerenderedData() }: { onLogin: () => void; apiEnabled?: boolean; initialData?: LoadedPublicData }) {
  const [contrast, setContrast] = useState(false);
  const [largeText, setLargeText] = useState(false);
  const [content, setContent] = useState<PublicContent | null>(initialData?.content ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(initialData?.updatedAt ?? null);
  const [announcements, setAnnouncements] = useState<Announcement[]>(initialData?.announcements ?? []);
  const [weather, setWeather] = useState<WeatherData | null>(initialData?.weather ?? null);
  const [weatherFallbackText, setWeatherFallbackText] = useState(initialData?.weatherFallback ?? '');
  const [meetings, setMeetings] = useState<PublicMeeting[]>(initialData?.meetings ?? []);
  const [budgetMode, setBudgetMode] = useState<'membership' | 'target'>('membership');
  const [channel, setChannel] = useState('max');
  const [selectedPoint, setSelectedPoint] = useState(0);
  const [territoryPlanOpen, setTerritoryPlanOpen] = useState(false);
  const [demoRoles, setDemoRoles] = useState<DemoRoleData[]>([]);
  const [selectedDemoRole, setSelectedDemoRole] = useState<DemoRole>('CHAIRMAN');
  const [demoSpentRub, setDemoSpentRub] = useState('');
  const [demoDocuments, setDemoDocuments] = useState<DemoDocument[]>([]);
  const [demoFileError, setDemoFileError] = useState('');
  const [demoFileBusy, setDemoFileBusy] = useState(false);
  const imageBase = `${import.meta.env.BASE_URL}images/`;

  useEffect(() => {
    document.documentElement.dataset.contrast = contrast ? 'high' : 'normal';
  }, [contrast]);

  useEffect(() => {
    let active = true;
    fetchJson<DemoRoleData[]>(`${import.meta.env.BASE_URL}data/role-demos.json`, false)
      .then(data => { if (active) setDemoRoles(data); })
      .catch(() => { if (active) setDemoRoles([]); });
    return () => { active = false; };
  }, []);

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
  }, [content]);

  const applyLoadedData = useCallback((data: LoadedPublicData) => {
    setContent(data.content);
    setAnnouncements(data.announcements);
    setMeetings(data.meetings);
    setWeather(data.weather);
    setWeatherFallbackText(data.weatherFallback);
    setLastUpdated(data.updatedAt);
  }, []);

  const refreshData = useCallback(async (force = true) => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await loadPublicData(force);
      applyLoadedData(data);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Не удалось загрузить публичные данные.');
    } finally {
      setLoading(false);
    }
  }, [applyLoadedData]);

  useEffect(() => {
    void refreshData(false);
  }, [refreshData, initialData]);

  const selectedMessenger = content?.messengerLinks.find(item => item.id === channel);
  const selectedDemo = demoRoles.find(item => item.role === selectedDemoRole);
  const demoBudgetLine = content?.budget[0];
  const publicDocuments = content?.documents ?? [];

  const addDemoDocument = async (file?: File) => {
    setDemoFileError('');
    if (!file) return;
    const allowed: Record<string, { mime: string; extension: string }> = {
      pdf: { mime: 'application/pdf', extension: '.pdf' },
      xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: '.xlsx' },
      docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', extension: '.docx' },
      png: { mime: 'image/png', extension: '.png' },
      jpg: { mime: 'image/jpeg', extension: '.jpg' },
      jpeg: { mime: 'image/jpeg', extension: '.jpeg' },
    };
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const spec = allowed[extension];
    if (!spec || (file.type && file.type !== spec.mime)) { setDemoFileError('Недопустимый тип файла. Разрешены только PDF, XLSX, DOCX, PNG и JPG.'); return; }
    if (file.size <= 0 || file.size > 15 * 1024 * 1024) { setDemoFileError('Размер файла должен быть больше 0 и не превышать 15 МБ.'); return; }
    if (!globalThis.crypto?.subtle) { setDemoFileError('Браузер не поддерживает SHA-256 в безопасном контексте HTTPS.'); return; }
    setDemoFileBusy(true);
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      const doc: DemoDocument = { id: globalThis.crypto.randomUUID(), title: file.name, fileName: file.name, path: '', sizeLabel: `${(file.size / 1024 / 1024).toFixed(2)} МБ`, sha256, size: file.size, mimeType: file.type || spec.mime, role: selectedDemoRole, demoOnly: true };
      setDemoDocuments(items => [doc, ...items]);
    } catch { setDemoFileError('Не удалось прочитать файл и вычислить SHA-256.'); }
    finally { setDemoFileBusy(false); }
  };
  const budgetLines = content ? (budgetMode === 'membership' ? content.budget : content.targetBudget) : [];
  const budgetTotal = content ? (budgetMode === 'membership' ? content.budgetTotals.membershipPlanYearRub : content.budgetTotals.targetPlanYearRub) : 0;
  const visibleMeetings = meetings;
  const upcomingMeetings = useMemo(() => meetings
    .filter(item => item.startsAt && Date.parse(item.startsAt) >= Date.now())
    .sort((a, b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!)), [meetings]);

  if (!content) {
    return <main className="public-landing public-loading-page" id="main-content" aria-busy={loading}>
      <div className="public-loading-shell">
        <div className="public-loading-brand"><span className="public-live-dot" /> СПК «ХОРОШОВО-1»</div>
        {loading ? <>
          <Skeleton active title={{ width: '58%' }} paragraph={{ rows: 2 }} />
          <div className="public-loading-grid">
            <Card><Skeleton active paragraph={{ rows: 5 }} /></Card>
            <Card><Skeleton active paragraph={{ rows: 4 }} /></Card>
          </div>
          <Card><Skeleton active paragraph={{ rows: 7 }} /></Card>
        </> : <Alert type="error" showIcon message="Не удалось загрузить информацию" description={loadError ?? 'Проверьте подключение и попробуйте ещё раз.'} action={<Button type="primary" onClick={() => void refreshData(true)}>Повторить</Button>} />}
      </div>
    </main>;
  }

  return <><a className="public-skip-link" href="#main-content">Перейти к основному содержимому</a><main className="public-landing" id="main-content" tabIndex={-1}>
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
        <Button onClick={() => void refreshData(true)} loading={loading}>Обновить данные</Button>
        {apiEnabled && <Button type="primary" onClick={onLogin}>Личный кабинет <ArrowRightOutlined /></Button>}
      </Space>
    </header>
    {loadError && <div className="public-refresh-error" role="status"><Alert type="warning" showIcon message="Не удалось обновить данные. Показана последняя загруженная версия." description={loadError} /></div>}

    <section className="public-hero" id="top">
      <div className="public-hero-copy">
        <Tag className="public-kicker"><span className="public-live-dot" /> МОСКОВСКАЯ ОБЛАСТЬ · КОЛОМЕНСКИЙ ОКРУГ</Tag>
        <Title level={1} className="public-hero-title">СПК «ХОРОШОВО-1»</Title>
        <Paragraph>Место, где важны земля, природа и люди рядом. Открытая информация о жизни СПК «Хорошово-1» — для каждого садовода.</Paragraph>
        <Space wrap className="public-hero-actions">
          {apiEnabled ? <Button className="public-cta-primary" type="primary" size="large" onClick={onLogin}>Войти в кабинет <ArrowRightOutlined /></Button> : <Button className="public-cta-primary" type="primary" size="large" href="#demo-cabinets">Демо-кабинеты <ArrowRightOutlined /></Button>}
          <Button size="large" href="#open-info">Узнать о кооперативе</Button>
        </Space>
        <div className="public-location"><EnvironmentOutlined /> {content.location} <a href={`https://yandex.ru/maps/?text=${encodeURIComponent(content.location)}`} target="_blank" rel="noopener noreferrer">Открыть поиск на карте</a></div>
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

    <section className="public-section public-reveal public-demo-section" id="demo-cabinets">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОЗНАКОМЛЕНИЕ С ПОРТАЛОМ</Text><Title level={2}>Демо-кабинеты</Title></div><Text type="secondary">Обезличенные примеры интерфейса и полномочий</Text></div>
      <Card className="public-demo-card">
        <p className="public-demo-intro">Выбери роль, чтобы посмотреть её рабочую панель. Данные демонстрационные, без персональных сведений.</p>
        <div className="demo-preview-tabs" role="group" aria-label="Выбор демо-кабинета">
          {demoRoles.map(item => <Button key={item.role} type={selectedDemoRole === item.role ? 'primary' : 'default'} aria-pressed={selectedDemoRole === item.role} onClick={() => { setSelectedDemoRole(item.role); setDemoSpentRub(''); }}>{item.label}</Button>)}
        </div>
        {selectedDemo ? <div className="demo-preview-panel">
          <div className="public-demo-title-row"><div><Text className="public-eyebrow">{selectedDemo.role}</Text><Title level={3}>{selectedDemo.title}</Title><p>{selectedDemo.description}</p></div><Tag color="processing">ДЕМО</Tag></div>
          <div className="demo-preview-grid">{selectedDemo.panels.map(panel => <div key={panel.label}><small>{panel.label}</small><strong>{panel.value}</strong><span>{panel.detail}</span></div>)}</div>
          <div className="public-demo-permissions"><strong>Полномочия роли</strong><ul>{selectedDemo.permissions.map(permission => <li key={permission}>{permission}</li>)}</ul></div>
          {demoBudgetLine && <div className="public-demo-spent">
            <div><strong>Фактические расходы · spentRub</strong><p>Статья: {demoBudgetLine.label}. План: {demoBudgetLine.planRub === null ? '—' : formatRub(demoBudgetLine.planRub)}.</p></div>
            {selectedDemo.role === 'ACCOUNTANT' ? <label>Демо-значение (₽)<Input type="number" min="0" value={demoSpentRub} onChange={event => setDemoSpentRub(event.target.value)} placeholder="Введите сумму для просмотра" /></label> : <div className="public-demo-locked"><strong>Изменение заблокировано</strong><span>{selectedDemo.role === 'CHAIRMAN' || selectedDemo.role === 'BOARD' ? 'Председатель и правление могут работать с плановыми разделами, но фактическое исполнение spentRub в этой демо-модели изменяет только бухгалтер.' : 'Для этой роли доступен просмотр, но не изменение фактических расходов.'}</span></div>}
          </div>}
          <div className="public-demo-upload"><strong>Прикрепить документ для проверки</strong><p>PDF, XLSX, DOCX, PNG или JPG · не более 15 МБ.</p><input type="file" accept=".pdf,.xlsx,.docx,.png,.jpg,.jpeg,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg" disabled={demoFileBusy} onChange={event => { void addDemoDocument(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />{demoFileError && <Alert type="error" showIcon message={demoFileError} />}{demoDocuments.filter(doc => doc.role === selectedDemoRole).map(doc => <div className="public-demo-file" key={doc.id}><strong>{doc.fileName}</strong><span>{doc.sizeLabel} · SHA-256: {doc.sha256}</span><small>Проверен в браузере · не загружен на сервер</small></div>)}</div>\n          <div className="public-demo-notice"><strong>Демо-режим: файл проверен в браузере и не загружен на сервер</strong><span>SHA-256 рассчитан локально. После закрытия или перезагрузки вкладки файл и карточка исчезнут.</span></div>
        </div> : <p className="public-empty-state">Не удалось загрузить данные демо-кабинетов. Проверь файл public/data/role-demos.json.</p>}
      </Card>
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
            </> : <div className="public-weather-fallback"><span className="weather-sun">☀</span><strong>Погода меняется — планы остаются</strong><p>{weatherFallbackText}</p></div>}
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
        <div className="public-upcoming-meetings">
          <strong>Ближайшие собрания</strong>
          {upcomingMeetings.length ? upcomingMeetings.map(item => <article className="public-meeting" key={item.id}>
            <CalendarOutlined /><div><strong>{item.title}</strong><span>{item.date}</span></div>
          </article>) : <p className="public-empty-state">Ближайшие даты собраний пока не опубликованы.</p>}
        </div>
        <div className="public-meetings">{visibleMeetings.map(item => <article className="public-meeting" key={item.id}>
          <CalendarOutlined /><div><strong>{item.title}</strong><span>{item.date}{item.detail ? ` · ${item.detail}` : ''}</span></div>
        </article>)}</div>
        <p className="public-source-note">В списке могут отображаться как опубликованные сведения, так и действующие регламентные положения. Проект протокола не означает, что документ подписан.</p>
        {apiEnabled && <Button type="link" onClick={onLogin}>Документы и решения в кабинете <ArrowRightOutlined /></Button>}
      </Card>
    </section>

    <section className="public-section public-reveal public-documents-section" id="public-documents">\n      <div className="public-section-heading"><div><Text className="public-eyebrow">ОТКРЫТЫЕ МАТЕРИАЛЫ</Text><Title level={2}>Публичные документы</Title></div></div>\n      <Card className="public-info-card">{publicDocuments.length ? publicDocuments.map(doc => <div className="public-document-row" key={doc.id}><div><strong>{doc.title}</strong><small>{doc.fileName}{doc.sizeLabel ? ` · ${doc.sizeLabel}` : ''}</small></div><a href={`${import.meta.env.BASE_URL}${doc.path}`} target="_blank" rel="noopener noreferrer">Открыть / скачать <ArrowRightOutlined /></a></div>) : <p className="public-empty-state">Публичные документы пока не опубликованы.</p>}</Card>\n    </section>\n\n    <section className="public-section public-reveal" id="territory">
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
        {isSafeExternalUrl(selectedMessenger?.url) && <a className="public-external-link" href={selectedMessenger.url} target="_blank" rel="noopener noreferrer">Открыть {selectedMessenger.label} <ArrowRightOutlined /></a>}
        {apiEnabled && <Button type="primary" size="large" onClick={onLogin}>Обратиться в правление <ArrowRightOutlined /></Button>}
      </div>
    </section>

    <nav className="public-mobile-nav" aria-label="Быстрая навигация">
      <a href="#top"><span>⌂</span>Главная</a><a href="#open-info"><span>◈</span>Новости</a><a href="#budget"><span>₽</span>Сметы</a>
      <a href="#meetings"><span>▦</span>Собрания</a><a href="#territory"><span>⌖</span>План</a>
    </nav>
    <footer className="public-footer"><div><strong>{content.organization}</strong><span>{content.legal.fullName}</span></div>
      <span>Открытость · Ответственность · Соседство</span>
      <span className="public-updated-at" aria-live="polite">Данные обновлены: {lastUpdated ? formatUpdatedTime(lastUpdated) : '—'}</span>
      {apiEnabled && <Button type="link" onClick={onLogin}>Войти в кабинет <ArrowRightOutlined /></Button>}
    </footer>
  </main></>;
}
