import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Drawer, Input, message, Modal, Progress, Segmented, Skeleton, Slider, Space, Tag, Typography } from 'antd';
import { BUDGET_PERIODS, calculateBudgetPeriod, isValidAccessPointCoordinates, type AccessPoint, type BudgetPeriod, type BudgetPeriodId } from '../lib/dataAdapter';
import { buildPublicCalendarItems } from '../lib/publicCalendarEvents';
import { mapWeatherPayload, type WeatherData } from '../utils/publicWeather';
import PublicCalendarRadio from './PublicCalendarRadio';
import SiteContacts from './SiteContacts';
import MoscowClock from './MoscowClock';
import PublicCommunity from './PublicCommunity';
import PublicAssistantWidget from './PublicAssistantWidget';
import {
  ArrowRightOutlined, CalendarOutlined, CopyOutlined, EnvironmentOutlined, MenuOutlined,
  EyeOutlined, SafetyCertificateOutlined, ThunderboltOutlined, WifiOutlined,
} from '@ant-design/icons';

const { Title, Text, Paragraph } = Typography;
type NetworkStatus = 'ok' | 'seasonal' | 'warning' | 'pending';
type Announcement = { id?: string; title: string; body: string; publishedAt?: string; pinned?: boolean; kind?: 'payment-details'; intro?: string; paymentDetails?: Array<{label:string;value:string}>; paymentNote?: string; paymentPurposes?: string[]; paymentFooter?: string };
const withPaymentAnnouncement = (items: Announcement[] | null | undefined): Announcement[] => items ?? [];
type PublicMeeting = { id: string; title: string; date: string; detail?: string; startsAt?: string };
type MeetingData = { id: string; title: string; date?: string; quorum?: string; points?: string[]; startsAt?: string; form?: string; documents?: PublicDocument[] };
type BudgetLine = { id: string; label: string; planRub: number | null; spentRub: number | null; note?: string; documents?: PublicDocument[] };
type InfrastructureItem = { id: string; title: string; status: NetworkStatus; stateLabel: string; detail: string };

type MessengerLink = { id: string; label: string; url: string | null; note: string };
type LocalHelper = { id: string; role: string; contact: string; note: string };
type AccountingYear = { year: number; receivedRub: number; spentRub: number; cashEndRub: number };
type PublicDocument = { id: string; title: string; fileName: string; path: string; sizeLabel?: string; sha256?: string; category?: string; isPublic?: boolean; showTextPreview?: boolean; extractedText?: string; uploadedAt?: string };
type CharterSummary = { title: string; subtitle?: string; pdfPath: string; sections: Array<{ id: string; title: string; reference: string; items: string[] }>; notice: string };
type PublicContent = {
  organization: string;
  legal: { fullName: string; [key: string]: string };
  location: string;
  territoryStats: {
    arrayAreaHa: number; siteAreaHa: number; commonLandSqm: number; individualLandSqm: number;
    plotAreaSqm: string; plannedPlots: number; ownedPlots: number; unownedPlots: number;
  };
  accountingSummaryGirBo: AccountingYear[];
  accountingNote: string;
  localHelpers: LocalHelper[];
  infrastructure: InfrastructureItem[];
  budget: BudgetLine[];
  targetBudget: BudgetLine[];
  budgetPeriods?: Partial<Record<BudgetPeriodId, { membership: BudgetPeriod; target: BudgetPeriod }>>;
  accessPoints: AccessPoint[];
  messengerLinks: MessengerLink[];
  documents?: PublicDocument[];
  contributionsPolicy?: Record<string, unknown> | null;
  charterSummary?: CharterSummary;
};
type LoadedPublicData = {
  content: PublicContent;
  plotStats?: { total: number; withRights: number; withoutRights: number } | null;
  announcements: Announcement[];
  meetings: PublicMeeting[];
  weather: WeatherData | null;
  weatherFallback: string;
  updatedAt: string;
  loadError?: string | null;
};
const API_BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
const formatRub = (value: number | null) => value===null?'—':value.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });

const publicAssetUrl = (path: string) => /^https?:\/\//i.test(path) ? path : `${import.meta.env.BASE_URL}${path.startsWith('/') ? path.slice(1) : path}`;
const handlePictureImageError = (event: { currentTarget: HTMLImageElement }) => {
  const image = event.currentTarget;
  const fallback = image.dataset.fallbackSrc ?? image.getAttribute('src');
  const picture = image.parentElement?.tagName === 'PICTURE' ? image.parentElement : null;
  picture?.querySelectorAll('source').forEach(source => source.remove());
  if (fallback) {
    const fallbackUrl = new URL(fallback, document.baseURI).href;
    if (image.currentSrc !== fallbackUrl) {
      image.src = fallback;
      return;
    }
  }
  image.dataset.loadError = 'true';
};
const formatUpdatedTime = (value: string) => new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }).format(new Date(value));

type PublicServiceCheck = 'checking' | 'available' | 'unavailable' | 'degraded' | 'unknown' | 'static';
function PublicServiceStatus({ apiEnabled }: { apiEnabled: boolean }) {
  const [status, setStatus] = useState<{ api: PublicServiceCheck; database: PublicServiceCheck; realtime: PublicServiceCheck }>({ api: 'checking', database: 'checking', realtime: 'checking' });
  useEffect(() => {
    if (!apiEnabled) {
      setStatus({ api: 'static', database: 'static', realtime: 'static' });
      return;
    }
    let active = true;
    const refresh = async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 4_000);
      try {
        const [healthResponse, readyResponse] = await Promise.all([
          fetch(`${API_BASE_URL}/health`, { cache: 'no-store', credentials: 'omit', signal: controller.signal }),
          fetch(`${API_BASE_URL}/ready`, { cache: 'no-store', credentials: 'omit', signal: controller.signal }),
        ]);
        const [health, ready] = await Promise.all([
          healthResponse.json().catch(() => null) as Promise<{ status?: string } | null>,
          readyResponse.json().catch(() => null) as Promise<{ database?: string; realtime?: string } | null>,
        ]);
        if (!active) return;
        setStatus({
          api: healthResponse.ok && health?.status === 'ok' ? 'available' : 'unavailable',
          database: readyResponse.ok && ready?.database === 'connected' ? 'available' : ready?.database === 'unavailable' ? 'unavailable' : 'unknown',
          realtime: ready?.realtime === 'connected' ? 'available' : ready?.realtime === 'disconnected' ? 'degraded' : 'unknown',
        });
      } catch {
        if (active) setStatus({ api: 'unavailable', database: 'unknown', realtime: 'unknown' });
      } finally {
        window.clearTimeout(timeout);
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 60_000);
    return () => { active = false; window.clearInterval(interval); };
  }, [apiEnabled]);
  const label = (value: PublicServiceCheck) => value === 'available' ? 'работает' : value === 'unavailable' ? 'недоступен' : value === 'degraded' ? 'есть сбой' : value === 'static' ? 'статическая версия' : value === 'unknown' ? 'нет данных' : 'проверка…';
  const color = (value: PublicServiceCheck) => value === 'available' ? 'success' : value === 'unavailable' ? 'error' : value === 'degraded' ? 'warning' : 'default';
  return <div className="public-service-status" role="status" aria-live="polite" aria-label="Состояние сервисов портала">
    <span>Состояние сервисов:</span>
    <span>Публичный сайт <Tag color={apiEnabled ? color(status.api) : 'default'}>{apiEnabled ? 'API ' + label(status.api) : 'статический режим'}</Tag></span>
    {apiEnabled && <><span>База данных <Tag color={color(status.database)}>{label(status.database)}</Tag></span><span>Обновления в реальном времени <Tag color={color(status.realtime)}>{label(status.realtime)}</Tag></span></>}
  </div>;
}

const navItems = [
  ['#open-info', 'Новости'], ['#weather', 'Погода'], ['#budget', 'Сметы'], ['#meetings', 'Собрания'], ['#charter', 'Устав'],
  ['#territory', 'Территория'], ['#community', 'Чат и форум'], ['#help', 'Помощь'], ['#calls', 'Звонки'], ['#contacts', 'Контакты'],
] as const;


async function fetchJson<T>(path: string, force: boolean, timeoutMs = 25_000, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(path, {
        headers: { Accept: 'application/json' }, credentials: 'include',
        cache: force ? 'no-store' : 'no-cache', signal: controller.signal,
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string; message?: string } | null;
        throw new Error(payload?.message ?? payload?.error ?? `HTTP ${response.status}: ${path}`);
      }
      return await response.json() as T;
    } catch (error) {
      lastError = error instanceof Error && error.name === 'AbortError'
        ? new Error('Превышено время ожидания ответа сервера.')
        : error;
      if (attempt + 1 < maxAttempts) await new Promise(resolve => window.setTimeout(resolve, 350 * (attempt + 1)));
    } finally {
      window.clearTimeout(timeout);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Не удалось получить данные сервера.');
}

async function fetchStaticJson<T>(file: string): Promise<T | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(publicAssetUrl(`data/${file}`), { cache: 'no-cache', credentials: 'omit', signal: controller.signal });
    if (!response.ok) return null;
    return await response.json() as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function fetchStaticLandingFallback(): Promise<LoadedPublicData> {
  const [base, infrastructure, accessPoints, announcements, messengers, weatherFallback, charterSummary] = await Promise.all([
    fetchStaticJson<Record<string, any>>('landing.json'),
    fetchStaticJson<InfrastructureItem[]>('infrastructure.json'),
    fetchStaticJson<AccessPoint[]>('access-points.json'),
    fetchStaticJson<Announcement[]>('announcements.json'),
    fetchStaticJson<MessengerLink[]>('messengers.json'),
    fetchStaticJson<{ message?: string }>('weather-fallback.json'),
    fetchStaticJson<CharterSummary>('charter-summary.json'),
  ]);
  const fallback = base ?? {};
  const documents = (Array.isArray(fallback.documents) ? fallback.documents : []).filter((document: PublicDocument) => document.isPublic !== false).map((document: PublicDocument) => ({
    ...document,
    ...(document.id === 'ustav-current' || /ustav/i.test(document.fileName) ? { path: 'docs/ustav-spk-khoroshovo-1.pdf', category: 'charter' } : {}),
  }));
  const content: PublicContent = {
    organization: typeof fallback.organization === 'string' ? fallback.organization : 'СПК «ХОРОШОВО-1»',
    legal: fallback.legal && typeof fallback.legal === 'object' ? fallback.legal : { fullName: 'Садоводческий потребительский кооператив «ХОРОШОВО-1»' },
    location: typeof fallback.location === 'string' ? fallback.location : 'Московская область, Коломенский округ, вблизи с. Чанки и с. Нижнее Хорошово',
    territoryStats: fallback.territoryStats ?? { arrayAreaHa: 94.5, siteAreaHa: 47.96, commonLandSqm: 140022, individualLandSqm: 339600, plotAreaSqm: '1 200 ± 24 м²', plannedPlots: 283, ownedPlots: 267, unownedPlots: 16 },
    accountingSummaryGirBo: Array.isArray(fallback.accountingSummaryGirBo) ? fallback.accountingSummaryGirBo : [],
    accountingNote: typeof fallback.accountingNote === 'string' ? fallback.accountingNote : '',
    localHelpers: Array.isArray(fallback.localHelpers) ? fallback.localHelpers : [],
    infrastructure: Array.isArray(infrastructure) ? infrastructure : [],
    budget: [], targetBudget: [],
    accessPoints: Array.isArray(accessPoints) ? accessPoints : [],
    messengerLinks: Array.isArray(messengers) ? messengers : [],
    documents,
    contributionsPolicy: fallback.contributionsPolicy ?? null,
    charterSummary: charterSummary ?? { title: 'Ключевые положения зарегистрированного Устава', pdfPath: 'docs/ustav-spk-khoroshovo-1.pdf', sections: [], notice: 'Полный текст Устава доступен в официальном PDF.' },
  };
  return {
    content,
    announcements: Array.isArray(announcements) ? announcements : [],
    meetings: [],
    weather: null,
    weatherFallback: typeof weatherFallback?.message === 'string' ? weatherFallback.message : 'Онлайн-прогноз временно недоступен. Проверьте местный прогноз перед поездкой.',
    updatedAt: new Date().toISOString(),
    plotStats: { total: 283, withRights: 267, withoutRights: 16 },
  };
}

function normaliseMeetings(items: MeetingData[]): PublicMeeting[] {
  return items.filter(item => Boolean(item && typeof item.title === 'string' && item.title.trim()))
    .map((item, index) => {
      const id = typeof item.id === 'string' && item.id.trim() ? item.id : `meeting-${index + 1}`;
      if (item.startsAt) {
        const timestamp = Date.parse(item.startsAt);
        return {
          id, title: item.title.trim(),
          date: Number.isFinite(timestamp) ? new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' }).format(new Date(timestamp)) : item.startsAt,
          startsAt: item.startsAt, detail: item.form,
        };
      }
      return { id, title: item.title.trim(), date: item.date?.trim() || 'Дата не указана', detail: item.quorum };
    });
}

type LandingApiPayload = {
  landing: Omit<PublicContent, 'infrastructure' | 'budget' | 'targetBudget' | 'accessPoints' | 'messengerLinks'>;
  content?: Record<string, any>;
  infrastructure?: InfrastructureItem[];
  documents?: PublicDocument[];
  localHelpers?: LocalHelper[];
  budgetMembership?: BudgetLine[];
  budgetTarget?: BudgetLine[];
  announcements?: Announcement[];
  meetings?: MeetingData[];
  messengers?: MessengerLink[];
  accessPoints?: AccessPoint[];
  weather?: WeatherData | null;
  weatherFallback?: string;
  data?: LandingApiPayload;
  plotStats?: { total: number; withRights: number; withoutRights: number } | null;
};

async function fetchApiData(force: boolean): Promise<LoadedPublicData> {
 const response = await fetchJson<LandingApiPayload>(`${API_BASE_URL}/public/landing`, force, 7_000, 1);
 const responseEnvelope = response && typeof response === 'object' ? response : {};
 const envelopeData = (responseEnvelope as any).data && typeof (responseEnvelope as any).data === 'object' ? (responseEnvelope as any).data : responseEnvelope;
 const landing = envelopeData.landing && typeof envelopeData.landing === 'object' ? envelopeData.landing : envelopeData;
 const rawCandidate = landing.content && typeof landing.content === 'object' ? landing.content : landing.landing && typeof landing.landing === 'object' ? landing.landing : landing;
 const raw = rawCandidate as Record<string, any>;
 if (!raw || typeof raw !== 'object') throw new Error('Сервер вернул некорректный ответ публичного портала.');
 const dataSource = { ...envelopeData, ...landing, ...raw } as Record<string, any>;

 const getItems = (key: string, topLevelKey = key): any[] => {
  const candidates = [dataSource[topLevelKey], dataSource[key]];
  for (const candidate of candidates) {
   if (Array.isArray(candidate)) return candidate;
   if (candidate && typeof candidate === 'object') {
    if (Array.isArray(candidate.items)) return candidate.items;
    if (Array.isArray(candidate.lines)) return candidate.lines;
   }
  }
  return [];
 };
 const budgetPeriodsRaw = {
  membership: dataSource.membershipBudget?.periods ?? dataSource.budget?.periods ?? dataSource.budgetMembership?.periods ?? {},
  target: dataSource.targetBudget?.periods ?? dataSource.budgetTarget?.periods ?? {},
 };
 const budgetPeriods = Object.fromEntries((Object.keys(BUDGET_PERIODS) as BudgetPeriodId[]).map(periodId => {
  const membership = budgetPeriodsRaw.membership[periodId], target = budgetPeriodsRaw.target[periodId];
  return [periodId, {
   membership: calculateBudgetPeriod(periodId, Array.isArray(membership?.lines) ? membership.lines : [], 0, 0, BUDGET_PERIODS[periodId].ownerPlots, membership?.published === true),
   target: calculateBudgetPeriod(periodId, Array.isArray(target?.lines) ? target.lines : [], 0, 0, BUDGET_PERIODS[periodId].ownerPlots, target?.published === true),
  }];
 })) as PublicContent['budgetPeriods'];

 const territorySource = dataSource.territoryStats && typeof dataSource.territoryStats === 'object' ? dataSource.territoryStats : {};
 const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
 const territoryStats = {
  arrayAreaHa: finite(territorySource.arrayAreaHa) ? territorySource.arrayAreaHa : 94.5,
  siteAreaHa: finite(territorySource.siteAreaHa) ? territorySource.siteAreaHa : 47.96,
  commonLandSqm: finite(territorySource.commonLandSqm) ? territorySource.commonLandSqm : 140022,
  individualLandSqm: finite(territorySource.individualLandSqm) ? territorySource.individualLandSqm : 339600,
  plotAreaSqm: typeof territorySource.plotAreaSqm === 'string' ? territorySource.plotAreaSqm : '1 200 ± 24 м²',
  plannedPlots: finite(territorySource.plannedPlots) ? territorySource.plannedPlots : 283,
  ownedPlots: finite(territorySource.ownedPlots) ? territorySource.ownedPlots : 267,
  unownedPlots: finite(territorySource.unownedPlots) ? territorySource.unownedPlots : 16,
 };
 const content: PublicContent = {
  organization: typeof dataSource.organization === 'string' && dataSource.organization.trim() ? dataSource.organization : 'СПК «ХОРОШОВО-1»',
  legal: dataSource.legal && typeof dataSource.legal === 'object' ? { fullName: 'СПК «ХОРОШОВО-1»', ...dataSource.legal } : { fullName: 'СПК «ХОРОШОВО-1»' },
  location: typeof dataSource.location === 'string' && dataSource.location.trim() ? dataSource.location : 'Нижнее Хорошово, Коломенский округ, Московская область',
  territoryStats,
  accountingSummaryGirBo: Array.isArray(dataSource.accountingSummaryGirBo) ? dataSource.accountingSummaryGirBo : [],
  accountingNote: typeof dataSource.accountingNote === 'string' ? dataSource.accountingNote : '',
  localHelpers: getItems('localHelpers').filter(item => Boolean(item && typeof item.role === 'string' && item.role.trim())),
  infrastructure: getItems('infrastructure').filter(item => Boolean(item && typeof item.title === 'string' && item.title.trim())),
  budget: getItems('budget', 'budgetMembership').filter(item => Boolean(item && typeof item.label === 'string' && item.label.trim())),
  targetBudget: getItems('targetBudget', 'budgetTarget').filter(item => Boolean(item && typeof item.label === 'string' && item.label.trim())),
  budgetPeriods,
  accessPoints: getItems('accessPoints').filter(item => Boolean(item && typeof item.id === 'string' && item.id.trim() && typeof item.name === 'string' && item.name.trim())) as AccessPoint[],
  messengerLinks: getItems('messengerLinks', 'messengers').filter(item => Boolean(item && typeof item.label === 'string' && item.label.trim())) as MessengerLink[],
  documents: getItems('documents').filter(item => Boolean(item && item.isPublic !== false && typeof item.title === 'string' && item.title.trim() && typeof item.path === 'string' && item.path.trim())) as PublicDocument[],
  contributionsPolicy: dataSource.contributionsPolicy ?? null,
  charterSummary: (() => {
   const source = dataSource.charterSummary && typeof dataSource.charterSummary === 'object' ? dataSource.charterSummary : {};
   return {
    title: typeof source.title === 'string' && source.title.trim() ? source.title : 'Устав СПК «ХОРОШОВО-1»',
    subtitle: typeof source.subtitle === 'string' ? source.subtitle : undefined,
    pdfPath: typeof source.pdfPath === 'string' && source.pdfPath.trim() ? source.pdfPath : 'docs/ustav-spk-khoroshovo-1.pdf',
    sections: Array.isArray(source.sections) ? source.sections.filter((section: any) => Boolean(section && typeof section.title === 'string' && section.title.trim())).map((section: any) => ({ ...section, items: Array.isArray(section.items) ? section.items.filter((item: unknown) => typeof item === 'string' && item.trim()) : [] })) : [],
    notice: typeof source.notice === 'string' && source.notice.trim() ? source.notice : 'Полный текст зарегистрированного Устава доступен в официальном PDF.',
   };
  })() as CharterSummary,
 };
 const apiAnnouncements = getItems('announcements').filter(item => Boolean(item && typeof item.title === 'string' && item.title.trim()));
 const apiMeetings = getItems('meetings');
 const plotStatsSource = dataSource.plotStats && typeof dataSource.plotStats === 'object' ? dataSource.plotStats : {};
 const plotStats = {
  total: finite(plotStatsSource.total) ? plotStatsSource.total : 283,
  withRights: finite(plotStatsSource.withRights) ? plotStatsSource.withRights : 267,
  withoutRights: finite(plotStatsSource.withoutRights) ? plotStatsSource.withoutRights : 16,
 };
 const weather = mapWeatherPayload(dataSource.weather);
 return {
  content,
  announcements: apiAnnouncements,
  meetings: normaliseMeetings(apiMeetings),
  weather,
  weatherFallback: typeof dataSource.weatherFallback === 'string' ? dataSource.weatherFallback : 'Текущие данные погоды временно недоступны.',
  updatedAt: typeof dataSource.updatedAt === 'string' && dataSource.updatedAt.trim() ? dataSource.updatedAt : new Date().toISOString(),
  plotStats,
 };
}
async function loadPublicData(force = true, apiEnabled = true): Promise<LoadedPublicData> { return apiEnabled ? fetchApiData(force) : fetchStaticLandingFallback(); }

export default function PublicLanding({ onLogin, apiEnabled = true }: { onLogin: (target?: 'chat'|'forum'|'calls'|'calendar'|'meetings'|'billing'|'contacts') => void; apiEnabled?: boolean; initialData?: LoadedPublicData }) {
  const [contrast, setContrast] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [largeText, setLargeText] = useState(false);
  const [content, setContent] = useState<PublicContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [weatherFallbackText, setWeatherFallbackText] = useState('');
  const [meetings, setMeetings] = useState<PublicMeeting[]>([]);
  const [plotStats, setPlotStats] = useState<LoadedPublicData['plotStats']>(null);
  const [budgetMode, setBudgetMode] = useState<'membership' | 'target'>('membership');
  const [budgetPeriodId, setBudgetPeriodId] = useState<BudgetPeriodId>('2026-2027');
  const [budgetQuery, setBudgetQuery] = useState('');
  const [budgetSort, setBudgetSort] = useState<'label' | 'plan'>('label');
  const [selectedPoint, setSelectedPoint] = useState(-1);
  const copyPaymentDetails = async () => {
    const notice = announcements.find(item => item.kind === 'payment-details');
    if (!notice?.paymentDetails?.length) { message.info('Платёжные реквизиты пока не опубликованы правлением.'); return; }
    const lines = [notice.title, ...notice.paymentDetails.map(row => `${row.label}: ${row.value}`), notice.paymentNote ?? '', ...(notice.paymentPurposes ?? []).map((purpose,index) => `${index+1}. ${purpose}`), notice.paymentFooter ?? ''];
    const value = lines.join('\n');
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else {
        const field = document.createElement('textarea'); field.value = value;
        field.setAttribute('readonly',''); field.style.position = 'fixed'; field.style.opacity = '0';
        document.body.appendChild(field); field.select();
        const copied = document.execCommand('copy'); field.remove();
        if (!copied) throw new Error('Clipboard copy failed');
      }
      message.success('Реквизиты скопированы');
    } catch { message.error('Не удалось скопировать реквизиты. Выделите и скопируйте их вручную.'); }
  };
  const [territoryPlanOpen, setTerritoryPlanOpen] = useState(false);
  const [charterOpen, setCharterOpen] = useState(false);
  const [planZoom, setPlanZoom] = useState(1);
  const copySha256 = async (value: string) => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else {
        const field = document.createElement('textarea'); field.value = value;
        field.setAttribute('readonly', ''); field.style.position = 'fixed'; field.style.opacity = '0';
        document.body.appendChild(field); field.select();
        const copied = document.execCommand('copy'); field.remove();
        if (!copied) throw new Error('Clipboard copy failed');
      }
      message.success('SHA-256 скопирован');
    } catch { message.error('Не удалось скопировать SHA-256.'); }
  };

  const [selectedPlan, setSelectedPlan] = useState<'territory'|'topo'>('territory');
  const [documentCategory, setDocumentCategory] = useState('all');
  const [publicSearch, setPublicSearch] = useState('');
  const [selectedPublicEvent, setSelectedPublicEvent] = useState<{id:string;title:string;date:string;category:string;description:string;target:'calendar'|'meetings'|'billing'|'contacts'}|null>(null);
  
  const imageBase = `${import.meta.env.BASE_URL}images/`;
  const activeAccessPoint = content?.accessPoints?.[selectedPoint] ?? null;
  const hasAccessPointCoordinates = !!activeAccessPoint && isValidAccessPointCoordinates(activeAccessPoint.lat, activeAccessPoint.lon);
  // Nominatim did not provide a verifiable exact СПК «ХОРОШОВО-1» feature for the requested queries.
  // Keep the supplied array-centre fallback; it is an approximate reference, not a surveyed boundary.
  const mapLat = hasAccessPointCoordinates ? activeAccessPoint!.lat! : 55.1417;
  const mapLon = hasAccessPointCoordinates ? activeAccessPoint!.lon! : 38.8144;
  const mapLabel = activeAccessPoint?.name ?? 'СПК «ХОРОШОВО-1» — центр массива (ориентировочно)';
  const mapBbox = `${mapLon-0.0045}%2C${mapLat-0.0028}%2C${mapLon+0.0045}%2C${mapLat+0.0028}`;
  const osmEmbed = `https://www.openstreetmap.org/export/embed.html?bbox=${mapBbox}&layer=mapnik&marker=${mapLat}%2C${mapLon}`;
  const osmPointUrl = `https://www.openstreetmap.org/?mlat=${mapLat}&mlon=${mapLon}#map=16/${mapLat}/${mapLon}`;
  const yandexPointUrl = `https://yandex.ru/maps/?pt=${mapLon},${mapLat}&z=16&l=map`;

  useEffect(() => {
    const updateScrollState = () => setIsScrolled(window.scrollY > 18);
    updateScrollState();
    window.addEventListener('scroll', updateScrollState, { passive: true });
    return () => window.removeEventListener('scroll', updateScrollState);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.revealReady = 'true';
    return () => { delete document.documentElement.dataset.revealReady; };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.contrast = contrast ? 'high' : 'normal';
    return () => { document.documentElement.dataset.contrast = 'normal'; };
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
  }, [content]);

  const applyLoadedData = useCallback((data: LoadedPublicData) => {
    setContent(data.content);
    setLoadError(data.loadError ?? null);
    setAnnouncements(withPaymentAnnouncement(data.announcements));
    setMeetings(data.meetings);
    setPlotStats(data.plotStats ?? null);
    setWeather(data.weather);
    setWeatherFallbackText(data.weatherFallback);
    setLastUpdated(data.updatedAt);
  }, []);

  const refreshWeather = useCallback(async () => {
    if (!apiEnabled) return;
    try {
      const response = await fetchJson<WeatherData | { data?: WeatherData }>(`${API_BASE_URL}/weather`, true, 5_000, 1);
      const candidate = response && typeof response === 'object' && 'data' in response ? response.data : response;
      const mapped = mapWeatherPayload(candidate);
      if (mapped) setWeather(mapped);
    } catch {
      // Погода — второстепенный ресурс: её недоступность не блокирует главную страницу.
    }
  }, [apiEnabled]);

  const refreshData = useCallback(async (force = true) => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await loadPublicData(force, apiEnabled);
      applyLoadedData(data);
      void refreshWeather();
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Нет связи с сервером. Проверь подключение и попробуй ещё раз.';
      if (apiEnabled) {
        try {
          const fallback = await fetchStaticLandingFallback();
          applyLoadedData({ ...fallback, loadError: reason });
        } catch {
          setLoadError(reason);
        }
      } else {
        setLoadError(reason);
      }
    } finally {
      setLoading(false);
    }
  }, [applyLoadedData, apiEnabled, refreshWeather]);

  useEffect(() => {
    void refreshData(true);
  }, [refreshData]);

  useEffect(() => {
    const refreshBudget = () => { void refreshData(true); };
    window.addEventListener('spk-budget-period-changed', refreshBudget);
    return () => window.removeEventListener('spk-budget-period-changed', refreshBudget);
  }, [refreshData]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void refreshData(true); };
    // Only public landing/weather are refreshed on the public home page.
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refreshData]);



  const publicDocuments = (content?.documents ?? []).filter(doc => doc.isPublic !== false);
  const visibleDocuments = documentCategory === 'all' ? publicDocuments : publicDocuments.filter(doc => (doc.category ?? 'other') === documentCategory);
  const documentCategoryLabels: Record<string, string> = { charter: 'Устав и положения', meetings: 'Собрания и протоколы', finance: 'Сметы и финансы', revision: 'Ревизия', infrastructure: 'Инфраструктура', other: 'Прочее' };
  const publicSearchResults = useMemo(() => {
    const needle = publicSearch.trim().toLocaleLowerCase('ru-RU');
    if (needle.length < 2) return [];
    const entries = [
      ...publicDocuments.map(doc => ({ title: doc.title, detail: `${documentCategoryLabels[doc.category ?? 'other'] ?? 'Документ'} · ${doc.fileName}`, href: publicAssetUrl(doc.path) })),
      ...announcements.map(item => ({ title: item.title, detail: item.body, href: '#open-info' })),
      ...meetings.map(item => ({ title: item.title, detail: `${item.date} · ${item.detail ?? 'Сведения о собрании'}`, href: '#meetings' })),
      ...(content?.infrastructure ?? []).map(item => ({ title: item.title, detail: `${item.stateLabel} · ${item.detail}`, href: '#open-info' })),
      ...(content?.charterSummary?.sections ?? []).map(item => ({ title: item.title, detail: `${item.reference} · ${item.items.join(' ')}`, href: '#charter' })),
    ];
    return entries.filter(item => `${item.title} ${item.detail}`.toLocaleLowerCase('ru-RU').includes(needle)).slice(0, 12);
  }, [publicSearch, publicDocuments, announcements, meetings, content?.infrastructure, content?.charterSummary, documentCategoryLabels]);

  const allBudgetPeriods = [
    { id: '2025-2026' as const, label: '2025–2026 гг.' },
    { id: '2026-2027' as const, label: '2026–2027 гг.' },
  ];
  const publishedBudgetPeriods = allBudgetPeriods.filter(period=>content?.budgetPeriods?.[period.id]?.membership?.published===true||content?.budgetPeriods?.[period.id]?.target?.published===true);
  const activeBudgetPeriod = publishedBudgetPeriods.find(period=>period.id===budgetPeriodId)??publishedBudgetPeriods[0]??allBudgetPeriods[0]!;
  const activeBudgetPeriodId=activeBudgetPeriod.id;
  const savedBudgetPeriod = content?.budgetPeriods?.[activeBudgetPeriodId];
  const savedBudget = budgetMode === 'membership' ? savedBudgetPeriod?.membership : savedBudgetPeriod?.target;
  const rawBudgetLines = savedBudget?.lines ?? [];
  const budgetPublished = savedBudget?.published === true;
  const budgetLines = budgetPublished ? rawBudgetLines : [];
  const displayedBudgetLines = useMemo(() => budgetLines.filter(item => (item.label + ' ' + (item.note ?? '')).toLocaleLowerCase('ru-RU').includes(budgetQuery.trim().toLocaleLowerCase('ru-RU'))).sort((a,b) => budgetSort === 'label' ? a.label.localeCompare(b.label,'ru') : (b.planRub ?? -1) - (a.planRub ?? -1)), [budgetLines,budgetQuery,budgetSort]);
  const hasPublishedPlanAmounts = budgetLines.length>0&&budgetLines.every(line => typeof line.planRub === 'number' && Number.isFinite(line.planRub));
  const budgetPeriodTotal = hasPublishedPlanAmounts ? budgetLines.reduce((sum,line)=>sum+(typeof line.planRub === 'number' && Number.isFinite(line.planRub) ? line.planRub : 0),0) : null;
  const budgetYearTotal = budgetPeriodTotal === null ? null : activeBudgetPeriodId === '2026-2027' ? budgetPeriodTotal * 12 / 17 : budgetPeriodTotal;
  const exportBudget = (format: 'csv' | 'json') => {
    const title = budgetMode === 'membership' ? 'Смета по членским взносам' : 'Смета по целевым взносам';
    const payload = { title, periodId: activeBudgetPeriodId, period: activeBudgetPeriod.label, exportedAt: new Date().toISOString(), lines: displayedBudgetLines };
    const csvCell = (value: unknown) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
    const csv = ['ID;Статья;План, ₽;Факт, ₽;Примечание', ...displayedBudgetLines.map(item => [item.id,item.label,item.planRub,item.spentRub,item.note].map(csvCell).join(';'))].join('\r\n');
    const blob = new Blob([format === 'json' ? JSON.stringify(payload,null,2) : '\uFEFF' + csv], { type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob); const link = document.createElement('a');
    link.href = url; link.download = (budgetMode === 'membership' ? 'smeta-chlenskie-vznosy' : 'smeta-celevye-vznosy') + '.' + format;
    link.click(); URL.revokeObjectURL(url);
  };
  const upcomingMeetings = useMemo(() => meetings
    .filter(item => item.startsAt && Date.parse(item.startsAt) >= Date.now())
    .sort((a, b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!)), [meetings]);
  const publicCalendarItems = useMemo(() => buildPublicCalendarItems(upcomingMeetings), [upcomingMeetings]);

  if (!content && loading && !loadError) {
    return <main className="public-landing public-loading-page" id="main-content" aria-busy="true">
      <div className="public-loading-shell" aria-live="polite">
        <div className="public-loading-brand"><span className="public-live-dot" /> <span>СПК&nbsp;«ХОРОШОВО-1»</span></div>
        <>
          <div className="public-loading-intro">
            <span className="public-loading-kicker">ОФИЦИАЛЬНЫЙ ПОРТАЛ КООПЕРАТИВА</span>
            <h1>СПК «ХОРОШОВО-1»</h1>
            <p>Хорошово — наше общее пространство. Загружаем актуальные сведения, документы и сервисы кооператива.</p>
            <p>Загружаем актуальные сведения, документы и сервисы кооператива.</p>
          </div>
          <Skeleton active title={{ width: '42%' }} paragraph={{ rows: 2, width: ['92%', '68%'] }} />
          <div className="public-loading-grid">
            <Card><Skeleton active paragraph={{ rows: 4 }} /></Card>
            <Card><Skeleton active paragraph={{ rows: 4 }} /></Card>
          </div>
          <Card><Skeleton active paragraph={{ rows: 5 }} /></Card>
        </>
      </div>
    </main>;
  }
  if (!content) {
    return <main className="public-landing public-loading-page" id="main-content" aria-busy="false"><div className="public-loading-shell">
      <div className="public-loading-brand">СПК «ХОРОШОВО-1»</div><Card className="public-loading-error" bordered>
        <Alert type="error" showIcon message="Не удалось загрузить информацию" description={loadError ?? 'Сервер временно недоступен. Проверьте подключение и повторите попытку.'} action={<Button type="primary" onClick={() => void refreshData(true)}>Обновить</Button>} />
      </Card></div></main>;
  }

  return <><a className="public-skip-link" href="#main-content">Перейти к основному содержимому</a><main className="public-landing" id="main-content" tabIndex={-1}>
    {loadError && <Alert className="public-offline-copy" type="warning" showIcon message="Офлайн-копия" description="Сервер временно недоступен. Показываем статическую публичную версию сайта." action={<Button onClick={() => void refreshData(true)}>Повторить</Button>} />}
    <header className={`public-topbar ${isScrolled ? 'is-scrolled' : ''}`}>
      <a className="public-brand" href="#top" aria-label="СПК ХОРОШОВО-1 — главная">
        <picture><source type="image/webp" srcSet={`${imageBase}logo-khoroshovo-1-256.webp`} /><img className="public-brand-logo" src={`${imageBase}logo-khoroshovo-1.png`} data-fallback-src={`${imageBase}logo-khoroshovo-1.png`} alt="Логотип СПК «ХОРОШОВО-1»" width="48" height="48" loading="eager" decoding="async" onError={handlePictureImageError} /></picture>
        <span><strong className="spk-brand-name">{content.organization}</strong><small>Официальный портал кооператива</small></span>
      </a>
      <Button className="public-mobile-menu-trigger" icon={<MenuOutlined />} aria-label="Открыть меню" onClick={() => setMobileMenuOpen(true)} />
      <nav className="public-desktop-nav" aria-label="Основная навигация">
        {navItems.map(([href, label]) => <a href={href} key={href}>{label}</a>)}
      </nav>
      <Button className="public-mobile-cabinet-trigger spk-gold-cta" type="primary" onClick={()=>onLogin()}>Кабинет</Button>
      <Space wrap className="public-header-actions">
        <Button icon={<EyeOutlined />} aria-pressed={contrast || largeText} onClick={() => { setContrast(value => !value); setLargeText(value => !value); }}>{contrast ? 'Обычный вид' : 'Крупно и контрастно'}</Button>
        <MoscowClock href="#meetings"/><Button onClick={() => void refreshData(true)} loading={loading}>Обновить данные</Button>
        <Button href="#calls">Звонки <ArrowRightOutlined /></Button><Button className="spk-primary-btn" type="primary" onClick={()=>onLogin()}>Личный кабинет <ArrowRightOutlined /></Button>
      </Space>
    </header>
    <Drawer title="Навигация СПК" placement="right" open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} width={300}>
      <nav aria-label="Мобильная навигация" className="public-drawer-nav">
        {navItems.map(([href, label]) => <a href={href} key={href} onClick={() => setMobileMenuOpen(false)}>{label}</a>)}
        <Button type="primary" block onClick={() => { setMobileMenuOpen(false); onLogin(); }}>Личный кабинет</Button>
      </nav>
    </Drawer>
    <section className="public-search-panel" aria-label="Поиск по открытым материалам">
      <Input value={publicSearch} onChange={event => setPublicSearch(event.target.value)} allowClear maxLength={120} placeholder="Найти документ, объявление, собрание или раздел Устава…" aria-label="Поиск по публичным материалам" />
      {publicSearch.trim().length >= 2 && <div className="public-search-results" role="region" aria-live="polite" aria-label="Результаты поиска">
        {publicSearchResults.length ? publicSearchResults.map((item, index) => <a href={item.href} key={`${item.href}-${item.title}-${index}`}><strong>{item.title}</strong><span>{item.detail}</span></a>) : <p>По запросу ничего не найдено в опубликованных материалах.</p>}
      </div>}
      <small>Поиск работает по загруженным публичным материалам и остаётся доступным в статическом режиме.</small>
    </section>
    <PublicServiceStatus apiEnabled={apiEnabled} />
    <div className="public-coop-status" role="status" aria-live="polite">
      <span><strong>Погода:</strong> {weather?.current ? `${Math.round(weather.current.temperatureC)}°C` : 'нет данных'}</span>
      <span><strong>Ближайшее собрание:</strong> {meetings[0]?.title ?? 'не назначено'}</span>
      <Button size="small" onClick={() => document.getElementById('ai-assistant')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Вызвать ИИ</Button>
    </div>
    {isScrolled && <Button className="public-back-to-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>Наверх ↑</Button>}
    {loadError && <div className="public-refresh-error" role="status"><Alert type="warning" showIcon message="Показан последний доступный набор публичных сведений." description={loadError} /></div>}

    <section className="public-hero spk-bg-teal spk-stars spk-glow-gold" id="top">
      <div className="public-hero-copy">
        <Tag className="public-kicker"><span className="public-live-dot" /> МОСКОВСКАЯ ОБЛАСТЬ · КОЛОМЕНСКИЙ ОКРУГ</Tag>
        <picture className="spk-hero-logo-picture"><source type="image/webp" srcSet={`${imageBase}logo-khoroshovo-1-256.webp`} /><img className="spk-hero-logo" src={`${imageBase}logo-khoroshovo-1.png`} data-fallback-src={`${imageBase}logo-khoroshovo-1.png`} alt="Логотип СПК «ХОРОШОВО-1»" width="112" height="112" loading="eager" decoding="async" onError={handlePictureImageError} /></picture>
        <div className="spk-brand-title-frame"><Title level={1} className="public-hero-title spk-brand-name">СПК «ХОРОШОВО-1»</Title></div>
        <Paragraph>Место, где важны земля, природа и люди рядом. Открытая информация о жизни СПК «ХОРОШОВО-1» — для каждого садовода.</Paragraph>
        <Space wrap className="public-hero-actions">
          <Button className="public-cta-primary spk-gold-cta" type="primary" size="large" onClick={()=>onLogin()}>Войти в кабинет <ArrowRightOutlined /></Button>
          <Button className="public-cta-secondary spk-hero-secondary" size="large" href="#open-info">Узнать о кооперативе</Button>
        </Space>
        <div className="public-location"><EnvironmentOutlined /> {content.location} <a href={`https://yandex.ru/maps/?text=${encodeURIComponent(content.location)}`} target="_blank" rel="noopener noreferrer">Открыть поиск на карте</a></div>
        <div className="public-hero-live-facts" aria-label="Актуальные сведения">
          <div className="public-hero-plot-stats"><strong>{plotStats?.total ?? 283}</strong><span>участков</span><strong>{plotStats?.withRights ?? 267}</strong><span>с правообладателями</span><strong>{plotStats?.withoutRights ?? 16}</strong><span>без подтверждённых прав</span></div>
          {weather?.current ? <div className="public-hero-weather" aria-label="Текущая погода"><strong>{weather.current.temperatureC}°C</strong><span>Ветер {weather.current.windSpeedKmh} км/ч · осадки {weather.current.precipitationMm} мм</span></div> : null}
        </div>
      </div>
      <div className="public-hero-art">
        <img className="public-hero-image" src={publicAssetUrl("images/hero-forest.webp")} data-fallback-src={publicAssetUrl("images/meadow-bright.png")} alt="Лесной пейзаж территории Хорошово" width="1600" height="1000" loading="eager" decoding="async" onError={handlePictureImageError} />
        <div className="public-hero-image-shade" />
        <div className="public-art-caption">Хорошово · НАШЕ МЕСТО</div>
      </div>
    </section>

    <section className="public-section public-reveal" id="ai-assistant">
      <div className="public-section-heading"><div><Text className="public-eyebrow">СПРАВОЧНЫЙ ПОМОЩНИК</Text><Title level={2}>ИИ-помощник СПК</Title></div><Text type="secondary">Публичные сведения, объявления и собрания</Text></div>
      <PublicAssistantWidget />
    </section>

    <section className="public-facts public-reveal" aria-label="О кооперативе в цифрах">
      <div><strong>{content.territoryStats.arrayAreaHa.toLocaleString('ru-RU')} га</strong><span>территория массива</span></div>
      <div><strong>{content.territoryStats.commonLandSqm.toLocaleString('ru-RU')} м²</strong><span>земли общего пользования</span></div>
      <div><strong>{plotStats?.total ?? content.territoryStats.plannedPlots}</strong><span>участков в массиве</span></div>
      <div><strong>{plotStats?.withRights ?? content.territoryStats.ownedPlots}</strong><span>участков с правообладателями</span></div>
      <div><strong>{plotStats?.withoutRights ?? content.territoryStats.unownedPlots}</strong><span>без подтверждённого правообладателя</span></div>
    </section>

    <section className="public-section public-reveal public-demo-section" id="cabinet-access">
      <div className="public-section-heading"><div><Text className="public-eyebrow">СЕРВИСЫ КООПЕРАТИВА</Text><Title level={2}>Личные кабинеты</Title></div><Text type="secondary">Рабочие инструменты для органов управления и садоводов</Text></div>
      <Card className="public-demo-card"><p className="public-demo-intro">Выбери «Личный кабинет», чтобы открыть рабочие разделы: сметы, документы, календарь, обращения, голосование, форум и чат.</p><Button type="primary" size="large" onClick={()=>onLogin()}>Открыть личный кабинет <ArrowRightOutlined /></Button></Card>
    </section>

    <section className="public-section public-reveal spk-bg-ochre spk-section-gold" id="open-info">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ЖИЗНЬ КООПЕРАТИВА</Text><Title level={2} className="spk-section-title">Что происходит</Title></div><Text type="secondary">Публичные сведения и полезные обновления</Text></div>
      <div className="public-open-info-stack">
        <Card className="public-info-card public-legal-details" title={<><SafetyCertificateOutlined /> Сведения о кооперативе · ЕГРЮЛ</>}>
          <div className="public-status-row"><div><strong>{content.legal.fullName || content.organization}</strong><p>Полное наименование юридического лица</p></div></div>
          {content.legal.inn && <div className="public-status-row"><div><strong>ИНН {content.legal.inn}</strong><p>{content.legal.kpp ? 'КПП ' + content.legal.kpp + ' · ' : ''}{content.legal.ogrn ? 'ОГРН ' + content.legal.ogrn : ''}</p></div></div>}
          <p className="public-source-note">Для проверки актуального статуса и получения электронной выписки используй официальный сервис ФНС России.</p>
          <a href={content.legal.inn ? 'https://egrul.nalog.ru/index.html?inn=' + encodeURIComponent(content.legal.inn) : 'https://egrul.nalog.ru/index.html'} target="_blank" rel="noreferrer">Проверить сведения и получить выписку из ЕГРЮЛ на сайте ФНС</a>
        </Card>        <Card className="public-info-card public-infrastructure-card spk-bg-teal spk-stars spk-section-gold" title={<span className="spk-section-title"><ThunderboltOutlined /> Инфраструктура</span>}>
          {content.infrastructure.length ? content.infrastructure.map(item => <div className="public-status-row" key={item.id}>
            <div><strong>{item.title}</strong><p>{item.detail}</p></div>
            <span className="public-evidence-label">По опубликованным материалам: {item.stateLabel}</span>
          </div>) : <div className="public-empty-state" role="status"><strong>Сведения об инфраструктуре пока не опубликованы</strong><p>Раздел будет дополнен после размещения подтверждённых материалов.</p></div>}
          <p className="public-source-note spk-text-gold">Статусы и пояснения приведены по имеющимся документам и обращениям. Это не онлайн-мониторинг оборудования.</p>
          <p className="public-source-note">Онлайн-видео с ворот доступно авторизованным пользователям в личном кабинете.</p>
        </Card>
                  <Card className="public-info-card public-announcements-card spk-section-gold" title={<span className="spk-section-title"><CalendarOutlined /> Объявления</span>}>
            {announcements.length ? announcements.map((item, index) => item.kind === 'payment-details' ? <article className="public-announcement public-announcement-payment" key={item.id ?? index}>
              <strong className="public-payment-title">{item.title}</strong><p>{item.intro ?? item.body}</p>
              <div className="public-payment-table-wrap" role="region" aria-label="Банковские реквизиты" tabIndex={0}>
                <table className="public-payment-table"><thead><tr><th scope="col">Реквизит</th><th scope="col">Значение</th></tr></thead>
                  <tbody>{(item.paymentDetails ?? []).map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.value}</td></tr>)}</tbody>
                </table>
              </div>
              {item.paymentNote ? <p>{item.paymentNote}</p> : null}
              {(item.paymentPurposes ?? []).filter(purpose => typeof purpose === 'string' && purpose.trim()).length ? <ol>{(item.paymentPurposes ?? []).filter(purpose => typeof purpose === 'string' && purpose.trim()).map(purpose => <li key={purpose}>{purpose}</li>)}</ol> : null}
              {item.paymentFooter ? <p>{item.paymentFooter}</p> : null}
              <Button type="primary" onClick={() => void copyPaymentDetails()}>Скопировать реквизиты</Button>
            </article> : <article className="public-announcement" key={item.id ?? index}><strong>{item.title}</strong>{item.body?.trim() ? <p>{item.body}</p> : null}{item.publishedAt && <small>{item.publishedAt}</small>}</article>) : <p className="public-empty-state">Актуальных объявлений пока нет.</p>}
          </Card>
      </div>
    </section>

    <section className="public-section public-budget-section public-reveal" id="budget">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ФИНАНСОВАЯ ОТКРЫТОСТЬ</Text><Title level={2}>Сметы и отчётность</Title></div>{budgetLines.length ? <Tag color="gold">По опубликованному документу</Tag> : <Tag>Нет опубликованной сметы</Tag>}</div>
      <Card className="public-budget-card">
        {publishedBudgetPeriods.length>0&&<div className="budget-period-switch"><label htmlFor="budget-period">Период утверждённой сметы</label><select id="budget-period" value={activeBudgetPeriodId} onChange={event=>setBudgetPeriodId(event.target.value as typeof budgetPeriodId)}>{publishedBudgetPeriods.map(period=><option key={period.id} value={period.id}>{period.label}</option>)}</select></div>}
         <div className="budget-switch-row">
          <Segmented size="large" block value={budgetMode} onChange={value => setBudgetMode(value as 'membership' | 'target')}
            options={[{ label: 'Смета по членским взносам', value: 'membership' }, { label: 'Смета по целевым взносам', value: 'target' }]} />
        </div>
        {budgetLines.length ? <div className="budget-total-panel">
          <div><Text className="public-eyebrow">{budgetMode === 'membership' ? 'СМЕТА ПО ЧЛЕНСКИМ ВЗНОСАМ' : 'СМЕТА ПО ЦЕЛЕВЫМ ВЗНОСАМ'}</Text>
            <Title level={2}>{formatRub(budgetYearTotal)}</Title><Text>Плановая сумма за год</Text><div className="budget-period-calculated"><Text>В месяц: <strong>{formatRub(savedBudgetPeriod?.[budgetMode]?.monthTotalRub ?? null)}</strong></Text><Text>За период: <strong>{formatRub(budgetPeriodTotal)}</strong></Text><Text>На участок: <strong>{formatRub(savedBudgetPeriod?.[budgetMode]?.perPlotPeriodRub ?? null)}</strong> за период</Text></div>
          </div><SafetyCertificateOutlined className="public-large-icon" />
        </div> : <div className="public-empty-state" role="status"><div className="public-empty-state-icon"><CalendarOutlined /></div><strong>Смета пока не опубликована</strong><p>Покажем утверждённые плановые суммы после публикации документа. Фактические расходы не подменяются нулевыми значениями.</p></div>}
        {budgetLines.length > 0 && <Paragraph className="budget-disclaimer">Показатели рассчитаны автоматически по загруженному документу сметы.</Paragraph>}
        {budgetLines.length > 0 && <div className="public-budget-tools"><input type="search" value={budgetQuery} onChange={event=>setBudgetQuery(event.target.value)} placeholder="Поиск по статьям сметы" aria-label="Поиск по статьям сметы"/><select value={budgetSort} onChange={event=>setBudgetSort(event.target.value as 'label'|'plan')} aria-label="Сортировка статей"><option value="label">По названию</option><option value="plan">По плановой сумме</option></select><Button onClick={()=>exportBudget('csv')}>CSV</Button><Button onClick={()=>exportBudget('json')}>JSON</Button><Button onClick={()=>window.print()}>Печать</Button></div>}
        <div className="public-budget-lines">{displayedBudgetLines.map(item => {
          const hasFact = typeof item.spentRub === 'number' && typeof item.planRub === 'number' && item.planRub > 0;
          const percent = hasFact ? Math.round((item.spentRub! / item.planRub!) * 1000) / 10 : 0;
          return <div className="public-budget-line" key={item.id}>
            <strong>{item.label}</strong>
            <div className="public-budget-values"><span>План <b>{item.planRub === null ? '—' : formatRub(item.planRub)}</b></span>
              {item.spentRub === null ? <span>Факт <b>Не разнесён</b></span> : <span>Факт <b>{formatRub(item.spentRub)}</b></span>}{hasFact && <span>Исполнение <b>{percent.toLocaleString('ru-RU')}%</b></span>}
            </div>
            {hasFact && <Progress percent={Math.min(percent, 100)} status={percent > 100 ? 'exception' : 'normal'} showInfo={false} />}
            {item.note && <small>{item.note}</small>}
          </div>;
        })}</div>
        <details className="budget-accounting-details"><summary>Сводка по опубликованным формам ГИР БО · 2021–2025</summary><div className="budget-accounting-summary"><Title level={4}>Исторические показатели по опубликованной выгрузке</Title><Alert type="warning" showIcon message="Данные содержат расхождения и не подтверждают текущее состояние денежных средств или исполнение смет." description={content.accountingNote} />
          <p>Сводные строки бухгалтерской отчётности — отдельно от постатейного исполнения смет.</p>
          <div className="accounting-years">{content.accountingSummaryGirBo.map(row => <div key={row.year}>
            <strong>{row.year}</strong><span>Поступления <b>{formatRub(row.receivedRub)}</b></span>
            <span>Расходы <b>{formatRub(row.spentRub)}</b></span><span>Остаток <b>{formatRub(row.cashEndRub)}</b></span>
          </div>)}</div>
          <p className="public-source-note">Постатейная и помесячная расшифровка расходов в выгрузках ГИР БО отсутствует. <a href={publicAssetUrl('data/gir-bo-anonymized-2021-2025.txt')} target="_blank" rel="noopener noreferrer">Открыть текст сверки ГИР БО</a>.</p>
        </div></details>
      </Card>
    </section>

    <section className="public-section public-reveal spk-section-gold" id="charter">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОСНОВНОЙ ДОКУМЕНТ КООПЕРАТИВА</Text><Title level={2} className="spk-section-title">Устав СПК «Хорошово-1»</Title></div><Text type="secondary">Зарегистрированная редакция · ключевые положения по разделам</Text></div>
      <Card className="public-info-card public-charter-card" title={content.charterSummary?.title ?? 'Ключевые положения зарегистрированного Устава'}>
        <Paragraph>{content.charterSummary?.subtitle ?? 'Официальные сведения о регистрации, территории, взносах, правах членов и органах управления.'}</Paragraph>
        {content.charterSummary?.sections?.length ? <div className="public-charter-grid">
          {content.charterSummary.sections.map(section => <article className="public-charter-section" key={section.id}>
            <div><Text className="public-charter-reference">{section.reference}</Text><Title level={4}>{section.title}</Title></div>
            {section.items.length ? <ul>{section.items.map((item,index)=><li key={index}>{item}</li>)}</ul> : <p className="public-empty-state">Краткое описание раздела пока не подготовлено.</p>}
          </article>)}
        </div> : <div className="public-empty-state" role="status">Краткая навигация по разделам Устава пока не опубликована. Полный зарегистрированный текст доступен в PDF.</div>}
        <Space wrap className="public-charter-actions">
          <Button type="primary" size="large" onClick={() => setCharterOpen(true)}>Просмотреть полный Устав</Button>
          <a href={publicAssetUrl(content.charterSummary?.pdfPath ?? 'docs/ustav-spk-khoroshovo-1.pdf')} target="_blank" rel="noopener noreferrer">Открыть PDF на сайте <ArrowRightOutlined /></a>
          <a href={publicAssetUrl(content.charterSummary?.pdfPath ?? 'docs/ustav-spk-khoroshovo-1.pdf')} download="ustav-spk-khoroshovo-1.pdf">Скачать официальный PDF</a>
        </Space>
        <Alert type="info" showIcon message="Юридическая сила документа" description={content.charterSummary?.notice ?? 'Краткая памятка не заменяет полный зарегистрированный Устав и последующие решения Общего собрания.'} style={{marginTop:16}} />
      </Card>
      <Modal open={charterOpen} onCancel={() => setCharterOpen(false)} footer={null} title="Зарегистрированный Устав СПК «Хорошово-1»" width="min(1200px, 96vw)">
        <div className="public-charter-viewer">
          <iframe title="Полный текст зарегистрированного Устава СПК «Хорошово-1»" src={publicAssetUrl(content.charterSummary?.pdfPath ?? 'docs/ustav-spk-khoroshovo-1.pdf')} />
        </div>
        <Space wrap style={{marginTop:12}}>
          <a href={publicAssetUrl(content.charterSummary?.pdfPath ?? 'docs/ustav-spk-khoroshovo-1.pdf')} target="_blank" rel="noopener noreferrer">Открыть PDF в отдельной вкладке</a>
          <a href={publicAssetUrl(content.charterSummary?.pdfPath ?? 'docs/ustav-spk-khoroshovo-1.pdf')} download="ustav-spk-khoroshovo-1.pdf">Скачать PDF</a>
        </Space>
      </Modal>
    </section>

    <section className="public-section public-reveal spk-section-gold" id="meetings">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОБЩИЕ РЕШЕНИЯ</Text><Title level={2} className="spk-section-title">Собрания и заседания</Title></div></div>
      <Card className="public-info-card">
        <div className="public-upcoming-meetings">
          <Space wrap style={{justifyContent:"space-between",width:"100%"}}><strong>Ближайшие собрания</strong><Button size="small" onClick={()=>void refreshData(true)}>Обновить · {lastUpdated?formatUpdatedTime(lastUpdated):"—"}</Button></Space>
          {upcomingMeetings.length ? upcomingMeetings.map(item => <article className="public-meeting" key={item.id}>
            <CalendarOutlined /><div><button type="button" className="public-event-title" onClick={()=>setSelectedPublicEvent({id:item.id,title:item.title,date:item.date,category:"Собрание",description:item.detail??"Информация о собрании доступна в личном кабинете.",target:"meetings"})}>{item.title}</button><span>{item.date}</span></div>
          </article>) : <p className="public-empty-state">Ближайших собраний не назначено.</p>}
        </div>
        <div className="public-calendar-featured public-calendar-featured-wide"><div className="public-calendar-featured-label"><CalendarOutlined /> Календарь собраний и событий · месяц целиком</div><PublicCalendarRadio events={publicCalendarItems} onLogin={()=>onLogin()} weather={<Card id="weather" className="spk-card public-weather-card public-bento-card" title={<><WifiOutlined /> Погода в Хорошово</>}>
  {weather?.status === 'available' && weather.current ? <>
    <div className="public-weather-main"><strong>{weather.current.temperatureC}°</strong><span>Текущая температура</span></div>
    <div className="public-weather-stats"><span>Ветер <b>{weather.current.windSpeedKmh} км/ч</b></span><span>Осадки <b>{weather.current.precipitationMm} мм</b></span></div>
    <Space wrap>{weather.flags?.frost && <Tag color="gold">Заморозки</Tag>}{weather.flags?.strongWind && <Tag color="gold">Сильный ветер</Tag>}{weather.flags?.snowfall && <Tag color="gold">Снег</Tag>}{weather.flags?.rain && <Tag color="gold">Дождь</Tag>}</Space>
    {weather.daily?.length ? <div className="public-weather-forecast" aria-label="Прогноз на ближайшие дни">{weather.daily.slice(0,7).map(day=><div key={day.date}><strong>{new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short'}).format(new Date(day.date+'T12:00:00'))}</strong><span>{Math.round(day.minC)}…{Math.round(day.maxC)}°</span><small>Осадки {day.precipitationMm} мм · ветер {Math.round(day.maxWindKmh)} км/ч</small></div>)}</div> : null}
    {weather.sourceAvailable===false&&<Text type="secondary">Показаны последние доступные данные.</Text>}
  </> : <div className="public-weather-fallback"><strong>{weatherFallbackText || 'Данные погоды временно недоступны'}</strong></div>}
  <p className="public-source-note">Источник: Open-Meteo · обновлено: {weather?.fetchedAt ? new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(weather.fetchedAt))+' (МСК)' : 'время обновления недоступно'}</p>
</Card>} /></div>
        <div className="public-meetings">{publicCalendarItems.length ? publicCalendarItems.map(item => <article className="public-meeting" key={item.id}><CalendarOutlined /><div><button type="button" className="public-event-title" onClick={()=>setSelectedPublicEvent(item)}>{item.title}</button><span>{item.date}{" · "}{item.category}</span></div></article>) : <p className="public-empty-state">Ближайших собраний и опубликованных событий не назначено.</p>}</div>
        <p className="public-source-note">В списке могут отображаться как опубликованные сведения, так и действующие регламентные положения. Проект протокола не означает, что документ подписан.</p>
        {apiEnabled && <Button type="link" onClick={()=>onLogin()}>Документы и решения в кабинете <ArrowRightOutlined /></Button>}
      </Card>
    </section>

    <section className="public-section public-reveal public-documents-section spk-section-gold" id="public-documents">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОТКРЫТЫЕ МАТЕРИАЛЫ</Text><Title level={2} className="spk-section-title">Публичные документы</Title></div></div>
      <Card className="public-info-card"><Space wrap style={{marginBottom:16}}><Button type={documentCategory==='all'?'primary':'default'} onClick={()=>setDocumentCategory('all')}>Все</Button>{[...new Set(publicDocuments.map(doc=>doc.category??'other'))].map(category=><Button key={category} type={documentCategory===category?'primary':'default'} onClick={()=>setDocumentCategory(category)}>{documentCategoryLabels[category]??category}</Button>)}</Space>{visibleDocuments.length ? visibleDocuments.map(doc => <div className="public-document-row" key={doc.id}><div><strong>{doc.path?<a href={publicAssetUrl(doc.path)} target="_blank" rel="noopener noreferrer">{doc.title}</a>:doc.title}</strong><small>{doc.fileName}{doc.sizeLabel ? ` · ${doc.sizeLabel}` : ''}{doc.uploadedAt ? ` · Загружен ${new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'}).format(new Date(doc.uploadedAt))}` : ''}</small>{doc.showTextPreview && doc.extractedText && <details style={{marginTop:8}}><summary>Читать текст документа</summary><div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',padding:12}}>{doc.extractedText}</div></details>}{doc.sha256 && <div style={{marginTop:8}}><Text code>{doc.sha256}</Text> <Button size="small" type="link" icon={<CopyOutlined />} onClick={() => void copySha256(doc.sha256!)}>Копировать SHA-256</Button></div>}</div>{doc.path && <a href={publicAssetUrl(doc.path)} target="_blank" rel="noopener noreferrer">Открыть / скачать <ArrowRightOutlined /></a>}</div>) : <p className="public-empty-state">Публичные документы пока не опубликованы.</p>}</Card>
    </section>

    <section className="public-section public-reveal" id="territory">
      <div className="public-section-heading"><div><Text className="public-eyebrow">НАША ТЕРРИТОРИЯ</Text><Title level={2}>Ключевые точки</Title></div><Text type="secondary">План территории и точки доступа</Text></div>
      <Card className="territory-map-card">
        <p className="territory-map-note">Схема территории и внутренней дорожной сети для ориентирования. Бирюзовые маркеры обозначают шесть точек доступа; координаты отмечены как ориентировочные там, где нет подтверждённой геодезической привязки.</p>
        <div className="territory-map-legend" aria-label="Условные обозначения схемы">
          <span className="territory-map-legend-access"><i /> Бирюзовые маркеры 1–6 — КПП и пешеходные точки доступа</span>
          <span className="territory-map-legend-road"><i /> Линии и проезды — по исходному плану территории</span>
          <div className="territory-map-objects"><strong>Инфраструктура по опубликованным материалам:</strong>{content.infrastructure.length ? content.infrastructure.map(item => <Tag key={item.id}>{item.title}</Tag>) : <span>Сведения об инфраструктуре пока не опубликованы.</span>}</div>
          <small>Отдельные координаты инженерных объектов не добавлены: подтверждённой геопривязки для них в исходных данных нет.</small>
        </div>
        <div className="territory-plan-preview">
          <button type="button" className="territory-plan-image-button" onClick={() => { setSelectedPlan('territory'); setPlanZoom(1); setTerritoryPlanOpen(true); }} aria-label="Увеличить план территории">
            <picture><source type="image/webp" srcSet={`${publicAssetUrl('images/territory-plan-800.webp')} 800w, ${publicAssetUrl('images/territory-plan.webp')} 1045w`} sizes="(max-width: 800px) 100vw, 70vw" /><img src={publicAssetUrl('images/territory-plan.webp')} data-fallback-src={publicAssetUrl('images/territory-plan.png')} alt="План территории СПК ХОРОШОВО-1" width="1045" height="1280" loading="lazy" decoding="async" onError={handlePictureImageError} /></picture><div className="territory-plan-markers" aria-label="Маркеры точек доступа">{content.accessPoints.map((point, index) => <span key={point.id} role="button" tabIndex={0} onClick={event => { event.stopPropagation(); setSelectedPoint(index); }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setSelectedPoint(index); } }} className={`territory-plan-marker ${selectedPoint === index ? 'is-active' : ''}`} style={{ left: `${point.xPercent ?? 50}%`, top: `${point.yPercent ?? 50}%` }} aria-label={`Выбрать точку ${index + 1}: ${point.name}`} aria-pressed={selectedPoint === index}>{index + 1}</span>)}</div><span>Открыть крупнее</span>
          </button>
          <div className="territory-map-details">{content.accessPoints.length ? content.accessPoints.map((point, index) => <button type="button"
            className={`territory-point ${selectedPoint === index ? 'is-active' : ''}`} key={point.id}
            onClick={() => { setSelectedPoint(index); setSelectedPlan('territory'); setTerritoryPlanOpen(true); }} aria-pressed={selectedPoint === index}>
            <span className="territory-point-number">{index + 1}</span><span><strong>{point.name}</strong> — {point.detail}</span>
          </button>) : <p className="public-empty-state">Подтверждённые точки доступа пока не опубликованы.</p>}</div>
        </div>
        <details className="topo-plan-details"><summary>Инженерная схема и отметки рельефа</summary>
          <button type="button" className="territory-plan-image-button" onClick={() => { setSelectedPlan('topo'); setPlanZoom(1); setTerritoryPlanOpen(true); }} aria-label="Увеличить инженерную схему"><picture><source type="image/webp" srcSet={`${publicAssetUrl('images/topo-plan-800.webp')} 800w, ${publicAssetUrl('images/topo-plan.webp')} 1600w`} sizes="(max-width: 800px) 100vw, 70vw" /><img src={publicAssetUrl('images/topo-plan.webp')} data-fallback-src={publicAssetUrl('images/topo-plan.png')} alt="Инженерная схема территории и отметки рельефа" width="1600" height="1130" loading="lazy" decoding="async" onError={handlePictureImageError} /></picture><span>Открыть крупнее</span></button></details>
        <div className="public-osm-territory" id="territory-osm-map">
          <iframe title={`Точка доступа: ${activeAccessPoint?.name ?? 'массив СПК ХОРОШОВО-1'}`} loading="lazy" src={osmEmbed} />
          <div className="territory-map-location-pill"><strong>{mapLabel}</strong><span>{mapLat.toFixed(6)}, {mapLon.toFixed(6)}</span>{(activeAccessPoint?.approximate || !activeAccessPoint) && <small>{activeAccessPoint?.coordinateNote ?? 'Координаты центра массива ориентировочные; точный полигон и геодезическая привязка не подтверждены.'}</small>}</div>
          <div className="territory-map-external-links"><a href={osmPointUrl} target="_blank" rel="noopener noreferrer">Открыть метку СПК «ХОРОШОВО-1» на OpenStreetMap</a><a href={yandexPointUrl} target="_blank" rel="noopener noreferrer">Открыть на Яндекс Картах</a></div>
          {!hasAccessPointCoordinates && apiEnabled && <Button type="link" onClick={() => onLogin()}>Настроить точку доступа</Button>}
        </div>
      </Card>
      <figure className="public-nature-panel"><Text className="public-eyebrow">ПЕЙЗАЖИ И ВПЕЧАТЛЕНИЯ</Text><Title level={3}>Природа и настроение</Title>
        <picture><source type="image/webp" srcSet={`${publicAssetUrl('images/Cartina-800.webp')} 800w, ${publicAssetUrl('images/Cartina.webp')} 1163w`} sizes="(max-width: 800px) 100vw, 70vw" /><img className="public-nature-image" src={publicAssetUrl('images/Cartina.webp')} data-fallback-src={publicAssetUrl('images/Cartina.png')} alt="Художественный пейзаж: река и деревянный мостик" width="1163" height="729" loading="lazy" decoding="async" onError={handlePictureImageError} /></picture>
        <figcaption>Художественный пейзаж: река и деревянный мостик (художник Екатерина Нуждина)</figcaption>
      </figure>
      <Modal open={territoryPlanOpen} onCancel={() => setTerritoryPlanOpen(false)} footer={null} title={selectedPlan==='topo'?"Инженерная схема территории":"План территории СПК «ХОРОШОВО-1»"} width="min(1200px, 96vw)">
        <div className="territory-plan-zoom-controls">
          <Button size="small" onClick={() => setPlanZoom(value => Math.max(1, Number((value - 0.25).toFixed(2))))} disabled={planZoom<=1}>−</Button>
          <Slider min={1} max={2.5} step={0.25} value={planZoom} onChange={value => setPlanZoom(value)} />
          <Button size="small" onClick={() => setPlanZoom(value => Math.min(2.5, Number((value + 0.25).toFixed(2))))} disabled={planZoom>=2.5}>+</Button>
          <Button size="small" onClick={() => setPlanZoom(1)}>Сбросить масштаб</Button>
          <Text type="secondary">{Math.round(planZoom*100)}%</Text>
        </div>
        <div className="territory-plan-modal-scroll">
          <div className="territory-plan-modal-wrap" style={{width:`${planZoom*100}%`}}>
            <picture><img className="territory-plan-modal-image" style={{maxHeight:'none'}} src={publicAssetUrl(selectedPlan==='topo'?'images/topo-plan.webp':'images/territory-plan.webp')} data-fallback-src={publicAssetUrl(selectedPlan==='topo'?'images/topo-plan.png':'images/territory-plan.png')} alt={selectedPlan==='topo'?"Увеличенная инженерная схема":"Увеличенный план территории"} width="1600" height="1100" loading="lazy" decoding="async" onError={handlePictureImageError} /></picture>
            {selectedPlan==='territory' && <div className="territory-plan-markers territory-plan-markers-modal" aria-label="Маркеры точек доступа">{content.accessPoints.map((point,index)=><span key={point.id} role="button" tabIndex={0} onClick={() => setSelectedPoint(index)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedPoint(index); } }} className={`territory-plan-marker ${selectedPoint===index?'is-active':''}`} style={{left:`${point.xPercent ?? 50}%`,top:`${point.yPercent ?? 50}%`}} aria-label={`Выбрать точку ${index+1}: ${point.name}`} aria-pressed={selectedPoint===index}>{index+1}</span>)}</div>}
          </div>
        </div>
        <p>{activeAccessPoint?.name ?? 'Расположение массива'}: {mapLat.toFixed(6)}, {mapLon.toFixed(6)}. <a href={osmPointUrl} target="_blank" rel="noopener noreferrer">Открыть на OpenStreetMap</a>. {activeAccessPoint?.coordinateNote ?? 'Точные координаты и геодезическая привязка не подтверждены.'}</p>
      </Modal>
    </section>

    {apiEnabled ? <PublicCommunity onLogin={onLogin} /> : <Card className="public-community-unavailable" title="Общение в личном кабинете"><Text>Чат и форум доступны после входа на рабочий портал. Локальные демонстрационные сообщения здесь не показываются.</Text><Button type="primary" onClick={() => onLogin('chat')}>Перейти в рабочий кабинет</Button></Card>}

    <section className="public-help public-reveal spk-bg-ochre spk-glow-gold" id="help">
      <div><Text className="public-eyebrow">СОСЕДСКАЯ ПОМОЩЬ</Text>
        <picture><source type="image/webp" srcSet={`${publicAssetUrl('images/meadow-bright-480.webp')} 480w, ${publicAssetUrl('images/meadow-bright-800.webp')} 800w`} sizes="(max-width: 480px) 100vw, 50vw" /><img className="public-help-meadow-image" src={publicAssetUrl("images/meadow-bright.webp")} data-fallback-src={publicAssetUrl("images/meadow-bright.png")} alt="Зелёный луг и деревья" width="1200" height="525" loading="lazy" decoding="async" onError={handlePictureImageError} /></picture>
        <Title level={2}>Хорошово начинается с участия</Title>
        <Paragraph>Есть вопрос, идея или желание помочь? Выбери удобный канал связи или направь обращение через личный кабинет.</Paragraph>
        <div className="public-helper-list">{content.localHelpers.filter(helper => !/снег|охран|сторож/i.test(helper.role+' '+helper.contact+' '+helper.note)).length ? content.localHelpers.filter(helper => !/снег|охран|сторож/i.test(helper.role+' '+helper.contact+' '+helper.note)).map(helper => <div className="public-helper" key={helper.id}>
          <strong>{helper.role}</strong><span>{helper.contact}</span>{helper.note && <small>{helper.note}</small>}
        </div>) : <p className="public-empty-state">Подтверждённые предложения соседской помощи пока не опубликованы.</p>}</div>
        <div className="public-help-shortcuts" aria-label="Разделы общения">
          <Button type="primary" size="large" onClick={() => onLogin('chat')}>Чат</Button>
          <Button size="large" onClick={() => onLogin('forum')}>Форум</Button>
        </div>
      </div>
      <div className="public-help-action"><strong>Нужна помощь или хочешь связаться с соседями?</strong>
        <Button type="primary" size="large" href="#contacts">Перейти к контактам <ArrowRightOutlined /></Button>
      </div>
    </section>

    <section className="public-section public-reveal" id="calls">
      <div className="public-section-heading">
        <div><Text className="public-eyebrow">АУДИО И ВИДЕОСВЯЗЬ</Text><Title level={2}>Звонки и консультации</Title></div>
        <Tag color="gold">После входа в кабинет</Tag>
      </div>
      <Card className="public-info-card public-calls-entry spk-section-gold">
        <Paragraph>Аудио- и видеозвонки доступны авторизованным участникам в личном кабинете. На публичной главной CAPTCHA и защищённые endpoints не загружаются.</Paragraph>
        <Button type="primary" size="large" onClick={()=>onLogin('calls')}>Войти для звонка <ArrowRightOutlined /></Button>
      </Card>
    </section>

    <nav className="public-mobile-nav" aria-label="Быстрая навигация">
      <a href="#top"><span aria-hidden="true">⌂</span>Главная</a>
      <a href="#open-info"><span aria-hidden="true">◈</span>Новости</a>
      <a href="#budget"><span aria-hidden="true">₽</span>Сметы</a>
      <a href="#meetings"><span aria-hidden="true">▦</span>Собрания</a>
      <a href="#contacts"><span aria-hidden="true">☎</span>Контакты</a>
    </nav>
    <section className="public-section public-reveal spk-section-gold" id="contacts">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОФИЦИАЛЬНЫЕ КАНАЛЫ</Text><Title level={2} className="spk-section-title">Контакты СПК «ХОРОШОВО-1»</Title></div></div>
      <SiteContacts />
    </section>

    <section className="public-section public-reveal public-gate-cameras-section" id="gate-cameras">
      <Card className="public-info-card">
        <div className="public-section-heading">
          <div>
            <Text className="public-eyebrow">БЕЗОПАСНОСТЬ ТЕРРИТОРИИ</Text>
            <Title level={2}>Видеонаблюдение</Title>
          </div>
        </div>
        <Paragraph>Территория СПК «ХОРОШОВО-1» находится под видеонаблюдением. Участники кооператива могут посмотреть видео с камер в режиме реального времени в личном кабинете после авторизации.</Paragraph>
        <Button type="primary" onClick={() => onLogin()}>
          Перейти в личный кабинет <ArrowRightOutlined />
        </Button>
      </Card>
    </section>

    <footer className="public-footer"><div><strong>{content.organization}</strong><span>{content.legal.fullName}</span></div>
      <span>Открытость · Ответственность · Соседство · <a href="./personal-data-policy.html">Политика обработки персональных данных</a></span>
      <span className="public-updated-at" aria-live="polite">Данные обновлены: {lastUpdated ? formatUpdatedTime(lastUpdated) : '—'}</span>
      {apiEnabled && <Button type="link" onClick={()=>onLogin()}>Войти в кабинет <ArrowRightOutlined /></Button>}
    </footer>
  
    <Modal open={!!selectedPublicEvent} onCancel={()=>setSelectedPublicEvent(null)} footer={null} title={selectedPublicEvent?.title}>
      {selectedPublicEvent&&<Space direction="vertical" size="middle" style={{width:"100%"}}>
        <Text strong>Дата</Text><Text>{selectedPublicEvent.date}</Text><Text strong>Категория</Text><Text>{selectedPublicEvent.category}</Text><Paragraph>{selectedPublicEvent.description}</Paragraph>
        <a href="https://www.mos.ru/" target="_blank" rel="noopener noreferrer">Официальный портал Москвы</a><a href="https://mchs.gov.ru/" target="_blank" rel="noopener noreferrer">МЧС России — безопасность</a>
        <Button type="primary" onClick={()=>{const target=selectedPublicEvent.target;setSelectedPublicEvent(null);onLogin(target);}}>Открыть связанный раздел <ArrowRightOutlined /></Button>
      </Space>}
    </Modal>
  </main></>;
}
