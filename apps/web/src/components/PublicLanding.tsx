import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, message, Modal, Progress, Segmented, Skeleton, Space, Tag, Typography } from 'antd';
import { BUDGET_PERIODS, calculateBudgetPeriod, dataAdapter, isValidAccessPointCoordinates, type AccessPoint, type BudgetPeriod, type BudgetPeriodId } from '../lib/dataAdapter';
import { buildPublicCalendarItems } from '../lib/publicCalendarEvents';
import PublicCalendarRadio from './PublicCalendarRadio';
import SiteContacts from './SiteContacts';
import MoscowClock from './MoscowClock';
import PublicCommunity from './PublicCommunity';
import {
  ArrowRightOutlined, CalendarOutlined, EnvironmentOutlined,
  EyeOutlined, FileSearchOutlined, SafetyCertificateOutlined, ThunderboltOutlined, WifiOutlined,
} from '@ant-design/icons';

const { Title, Text, Paragraph } = Typography;
type NetworkStatus = 'ok' | 'seasonal' | 'warning' | 'pending';
type WeatherData = {
  status?: 'available' | 'unavailable';
  fetchedAt?: string;
  current: { temperatureC: number; windSpeedKmh: number; precipitationMm: number; snowfallCm?: number } | null;
  daily?: Array<{date:string;minC:number;maxC:number;precipitationMm:number;rainMm?:number;snowfallCm:number;maxWindKmh:number;weatherCode?:number}>;
  sourceAvailable?: boolean;
  flags?: { frost?: boolean; strongWind?: boolean; snowOrRain?: boolean; snowfall?: boolean; rain?: boolean };
};
type Announcement = { id?: string; title: string; body: string; publishedAt?: string; pinned?: boolean; kind?: 'payment-details'; intro?: string; paymentDetails?: Array<{label:string;value:string}>; paymentNote?: string; paymentPurposes?: string[]; paymentFooter?: string };
const PAYMENT_ANNOUNCEMENT: Announcement = {"id":"payment-details","pinned":true,"kind":"payment-details","title":"Напоминание: реквизиты для оплаты взносов и электричества","intro":"Оплачивать взносы по членским и целевым взносам необходимо по следующим реквизитам:","body":"Оплачивать взносы по членским и целевым взносам необходимо по следующим реквизитам:","paymentDetails":[{"label":"ИНН","value":"7720352009"},{"label":"КПП","value":"772401001"},{"label":"ОГРН","value":"1167746829579"},{"label":"Р/с","value":"40703810663070000020"},{"label":"Банк","value":"Московский РФ АО «Россельхозбанк» г. Москва"},{"label":"К/с","value":"30101810045250000430"},{"label":"БИК","value":"044525430"}],"paymentNote":"Не забывайте указывать номер участка и назначение платежа. Назначение платежа может быть:","paymentPurposes":["Членские взносы","Целевой взнос","Электричество"],"paymentFooter":"Электричество оплачивается тоже на этот р/с, но только теми, кто не подписывал прямые договоры с Мосэнерго."};
const withPaymentAnnouncement = (items: Announcement[] | null | undefined): Announcement[] => [PAYMENT_ANNOUNCEMENT, ...(items ?? []).filter(item => item.id !== PAYMENT_ANNOUNCEMENT.id)];
type PublicMeeting = { id: string; title: string; date: string; detail?: string; startsAt?: string };
type MeetingData = { id: string; title: string; date?: string; quorum?: string; points?: string[]; startsAt?: string; form?: string; documents?: PublicDocument[] };
type BudgetLine = { id: string; label: string; planRub: number | null; spentRub: number | null; note?: string; documents?: PublicDocument[] };
type InfrastructureItem = { id: string; title: string; status: NetworkStatus; stateLabel: string; detail: string };

type MessengerLink = { id: string; label: string; url: string | null; note: string };
type LocalHelper = { id: string; role: string; contact: string; note: string };
type AccountingYear = { year: number; receivedRub: number; spentRub: number; cashEndRub: number };
type PublicDocument = { id: string; title: string; fileName: string; path: string; sizeLabel?: string; sha256?: string; category?: string; isPublic?: boolean; showTextPreview?: boolean; extractedText?: string; uploadedAt?: string };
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
};
type LoadedPublicData = {
  content: PublicContent;
  plotStats?: { total: number; withRights: number; withoutRights: number } | null;
  announcements: Announcement[];
  meetings: PublicMeeting[];
  weather: WeatherData | null;
  weatherFallback: string;
  updatedAt: string;
};
const DATA_SOURCE = import.meta.env.VITE_DATA_SOURCE === 'api' ? 'api' : 'static';
const API_BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
const CACHE_KEY = `spk-public-data:v2:${DATA_SOURCE}:${API_BASE_URL}:${import.meta.env.BASE_URL}`;
const CACHE_TTL_MS = 5 * 60 * 1000;
const formatRub = (value: number | null) => value===null?'—':value.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });
const isSafeExternalUrl = (value: string | null | undefined): value is string => { if (!value) return false; try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; } };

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
const navItems = [
  ['#open-info', 'Новости'], ['#weather', 'Погода'], ['#budget', 'Сметы'], ['#meetings', 'Собрания'], ['#charter', 'Устав'],
  ['#territory', 'Территория'], ['#community', 'Чат и форум'], ['#help', 'Помощь'], ['#contacts', 'Контакты'],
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
  if (dataAdapter.isStatic && path.includes('/data/')) {
    const fileName = path.split('?')[0]!.split('/').pop()!;
    return dataAdapter.loadFile<T>(fileName);
  }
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

async function fetchApiWeather(force: boolean): Promise<WeatherData | null> {
  try {
    const payload = await fetchJson<WeatherData | { data?: WeatherData }>(`${API_BASE_URL}/weather`, force);
    const candidate = payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload;
    return mapWeatherPayload(candidate);
  } catch {
    return null;
  }
}

function mapWeatherPayload(value: unknown): WeatherData | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, any>;
  if (raw.status !== 'available' || !raw.current || typeof raw.current !== 'object') return null;
  const current = raw.current as Record<string, unknown>;
  const temperatureC = current.temperatureC;
  const windSpeedKmh = current.windSpeedKmh;
  const precipitationMm = current.precipitationMm;
  if (![temperatureC, windSpeedKmh, precipitationMm].every(item => typeof item === 'number' && Number.isFinite(item))) return null;
  const daily = Array.isArray(raw.daily) ? raw.daily.filter((day: any) => day && typeof day.date === 'string' &&
    [day.minC, day.maxC, day.precipitationMm, day.snowfallCm, day.maxWindKmh].every((item: unknown) => typeof item === 'number' && Number.isFinite(item))) : [];
  return {
    status: 'available', fetchedAt: typeof raw.fetchedAt === 'string' ? raw.fetchedAt : undefined,
    sourceAvailable: raw.sourceAvailable === true,
    current: { temperatureC: temperatureC as number, windSpeedKmh: windSpeedKmh as number, precipitationMm: precipitationMm as number,
      ...(typeof current.snowfallCm === 'number' ? { snowfallCm: current.snowfallCm } : {}) },
    daily: daily.map((day: any) => ({ date: day.date, minC: day.minC, maxC: day.maxC, precipitationMm: day.precipitationMm,
      ...(typeof day.rainMm === 'number' ? { rainMm: day.rainMm } : {}), snowfallCm: day.snowfallCm, maxWindKmh: day.maxWindKmh,
      ...(typeof day.weatherCode === 'number' ? { weatherCode: day.weatherCode } : {}) })),
    flags: raw.flags && typeof raw.flags === 'object' ? { frost: Boolean(raw.flags.frost), strongWind: Boolean(raw.flags.strongWind),
      snowOrRain: Boolean(raw.flags.snowOrRain), snowfall: Boolean(raw.flags.snowfall), rain: Boolean(raw.flags.rain) } : undefined,
  };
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

const IMPORT_STORAGE_KEY = 'spk-imported-public-data-v1';
function applyImportedSections(data: LoadedPublicData, imported: Record<string, unknown>): LoadedPublicData {
  const content = { ...data.content };
  const announcements = withPaymentAnnouncement(data.announcements);
  const meetings = [...data.meetings];
  const items = (key:string): any[] => {
    const section = imported[key] as { items?: any[] } | undefined;
    return Array.isArray(section?.items) ? section!.items! : [];
  };
  if (imported.infrastructure) content.infrastructure = items('infrastructure') as InfrastructureItem[];
  if (imported.accessPoints) content.accessPoints = items('accessPoints') as AccessPoint[];
  if (imported.membershipBudget) content.budget = ((imported.membershipBudget as {lines?:BudgetLine[]}).lines ?? []) as BudgetLine[];
  if (imported.targetBudget) content.targetBudget = ((imported.targetBudget as {lines?:BudgetLine[]}).lines ?? []) as BudgetLine[];
  if (imported.documents) {
    const isCanonicalCharter = (item: any) => !(typeof item.title === 'string' && /устав/i.test(item.title)) ||
      (item.fileName === 'ustav-spk-khoroshovo-1.pdf' && typeof item.path === 'string' && !!item.path.trim());
    const publishedDocuments = items('documents').filter(isCanonicalCharter);
    content.documents = [...(content.documents ?? []).filter(doc => isCanonicalCharter(doc) && !publishedDocuments.some(item => item.id === doc.id)), ...publishedDocuments] as PublicDocument[];
  }
  if (imported.announcements) announcements.splice(0,announcements.length,...withPaymentAnnouncement(items('announcements') as Announcement[]));
  if (imported.meetings) meetings.splice(0,meetings.length,...items('meetings').map((v:any,i)=>({id:String(v.id??'import-'+i),title:String(v.title??'Собрание'),date:String(v.date??v.body??'Дата не указана')})));
  return { ...data, content, announcements, meetings };
}
function readImportedSections(): Record<string, unknown> {
  try { return JSON.parse(localStorage.getItem(IMPORT_STORAGE_KEY) ?? '{}') as Record<string, unknown>; } catch { return {}; }
}
type LandingApiPayload = {
  landing: Omit<PublicContent, 'infrastructure' | 'budget' | 'targetBudget' | 'accessPoints' | 'messengerLinks'>;
  content?: Record<string, any>;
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
  const serverBotConfig = { bots: Array.isArray((landing as any).messengerBots) ? (landing as any).messengerBots as Array<{id:string;url:string|null;status:string}> : [] };
  const mergeServerBotUrls = (links:MessengerLink[]) => links.flatMap(link => {
    if (link.id === 'max' || link.id === 'whatsapp') {
      const configured = serverBotConfig.bots.find(bot => bot.id === link.id && bot.status === 'configured' && isSafeExternalUrl(bot.url));
      return configured ? [{...link,url:configured.url,note:link.note || 'Адрес получен из серверной конфигурации.'}] : [];
    }
    return [link];
  });
  if (!landing.landing && landing.content && typeof landing.content === 'object') {
    const sections = landing.content as Record<string, any>;
    const dataBase = `${import.meta.env.BASE_URL}data/`;
    const [base, infrastructureFallback, announcementsFallback, accessFallback, messengersFallback, weatherFallbackData] = await Promise.all([
      fetchJson<Omit<PublicContent,'infrastructure'|'budget'|'targetBudget'|'accessPoints'|'messengerLinks'>>(`${dataBase}landing.json`,force),
      fetchJson<InfrastructureItem[]>(`${dataBase}infrastructure.json`,force),
      fetchJson<Announcement[]>(`${dataBase}announcements.json`,force),
      fetchJson<AccessPoint[]>(`${dataBase}access-points.json`,force),
      fetchJson<MessengerLink[]>(`${dataBase}messengers.json`,force),
      fetchJson<{message?:string}>(`${dataBase}weather-fallback.json`,force),
    ]);
    const sectionItems=(key:string,fallback:unknown[])=>Array.isArray(sections[key]?.items)?sections[key].items:fallback;
    const approvedBudgetPeriodIds=(Object.keys(BUDGET_PERIODS) as BudgetPeriodId[]).filter(periodId=>sections.membershipBudget?.periods?.[periodId]?.published===true||sections.targetBudget?.periods?.[periodId]?.published===true);
    const budgetPeriods = Object.fromEntries(approvedBudgetPeriodIds.map(periodId => { const membershipSaved=sections.membershipBudget?.periods?.[periodId]; const targetSaved=sections.targetBudget?.periods?.[periodId]; const membershipLines=Array.isArray(membershipSaved?.lines)?membershipSaved.lines:[]; const targetLines=Array.isArray(targetSaved?.lines)?targetSaved.lines:[]; return [periodId,{membership:membershipSaved??calculateBudgetPeriod(periodId,membershipLines),target:targetSaved??calculateBudgetPeriod(periodId,targetLines)}]; })) as PublicContent['budgetPeriods'];
    const result:LoadedPublicData={
      content:{
        ...base,
        accountingSummaryGirBo:Array.isArray(sections.accountingSummaryGirBo)?sections.accountingSummaryGirBo:base.accountingSummaryGirBo,
        accountingNote:typeof sections.accountingNote==='string'?sections.accountingNote:base.accountingNote,
        infrastructure:sectionItems('infrastructure',infrastructureFallback) as InfrastructureItem[],
        budget:[],
        targetBudget:[],
        budgetPeriods,
        accessPoints:sectionItems('accessPoints',accessFallback) as AccessPoint[],
        messengerLinks:mergeServerBotUrls(sectionItems('messengerLinks',messengersFallback) as MessengerLink[]),
        documents:sectionItems('documents',base.documents??[]) as PublicDocument[],
        localHelpers:sectionItems('localHelpers',base.localHelpers??[]) as LocalHelper[],
      },
      announcements:withPaymentAnnouncement(sectionItems('announcements',announcementsFallback) as Announcement[]),
      meetings:[
        ...normaliseMeetings(Array.isArray(landing.meetings)?landing.meetings:[]),
        ...sectionItems('meetings',[]).map((m:any,i:number)=>({id:String(m.id??'import-'+i),title:String(m.title??'Собрание'),date:String(m.date??m.body??'Дата не указана')})),
      ],
      weather:mapWeatherPayload(landing.weather) ?? await fetchApiWeather(force),
      weatherFallback:weatherFallbackData.message??'',
      updatedAt:new Date().toISOString(),
      plotStats:(landing as any).plotStats??null,
    };
    const merged=applyImportedSections(result,readImportedSections());
    saveCachedData(merged);
    return merged;
  }

  const optional = async <T,>(path: string, fallback: T): Promise<T> => {
    try { return await request<T>(path); } catch { return fallback; }
  };
  const [infrastructure, budgetMembership, budgetTarget, announcements, messengers, accessPoints] = await Promise.all([
    optional('/infrastructure', landing.infrastructure ?? []),
    optional('/budget-membership', landing.budgetMembership ?? []),
    optional('/budget-target', landing.budgetTarget ?? []),
    optional('/announcements', landing.announcements ?? []),
    optional('/messengers', landing.messengers ?? []),
    optional('/access-points', landing.accessPoints ?? []),
  ]);
  // Public meetings are included in GET /api/public/landing. Never call protected GET /api/meetings here.
  const meetings = Array.isArray(landing.meetings) ? landing.meetings : [];
  const weather = mapWeatherPayload(landing.weather) ?? await fetchApiWeather(force);

  if (!landing.landing || !Array.isArray(infrastructure) || !Array.isArray(budgetMembership) ||
      !Array.isArray(budgetTarget) || !Array.isArray(announcements) || !Array.isArray(meetings) ||
      !Array.isArray(messengers) || !Array.isArray(accessPoints)) {
    throw new Error('Ответ API не соответствует контракту публичных данных');
  }
  const budgetPeriods = Object.fromEntries((Object.keys(BUDGET_PERIODS) as BudgetPeriodId[]).map(periodId => [periodId,{membership:calculateBudgetPeriod(periodId,[]),target:calculateBudgetPeriod(periodId,[])}])) as PublicContent['budgetPeriods'];
  const result: LoadedPublicData = {
    content: {
      ...landing.landing,
      infrastructure,
      budget: budgetMembership,
      targetBudget: budgetTarget,
      budgetPeriods,
      accessPoints,
      messengerLinks: mergeServerBotUrls(messengers),
    },
    announcements:withPaymentAnnouncement(announcements),
    meetings: normaliseMeetings(meetings),
    weather,
    weatherFallback: landing.weatherFallback ?? (await fetchJson<{ message?: string }>(`${import.meta.env.BASE_URL}data/weather-fallback.json`, force)).message ?? '',
    updatedAt: new Date().toISOString(),
  };
  const imported = typeof window !== 'undefined' ? readImportedSections() : {};
  const merged = applyImportedSections(result, imported);
  saveCachedData(merged);
  return merged;
}

/**
 * Единая точка загрузки публичных данных.
 * VITE_DATA_SOURCE=api: API-first, затем fallback на public/data/*.json.
 * VITE_DATA_SOURCE=static: только локальные JSON-файлы.
 */
export async function loadPublicData(force = false): Promise<LoadedPublicData> {
  if (!force) {
    const cached = readCachedData();
    // In API mode, a cached empty weather snapshot must not suppress a fresh live request.
    if (cached && (DATA_SOURCE !== 'api' || cached.weather?.status === 'available')) {
      const merged = applyImportedSections(cached, readImportedSections());
      saveCachedData(merged);
      return merged;
    }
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
    Promise.resolve([] as BudgetLine[]),
    Promise.resolve([] as BudgetLine[]),
    fetchJson<Announcement[]>(`${dataBase}announcements.json`, force),
    fetchJson<MeetingData[]>(`${dataBase}meetings.json`, force),
    fetchJson<MessengerLink[]>(`${dataBase}messengers.json`, force),
    fetchJson<AccessPoint[]>(`${dataBase}access-points.json`, force),
    fetchJson<{ message?: string }>(`${dataBase}weather-fallback.json`, force),
  ]);

  const periodPairs = await Promise.all((Object.keys(BUDGET_PERIODS) as BudgetPeriodId[]).map(async periodId => [periodId,{membership:await dataAdapter.getBudgetPeriod('membershipBudget',periodId),target:await dataAdapter.getBudgetPeriod('targetBudget',periodId)}] as const));
  const budgetPeriods = Object.fromEntries(periodPairs) as PublicContent['budgetPeriods'];
  const result: LoadedPublicData = {
    content: { ...landing, infrastructure, budget, targetBudget, budgetPeriods, accessPoints, messengerLinks: messengers.filter(link => link.id !== 'max' && link.id !== 'whatsapp') },
    announcements:withPaymentAnnouncement(announcements),
    meetings: normaliseMeetings(meetings),
    weather: null,
    weatherFallback: weatherFallbackData.message ?? '',
    updatedAt: new Date().toISOString(),
  };
  const merged = applyImportedSections(result, typeof window !== 'undefined' ? readImportedSections() : {});
  saveCachedData(merged);
  return merged;
}

function getPrerenderedData(): LoadedPublicData | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as Window & { __SPK_PUBLIC_INITIAL_DATA__?: LoadedPublicData }).__SPK_PUBLIC_INITIAL_DATA__;
}

export default function PublicLanding({ onLogin, apiEnabled = true, initialData = getPrerenderedData() }: { onLogin: (target?: 'chat'|'forum'|'calls'|'calendar'|'meetings'|'billing'|'contacts') => void; apiEnabled?: boolean; initialData?: LoadedPublicData }) {
  const [contrast, setContrast] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [largeText, setLargeText] = useState(false);
  const [content, setContent] = useState<PublicContent | null>(initialData?.content ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(initialData?.updatedAt ?? null);
  const [announcements, setAnnouncements] = useState<Announcement[]>(withPaymentAnnouncement(initialData?.announcements));
  const [weather, setWeather] = useState<WeatherData | null>(initialData?.weather ?? null);
  const [weatherFallbackText, setWeatherFallbackText] = useState(initialData?.weatherFallback ?? '');
  const [meetings, setMeetings] = useState<PublicMeeting[]>(initialData?.meetings ?? []);
  const [plotStats, setPlotStats] = useState<LoadedPublicData['plotStats']>(initialData?.plotStats ?? null);
  const [budgetMode, setBudgetMode] = useState<'membership' | 'target'>('membership');
  const [budgetPeriodId, setBudgetPeriodId] = useState<BudgetPeriodId>('2026-2027');
  const [budgetQuery, setBudgetQuery] = useState('');
  const [budgetSort, setBudgetSort] = useState<'label' | 'plan'>('label');
  const [selectedPoint, setSelectedPoint] = useState(-1);
  const copyPaymentDetails = async () => {
    const notice = announcements.find(item => item.kind === 'payment-details') ?? PAYMENT_ANNOUNCEMENT;
    const lines = [notice.title,
      ...(notice.paymentDetails ?? PAYMENT_ANNOUNCEMENT.paymentDetails!).map(row => `${row.label}: ${row.value}`),
      notice.paymentNote ?? PAYMENT_ANNOUNCEMENT.paymentNote!,
      ...(notice.paymentPurposes ?? PAYMENT_ANNOUNCEMENT.paymentPurposes!).map((purpose,index) => `${index+1}. ${purpose}`),
      notice.paymentFooter ?? PAYMENT_ANNOUNCEMENT.paymentFooter!];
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
  const [selectedPlan, setSelectedPlan] = useState<'territory'|'topo'>('territory');
  const [documentCategory, setDocumentCategory] = useState('all');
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
    setAnnouncements(withPaymentAnnouncement(data.announcements));
    setMeetings(data.meetings);
    setPlotStats(data.plotStats ?? null);
    // A failed refresh must not erase the last valid live forecast. Static mode may reset it.
    if (data.weather?.status === 'available' || DATA_SOURCE !== 'api') setWeather(data.weather);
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

  useEffect(() => {
    const refreshBudget = () => { void refreshData(true); };
    window.addEventListener('spk-budget-period-changed', refreshBudget);
    return () => window.removeEventListener('spk-budget-period-changed', refreshBudget);
  }, [refreshData]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void refreshData(true); };
    const offCalendar = dataAdapter.subscribe('calendar/events', refresh, DATA_SOURCE === 'api' ? 60_000 : 0);
    const offMeetings = dataAdapter.subscribe('meetings', refresh, DATA_SOURCE === 'api' ? 60_000 : 0);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      offCalendar(); offMeetings();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refreshData]);

  useEffect(() => {
    const sync = (event?: Event) => {
      const detail = (event as CustomEvent<Record<string, unknown>> | undefined)?.detail;
      const imported = detail ?? readImportedSections();
      setContent(current => current ? applyImportedSections({content:current,announcements,meetings,weather,weatherFallback:weatherFallbackText,updatedAt:lastUpdated??new Date().toISOString()}, imported).content : current);
      if (imported.announcements) setAnnouncements(withPaymentAnnouncement((imported.announcements as {items?:Announcement[]}).items ?? []));
      if (imported.meetings) setMeetings(((imported.meetings as {items?:MeetingData[]}).items ?? []).map((m:any,i)=>({id:String(m.id??i),title:String(m.title??'Собрание'),date:String(m.date??m.body??'Дата не указана')})));
    };
    window.addEventListener('spk-imported-data-changed', sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener('spk-imported-data-changed', sync); window.removeEventListener('storage', sync); };
  }, [announcements, meetings, weather, weatherFallbackText, lastUpdated]);

  const publicDocuments = (content?.documents ?? []).filter(doc => doc.isPublic !== false);
  const visibleDocuments = documentCategory === 'all' ? publicDocuments : publicDocuments.filter(doc => (doc.category ?? 'other') === documentCategory);
  const documentCategoryLabels: Record<string, string> = { charter: 'Устав и положения', meetings: 'Собрания и протоколы', finance: 'Сметы и финансы', revision: 'Ревизия', infrastructure: 'Инфраструктура', other: 'Прочее' };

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
  const budgetPublished = savedBudget?.published ?? rawBudgetLines.some(line => typeof line.planRub === 'number' && Number.isFinite(line.planRub));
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

  if (!content) {
    return <main className="public-landing public-loading-page" id="main-content" aria-busy={loading}>
      <div className="public-loading-shell">
        <div className="public-loading-brand"><span className="public-live-dot" /> СПК&nbsp;«ХОРОШОВО-1»</div>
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
    <header className={`public-topbar ${isScrolled ? 'is-scrolled' : ''}`}>
      <a className="public-brand" href="#top" aria-label="СПК ХОРОШОВО-1 — главная">
        <picture><source type="image/webp" srcSet={`${imageBase}logo-khoroshovo-1-256.webp`} /><img className="public-brand-logo" src={`${imageBase}logo-khoroshovo-1.png`} data-fallback-src={`${imageBase}logo-khoroshovo-1.png`} alt="" width="48" height="48" loading="eager" decoding="async" onError={handlePictureImageError} /></picture>
        <span><strong>{content.organization}</strong><small>Официальный портал кооператива</small></span>
      </a>
      <nav className="public-desktop-nav" aria-label="Основная навигация">
        {navItems.map(([href, label]) => <a href={href} key={href}>{label}</a>)}
      </nav>
      <Space wrap>
        <Button icon={<EyeOutlined />} aria-pressed={contrast || largeText} onClick={() => { setContrast(value => !value); setLargeText(value => !value); }}>{contrast ? 'Обычный вид' : 'Крупно и контрастно'}</Button>
        <MoscowClock href="#meetings"/><Button onClick={() => void refreshData(true)} loading={loading}>Обновить данные</Button>
        <Button onClick={()=>onLogin("calls")}>Звонки <ArrowRightOutlined /></Button><Button type="primary" onClick={()=>onLogin()}>Личный кабинет <ArrowRightOutlined /></Button>
      </Space>
    </header>
    {loadError && <div className="public-refresh-error" role="status"><Alert type="warning" showIcon message="Не удалось обновить данные. Показана последняя загруженная версия." description={loadError} /></div>}

    <section className="public-hero" id="top">
      <div className="public-hero-copy">
        <Tag className="public-kicker"><span className="public-live-dot" /> МОСКОВСКАЯ ОБЛАСТЬ · КОЛОМЕНСКИЙ ОКРУГ</Tag>
        <Title level={1} className="public-hero-title">СПК «ХОРОШОВО-1»</Title>
        <Paragraph>Место, где важны земля, природа и люди рядом. Открытая информация о жизни СПК «ХОРОШОВО-1» — для каждого садовода.</Paragraph>
        <Space wrap className="public-hero-actions">
          <Button className="public-cta-primary" type="primary" size="large" onClick={()=>onLogin()}>Войти в кабинет <ArrowRightOutlined /></Button>
          <Button className="public-cta-secondary" size="large" href="#open-info">Узнать о кооперативе</Button>
        </Space>
        <div className="public-location"><EnvironmentOutlined /> {content.location} <a href={`https://yandex.ru/maps/?text=${encodeURIComponent(content.location)}`} target="_blank" rel="noopener noreferrer">Открыть поиск на карте</a></div>
      </div>
      <div className="public-hero-art">
        <img className="public-hero-image" src={`${imageBase}hero-forest.webp`} alt="Природный пейзаж территории Хорошово" width="1600" height="1000" loading="eager" decoding="async" />
        <div className="public-hero-image-shade" />
        <div className="public-art-caption">Хорошово · НАШЕ МЕСТО</div>
      </div>
    </section>

    <section className="public-facts public-reveal" aria-label="О кооперативе в цифрах">
      <div><strong>{content.territoryStats.arrayAreaHa.toLocaleString('ru-RU')} га</strong><span>территория массива</span></div>
      <div><strong>{content.territoryStats.commonLandSqm.toLocaleString('ru-RU')} м²</strong><span>земли общего пользования</span></div>
      <div><strong>{plotStats?.total ?? content.territoryStats.plannedPlots}</strong><span>проектируемых участков</span></div>
      <div><strong>{plotStats?.withRights ?? content.territoryStats.ownedPlots}</strong><span>участков с правообладателями</span></div>
      <div><strong>{plotStats?.withoutRights ?? content.territoryStats.unownedPlots}</strong><span>участков без правообладателей</span></div>
    </section>

    <section className="public-section public-reveal public-demo-section" id="cabinet-access">
      <div className="public-section-heading"><div><Text className="public-eyebrow">СЕРВИСЫ КООПЕРАТИВА</Text><Title level={2}>Личные кабинеты</Title></div><Text type="secondary">Рабочие инструменты для органов управления и садоводов</Text></div>
      <Card className="public-demo-card"><p className="public-demo-intro">Выбери «Личный кабинет», чтобы открыть рабочие разделы: сметы, документы, календарь, обращения, голосование, форум и чат.</p><Button type="primary" size="large" onClick={()=>onLogin()}>Открыть личный кабинет <ArrowRightOutlined /></Button></Card>
    </section>

    <section className="public-section public-reveal" id="open-info">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ЖИЗНЬ КООПЕРАТИВА</Text><Title level={2}>Что происходит</Title></div><Text type="secondary">Публичные сведения и полезные обновления</Text></div>
      <div className="public-open-info-stack">
        <Card className="public-info-card public-legal-details" title={<><SafetyCertificateOutlined /> Сведения о кооперативе · ЕГРЮЛ</>}>
          <div className="public-status-row"><div><strong>САДОВОДЧЕСКИЙ ПОТРЕБИТЕЛЬСКИЙ КООПЕРАТИВ «ХОРОШОВО-1»</strong><p>Полное наименование юридического лица</p></div></div>
          <div className="public-status-row"><div><strong>ИНН 7720352009</strong><p>КПП 772401001 · ОГРН 1167746829579</p></div></div>
          <p className="public-source-note">Для проверки актуального статуса и получения электронной выписки используй официальный сервис ФНС России.</p>
          <a href="https://egrul.nalog.ru/index.html?inn=7720352009" target="_blank" rel="noreferrer">Проверить сведения и получить выписку из ЕГРЮЛ на сайте ФНС</a>
        </Card>        <Card className="public-info-card public-infrastructure-card" title={<><ThunderboltOutlined /> Инфраструктура</>}>
          {content.infrastructure.map(item => <div className="public-status-row" key={item.id}>
            <div><strong>{item.title}</strong><p>{item.detail}</p></div>
            <span className="public-evidence-label">По опубликованным материалам: {item.stateLabel}</span>
          </div>)}
          <p className="public-source-note">Статусы и пояснения приведены по имеющимся документам и обращениям. Это не онлайн-мониторинг оборудования.</p>
          <p className="public-source-note">Онлайн-видео с ворот доступно авторизованным пользователям в личном кабинете.</p>
        </Card>
                  <Card className="public-info-card public-announcements-card" title={<><CalendarOutlined /> Объявления</>}>
            {announcements.length ? announcements.map((item, index) => item.kind === 'payment-details' ? <article className="public-announcement public-announcement-payment" key={item.id ?? index}>
              <strong className="public-payment-title">{item.title}</strong><p>{item.intro ?? item.body}</p>
              <div className="public-payment-table-wrap" role="region" aria-label="Банковские реквизиты" tabIndex={0}>
                <table className="public-payment-table"><thead><tr><th scope="col">Реквизит</th><th scope="col">Значение</th></tr></thead>
                  <tbody>{(item.paymentDetails ?? PAYMENT_ANNOUNCEMENT.paymentDetails ?? []).map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.value}</td></tr>)}</tbody>
                </table>
              </div>
              <p>{item.paymentNote ?? PAYMENT_ANNOUNCEMENT.paymentNote}</p>
              <ol>{(item.paymentPurposes ?? PAYMENT_ANNOUNCEMENT.paymentPurposes ?? []).map(purpose => <li key={purpose}>{purpose}</li>)}</ol>
              <p>{item.paymentFooter ?? PAYMENT_ANNOUNCEMENT.paymentFooter}</p>
              <Button type="primary" onClick={() => void copyPaymentDetails()}>Скопировать реквизиты</Button>
            </article> : <article className="public-announcement" key={item.id ?? index}><strong>{item.title}</strong><p>{item.body}</p>{item.publishedAt && <small>{item.publishedAt}</small>}</article>) : <p className="public-empty-state">Здесь будут появляться объявления правления и важные новости кооператива.</p>}
          </Card>
      </div>
    </section>

    <section className="public-section public-budget-section public-reveal" id="budget">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ФИНАНСОВАЯ ОТКРЫТОСТЬ</Text><Title level={2}>Сметы и отчётность</Title></div>{budgetLines.length ? <Tag color="cyan">По опубликованному документу</Tag> : <Tag>Нет опубликованной сметы</Tag>}</div>
      <Card className="public-budget-card">
        {publishedBudgetPeriods.length>0&&<div className="budget-period-switch"><label htmlFor="budget-period">Период утверждённой сметы</label><select id="budget-period" value={activeBudgetPeriodId} onChange={event=>setBudgetPeriodId(event.target.value as typeof budgetPeriodId)}>{publishedBudgetPeriods.map(period=><option key={period.id} value={period.id}>{period.label}</option>)}</select></div>}
        {budgetLines.length ? <Alert type="success" showIcon message="Показатели рассчитаны по опубликованному документу выбранного периода." /> : <div className="budget-empty-state" role="status"><FileSearchOutlined className="budget-empty-state-icon" /><div><Title level={4}>Смета за этот период пока не опубликована</Title><Text>Проверенные строки появятся здесь после загрузки и публикации документа.</Text></div><Button type="primary" href="#contacts" icon={<ArrowRightOutlined />}>Уточнить у правления</Button></div>}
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

    <section className="public-section public-reveal" id="charter">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ПРАВИЛА КООПЕРАТИВА</Text><Title level={2}>Что важно знать по Уставу</Title></div><Text type="secondary">Сведения сверяются с действующей редакцией Устава и решениями Общего собрания</Text></div>
      <Card className="public-info-card" title="Действующий Устав СПК «Хорошово-1»">
        <Paragraph>Компетенция Общего собрания, Правления, председателя и ревизионного органа, порядок членства, принятия решений и финансовой отчётности определяются действующим Уставом, применимым законодательством и последующими решениями Общего собрания.</Paragraph>
        <Paragraph>Подробная памятка с точными пунктами будет опубликована после сверки PDF с зарегистрированной редакцией, реквизитами её утверждения и последующими решениями. До завершения сверки сайт не приводит непроверенные номера пунктов, сроки и трактовки полномочий.</Paragraph>
        <Paragraph><a href="https://github.com/Inna7777777777/spk-khoroshovo-1/blob/main/docs/legal/ustav-spk-khoroshovo-1.pdf" target="_blank" rel="noopener noreferrer">Открыть полный текст действующего Устава (PDF) <ArrowRightOutlined /></a></Paragraph>
      </Card>
      <Alert type="info" showIcon message="Важное уточнение" description="Эта страница не заменяет Устав. При расхождении краткой информации и действующего Устава/решений Общего собрания применяются надлежащим образом утверждённые документы и закон." style={{marginTop:16}} />
    </section>

    <section className="public-section public-reveal" id="meetings">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОБЩИЕ РЕШЕНИЯ</Text><Title level={2}>Собрания и заседания</Title></div></div>
      <Card className="public-info-card">
        <div className="public-upcoming-meetings">
          <Space wrap style={{justifyContent:"space-between",width:"100%"}}><strong>Ближайшие собрания</strong><Button size="small" onClick={()=>void refreshData(true)}>Обновить · {lastUpdated?formatUpdatedTime(lastUpdated):"—"}</Button></Space>
          {upcomingMeetings.length ? upcomingMeetings.map(item => <article className="public-meeting" key={item.id}>
            <CalendarOutlined /><div><button type="button" className="public-event-title" onClick={()=>setSelectedPublicEvent({id:item.id,title:item.title,date:item.date,category:"Собрание",description:item.detail??"Информация о собрании доступна в личном кабинете.",target:"meetings"})}>{item.title}</button><span>{item.date}</span></div>
          </article>) : <p className="public-empty-state">Ближайшие даты собраний пока не опубликованы.</p>}
        </div>
        <div className="public-calendar-featured public-calendar-featured-wide"><div className="public-calendar-featured-label"><CalendarOutlined /> Календарь собраний и событий · месяц целиком</div><PublicCalendarRadio events={publicCalendarItems} onLogin={()=>onLogin()} weather={<Card id="weather" className="public-weather-card public-bento-card" title={<><WifiOutlined /> Погода в Хорошово</>}>
  {weather?.status === 'available' && weather.current ? <>
    <div className="public-weather-main"><strong>{weather.current.temperatureC}°</strong><span>Текущая температура</span></div>
    <div className="public-weather-stats"><span>Ветер <b>{weather.current.windSpeedKmh} км/ч</b></span><span>Осадки <b>{weather.current.precipitationMm} мм</b></span></div>
    <Space wrap>{weather.flags?.frost && <Tag color="cyan">Заморозки</Tag>}{weather.flags?.strongWind && <Tag color="gold">Сильный ветер</Tag>}{weather.flags?.snowfall && <Tag color="cyan">Снег</Tag>}{weather.flags?.rain && <Tag color="cyan">Дождь</Tag>}</Space>
    {weather.daily?.length ? <div className="public-weather-forecast" aria-label="Прогноз на ближайшие дни">{weather.daily.slice(0,7).map(day=><div key={day.date}><strong>{new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short'}).format(new Date(day.date+'T12:00:00'))}</strong><span>{Math.round(day.minC)}…{Math.round(day.maxC)}°</span><small>Осадки {day.precipitationMm} мм · ветер {Math.round(day.maxWindKmh)} км/ч</small></div>)}</div> : null}
    {weather.sourceAvailable===false&&<Text type="secondary">Показаны последние доступные данные.</Text>}
  </> : <div className="public-weather-fallback"><strong>{weatherFallbackText || 'Данные погоды временно недоступны'}</strong></div>}
  <p className="public-source-note">Источник: Open-Meteo · обновлено: {weather?.fetchedAt ? new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(weather.fetchedAt))+' (МСК)' : 'время обновления недоступно'}</p>
</Card>} /></div>
        <div className="public-meetings">{publicCalendarItems.map(item => <article className="public-meeting" key={item.id}><CalendarOutlined /><div><button type="button" className="public-event-title" onClick={()=>setSelectedPublicEvent(item)}>{item.title}</button><span>{item.date}{" · "}{item.category}</span></div></article>)}</div>
        <p className="public-source-note">В списке могут отображаться как опубликованные сведения, так и действующие регламентные положения. Проект протокола не означает, что документ подписан.</p>
        {apiEnabled && <Button type="link" onClick={()=>onLogin()}>Документы и решения в кабинете <ArrowRightOutlined /></Button>}
      </Card>
    </section>

    <section className="public-section public-reveal public-documents-section" id="public-documents">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОТКРЫТЫЕ МАТЕРИАЛЫ</Text><Title level={2}>Публичные документы</Title></div></div>
      <Card className="public-info-card"><Space wrap style={{marginBottom:16}}><Button type={documentCategory==='all'?'primary':'default'} onClick={()=>setDocumentCategory('all')}>Все</Button>{[...new Set(publicDocuments.map(doc=>doc.category??'other'))].map(category=><Button key={category} type={documentCategory===category?'primary':'default'} onClick={()=>setDocumentCategory(category)}>{documentCategoryLabels[category]??category}</Button>)}</Space>{visibleDocuments.length ? visibleDocuments.map(doc => <div className="public-document-row" key={doc.id}><div><strong>{doc.path?<a href={publicAssetUrl(doc.path)} target="_blank" rel="noopener noreferrer">{doc.title}</a>:doc.title}</strong><small>{doc.fileName}{doc.sizeLabel ? ` · ${doc.sizeLabel}` : ''}{doc.uploadedAt ? ` · Загружен ${new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'}).format(new Date(doc.uploadedAt))}` : ''}</small>{doc.showTextPreview && doc.extractedText && <details style={{marginTop:8}}><summary>Читать текст документа</summary><div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',padding:12}}>{doc.extractedText}</div></details>}</div>{doc.path && <a href={publicAssetUrl(doc.path)} target="_blank" rel="noopener noreferrer">Открыть / скачать <ArrowRightOutlined /></a>}</div>) : <p className="public-empty-state">Публичные документы пока не опубликованы.</p>}</Card>
    </section>\n\n    <section className="public-section public-reveal" id="territory">
      <div className="public-section-heading"><div><Text className="public-eyebrow">НАША ТЕРРИТОРИЯ</Text><Title level={2}>Ключевые точки</Title></div><Text type="secondary">План территории и точки доступа</Text></div>
      <Card className="territory-map-card">
        <div className="territory-plan-preview">
          <button type="button" className="territory-plan-image-button" onClick={() => { setSelectedPlan('territory'); setTerritoryPlanOpen(true); }} aria-label="Увеличить план территории">
            <picture><source type="image/webp" srcSet={`${publicAssetUrl('images/territory-plan-800.webp')} 800w, ${publicAssetUrl('images/territory-plan.webp')} 1045w`} sizes="(max-width: 800px) 100vw, 70vw" /><img src={publicAssetUrl('images/territory-plan.png')} data-fallback-src={publicAssetUrl('images/territory-plan.png')} alt="План территории СПК ХОРОШОВО-1" width="1045" height="1280" loading="lazy" decoding="async" onError={handlePictureImageError} /></picture><div className="territory-plan-markers" aria-label="Маркеры точек доступа">{content.accessPoints.map((point, index) => <span key={point.id} role="button" tabIndex={0} onClick={event => { event.stopPropagation(); setSelectedPoint(index); }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setSelectedPoint(index); } }} className={`territory-plan-marker ${selectedPoint === index ? 'is-active' : ''}`} style={{ left: `${point.xPercent ?? 50}%`, top: `${point.yPercent ?? 50}%` }} aria-label={`Выбрать точку ${index + 1}: ${point.name}`} aria-pressed={selectedPoint === index}>{index + 1}</span>)}</div><span>Открыть крупнее</span>
          </button>
          <div className="territory-map-details">{content.accessPoints.map((point, index) => <button type="button"
            className={`territory-point ${selectedPoint === index ? 'is-active' : ''}`} key={point.id}
            onClick={() => { setSelectedPoint(index); setSelectedPlan('territory'); setTerritoryPlanOpen(true); }} aria-pressed={selectedPoint === index}>
            <span className="territory-point-number">{index + 1}</span><span><strong>{point.name}</strong> — {point.detail}</span>
          </button>)}</div>
        </div>
        <details className="topo-plan-details"><summary>Инженерная схема и отметки рельефа</summary>
          <button type="button" className="territory-plan-image-button" onClick={() => { setSelectedPlan('topo'); setTerritoryPlanOpen(true); }} aria-label="Увеличить инженерную схему"><picture><source type="image/webp" srcSet={`${publicAssetUrl('images/topo-plan-800.webp')} 800w, ${publicAssetUrl('images/topo-plan.webp')} 1600w`} sizes="(max-width: 800px) 100vw, 70vw" /><img src={publicAssetUrl('images/topo-plan.png')} data-fallback-src={publicAssetUrl('images/topo-plan.png')} alt="Инженерная схема территории и отметки рельефа" width="1600" height="1130" loading="lazy" decoding="async" onError={handlePictureImageError} /></picture><span>Открыть крупнее</span></button></details>
        <div className="public-osm-territory" id="territory-osm-map">
          <iframe title={`Точка доступа: ${activeAccessPoint?.name ?? 'массив СПК ХОРОШОВО-1'}`} loading="lazy" src={osmEmbed} />
          <div className="territory-map-location-pill"><strong>{mapLabel}</strong><span>{mapLat.toFixed(6)}, {mapLon.toFixed(6)}</span>{(activeAccessPoint?.approximate || !activeAccessPoint) && <small>{activeAccessPoint?.coordinateNote ?? 'Координаты центра массива ориентировочные; точный полигон и геодезическая привязка не подтверждены.'}</small>}</div>
          <div className="territory-map-external-links"><a href={osmPointUrl} target="_blank" rel="noopener noreferrer">Открыть метку СПК «ХОРОШОВО-1» на OpenStreetMap</a><a href={yandexPointUrl} target="_blank" rel="noopener noreferrer">Открыть на Яндекс Картах</a></div>
          {!hasAccessPointCoordinates && apiEnabled && <Button type="link" onClick={() => onLogin()}>Настроить точку доступа</Button>}
        </div>
      </Card>
      <figure className="public-nature-panel"><Text className="public-eyebrow">ПЕЙЗАЖИ И ВПЕЧАТЛЕНИЯ</Text><Title level={3}>Природа и настроение</Title>
        <picture><source type="image/webp" srcSet={`${publicAssetUrl('images/Cartina-800.webp')} 800w, ${publicAssetUrl('images/Cartina.webp')} 1163w`} sizes="(max-width: 800px) 100vw, 70vw" /><img className="public-nature-image" src={publicAssetUrl('images/Cartina.png')} data-fallback-src={publicAssetUrl('images/Cartina.png')} alt="Художественный пейзаж: река и деревянный мостик" width="1163" height="729" loading="lazy" decoding="async" onError={handlePictureImageError} /></picture>
        <figcaption>Художественный пейзаж: река и деревянный мостик (художник Екатерина Нуждина)</figcaption>
      </figure>
      <Modal open={territoryPlanOpen} onCancel={() => setTerritoryPlanOpen(false)} footer={null} title={selectedPlan==='topo'?"Инженерная схема территории":"План территории СПК «ХОРОШОВО-1»"} width="min(1100px, 96vw)">
        <div className="territory-plan-modal-wrap"><picture><source type="image/webp" srcSet={publicAssetUrl(selectedPlan==='topo'?'images/topo-plan.webp':'images/territory-plan.webp')} /><img className="territory-plan-modal-image" src={publicAssetUrl(selectedPlan==='topo'?'images/topo-plan.png':'images/territory-plan.png')} data-fallback-src={publicAssetUrl(selectedPlan==='topo'?'images/topo-plan.png':'images/territory-plan.png')} alt={selectedPlan==='topo'?"Увеличенная инженерная схема":"Увеличенный план территории"} width="1600" height="1100" loading="lazy" decoding="async" onError={handlePictureImageError} /></picture>{selectedPlan==='territory' && <div className="territory-plan-markers territory-plan-markers-modal" aria-label="Маркеры точек доступа">{content.accessPoints.map((point,index)=><span key={point.id} role="button" tabIndex={0} onClick={() => setSelectedPoint(index)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedPoint(index); } }} className={`territory-plan-marker ${selectedPoint===index?'is-active':''}`} style={{left:`${point.xPercent ?? 50}%`,top:`${point.yPercent ?? 50}%`}} aria-label={`Выбрать точку ${index+1}: ${point.name}`} aria-pressed={selectedPoint===index}>{index+1}</span>)}</div>}</div>
        <p>{activeAccessPoint?.name ?? 'Расположение массива'}: {mapLat.toFixed(6)}, {mapLon.toFixed(6)}. <a href={osmPointUrl} target="_blank" rel="noopener noreferrer">Открыть на OpenStreetMap</a></p>
      </Modal>
    </section>

    <PublicCommunity onLogin={onLogin} />

    <section className="public-help public-reveal" id="help">
      <div><Text className="public-eyebrow">СОСЕДСКАЯ ПОМОЩЬ</Text>
        <picture><source type="image/webp" srcSet={`${publicAssetUrl('images/meadow-bright-480.webp')} 480w, ${publicAssetUrl('images/meadow-bright-800.webp')} 800w`} sizes="(max-width: 480px) 100vw, 50vw" /><img className="public-help-meadow-image" src={publicAssetUrl('images/meadow-bright.png')} data-fallback-src={publicAssetUrl('images/meadow-bright.png')} alt="Зелёный луг и деревья" width="1200" height="525" loading="lazy" decoding="async" onError={handlePictureImageError} /></picture>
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

    <nav className="public-mobile-nav" aria-label="Быстрая навигация">
      <a href="#top"><span>⌂</span>Главная</a><a href="#open-info"><span>◈</span>Новости</a><a href="#budget"><span>₽</span>Сметы</a>
      <a href="#meetings"><span>▦</span>Собрания</a><a href="#territory"><span>⌖</span>План</a><a href="#contacts"><span>☎</span>Контакты</a>
    </nav>
    <section className="public-section public-reveal" id="contacts">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОФИЦИАЛЬНЫЕ КАНАЛЫ</Text><Title level={2}>Контакты СПК «ХОРОШОВО-1»</Title></div></div>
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
