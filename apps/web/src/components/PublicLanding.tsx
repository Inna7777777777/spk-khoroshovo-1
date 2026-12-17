import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Modal, Progress, Row, Segmented, Skeleton, Space, Tag, Typography } from 'antd';
import { BUDGET_PERIODS, calculateBudgetPeriod, dataAdapter, type BudgetPeriod, type BudgetPeriodId } from '../lib/dataAdapter';
import PublicCalendarRadio from './PublicCalendarRadio';
import {
  ArrowRightOutlined, CalendarOutlined, EnvironmentOutlined,
  EyeOutlined, SafetyCertificateOutlined, ThunderboltOutlined, WifiOutlined,
} from '@ant-design/icons';

const { Title, Text, Paragraph } = Typography;
type NetworkStatus = 'ok' | 'seasonal' | 'warning' | 'pending';
type WeatherData = {
  current: { temperatureC: number; windSpeedKmh: number; precipitationMm: number };
  daily?: Array<{date:string;minC:number;maxC:number;precipitationMm:number;snowfallCm:number;maxWindKmh:number;weatherCode?:number}>;
  sourceAvailable?: boolean;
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
  announcements: Announcement[];
  meetings: PublicMeeting[];
  weather: WeatherData | null;
  weatherFallback: string;
  updatedAt: string;
};
const DATA_SOURCE = import.meta.env.VITE_DATA_SOURCE === 'api' ? 'api' : 'static';
const API_BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const CACHE_KEY = `spk-public-data:v2:${DATA_SOURCE}:${API_BASE_URL}:${import.meta.env.BASE_URL}`;
const CACHE_TTL_MS = 5 * 60 * 1000;
const statusColors: Record<NetworkStatus, string> = { ok: 'green', seasonal: 'blue', warning: 'orange', pending: 'gold' };
const formatRub = (value: number | null) => value===null?'—':value.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });
const isSafeExternalUrl = (value: string | null | undefined): value is string => { if (!value) return false; try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; } };

function MessengerGlyph({id}:{id:string}){const color=id==='telegram'?'#229ED9':id==='vk'?'#0077FF':id==='whatsapp'?'#25D366':'#2b5cff';return <svg className="messenger-icon" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill={color}/>{id==='telegram'?<path d="M7 15l17-7-4 17-5-5-3 3v-5z" fill="#fff"/>:id==='vk'?<text x="16" y="21" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff">VK</text>:id==='whatsapp'?<path d="M10 8c-3 3 3 13 9 15l4-4-4-3-2 2c-2-1-4-3-5-5l2-2-4-3z" fill="#fff"/>:<path d="M8 16l16-7-4 16-5-5-4 2 1-5z" fill="#fff"/>}</svg>;}
const publicAssetUrl = (path: string) => `${import.meta.env.BASE_URL}${path.startsWith('/') ? path.slice(1) : path}`;
const formatUpdatedTime = (value: string) => new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }).format(new Date(value));
const navItems = [
  ['#open-info', 'Новости'], ['#weather', 'Погода'], ['#budget', 'Сметы'], ['#meetings', 'Собрания'],
  ['#territory', 'Территория'], ['#help', 'Помощь'], ['#contacts', 'Контакты'],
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
  const announcements = [...data.announcements];
  const meetings = [...data.meetings];
  const items = (key:string): any[] => {
    const section = imported[key] as { items?: any[] } | undefined;
    return Array.isArray(section?.items) ? section!.items! : [];
  };
  if (imported.infrastructure) content.infrastructure = items('infrastructure') as InfrastructureItem[];
  if (imported.accessPoints) content.accessPoints = items('accessPoints') as AccessPoint[];
  if (imported.membershipBudget) content.budget = ((imported.membershipBudget as {lines?:BudgetLine[]}).lines ?? []) as BudgetLine[];
  if (imported.targetBudget) content.targetBudget = ((imported.targetBudget as {lines?:BudgetLine[]}).lines ?? []) as BudgetLine[];
  if (imported.documents) content.documents = [...(content.documents ?? []).filter(d=>!items('documents').some(x=>x.id===d.id)), ...items('documents')] as PublicDocument[];
  if (imported.announcements) announcements.splice(0,announcements.length,...items('announcements').map((v:any,i)=>({id:String(v.id??'import-'+i),title:String(v.title??'Объявление'),body:String(v.body??''),publishedAt:v.publishedAt})));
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
  const mergeServerBotUrls = (links:MessengerLink[]) => links.map(link => {
    const configured = serverBotConfig.bots.find(bot => bot.id === link.id && bot.status === 'configured' && isSafeExternalUrl(bot.url));
    return configured ? {...link,url:configured.url,note:link.note || 'Адрес получен из серверной конфигурации.'} : link;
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
    const budgetPeriods = Object.fromEntries((Object.keys(BUDGET_PERIODS) as BudgetPeriodId[]).map(periodId => { const membershipSaved=sections.membershipBudget?.periods?.[periodId]; const targetSaved=sections.targetBudget?.periods?.[periodId]; const membershipLines=Array.isArray(membershipSaved?.lines)?membershipSaved.lines:[]; const targetLines=Array.isArray(targetSaved?.lines)?targetSaved.lines:[]; return [periodId,{membership:membershipSaved??calculateBudgetPeriod(periodId,membershipLines),target:targetSaved??calculateBudgetPeriod(periodId,targetLines)}]; })) as PublicContent['budgetPeriods'];
    const result:LoadedPublicData={
      content:{
        ...base,
        infrastructure:sectionItems('infrastructure',infrastructureFallback) as InfrastructureItem[],
        budget:[],
        targetBudget:[],
        budgetPeriods,
        accessPoints:sectionItems('accessPoints',accessFallback) as AccessPoint[],
        messengerLinks:mergeServerBotUrls(sectionItems('messengerLinks',messengersFallback) as MessengerLink[]),
        documents:sectionItems('documents',base.documents??[]) as PublicDocument[],
      },
      announcements:sectionItems('announcements',announcementsFallback) as Announcement[],
      meetings:[
        ...normaliseMeetings(Array.isArray(landing.meetings)?landing.meetings:[]),
        ...sectionItems('meetings',[]).map((m:any,i:number)=>({id:String(m.id??'import-'+i),title:String(m.title??'Собрание'),date:String(m.date??m.body??'Дата не указана')})),
      ],
      weather:landing.weather??await fetchJson<WeatherData>(API_BASE_URL ? `${API_BASE_URL}/weather` : '/api/weather',force).catch(()=>null),
      weatherFallback:weatherFallbackData.message??'',
      updatedAt:new Date().toISOString(),
    };
    const merged=applyImportedSections(result,readImportedSections());
    saveCachedData(merged);
    return merged;
  }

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
    fetchJson<WeatherData>(API_BASE_URL ? `${API_BASE_URL}/weather` : '/api/weather',force).catch(()=>landing.weather??null),
  ]);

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
    announcements,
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
    if (cached) { const merged = applyImportedSections(cached, readImportedSections()); saveCachedData(merged); return merged; }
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
    content: { ...landing, infrastructure, budget, targetBudget, budgetPeriods, accessPoints, messengerLinks: messengers },
    announcements,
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
  const [budgetPeriodId, setBudgetPeriodId] = useState<'2024-2025' | '2025-2026' | '2026-2027'>('2025-2026');
  const [budgetQuery, setBudgetQuery] = useState('');
  const [budgetSort, setBudgetSort] = useState<'label' | 'plan'>('label');
  const [selectedPoint, setSelectedPoint] = useState(0);
  const [territoryPlanOpen, setTerritoryPlanOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<'territory'|'topo'>('territory');
  const [documentCategory, setDocumentCategory] = useState('all');
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [selectedPublicEvent, setSelectedPublicEvent] = useState<{id:string;title:string;date:string;category:string;description:string;target:'calendar'|'meetings'|'billing'|'contacts'}|null>(null);
  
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

  useEffect(() => {
    if (DATA_SOURCE !== 'static') return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      latitude: '55.1417', longitude: '38.8144',
      current: 'temperature_2m,wind_speed_10m,precipitation,snowfall',
      daily: 'temperature_2m_min,temperature_2m_max,precipitation_sum,snowfall_sum,wind_speed_10m_max,weather_code',
      forecast_days: '7', timezone: 'Europe/Moscow', wind_speed_unit: 'kmh',
    });
    fetch('https://api.open-meteo.com/v1/forecast?' + params.toString(), {signal:controller.signal,headers:{Accept:'application/json'}})
      .then(response => { if (!response.ok) throw new Error('WEATHER_UNAVAILABLE'); return response.json(); })
      .then(raw => {
        const current = raw.current ?? {};
        const daily = raw.daily ?? {};
        const dates: string[] = daily.time ?? [];
        const values = (key:string) => Array.isArray(daily[key]) ? daily[key] as number[] : [];
        const forecast = dates.map((date,index)=>({date,minC:values('temperature_2m_min')[index]??0,maxC:values('temperature_2m_max')[index]??0,precipitationMm:values('precipitation_sum')[index]??0,snowfallCm:values('snowfall_sum')[index]??0,maxWindKmh:values('wind_speed_10m_max')[index]??0,weatherCode:values('weather_code')[index]??0}));
        setWeather({current:{temperatureC:Number(current.temperature_2m??0),windSpeedKmh:Number(current.wind_speed_10m??0),precipitationMm:Number(current.precipitation??0)},daily:forecast,sourceAvailable:true,flags:{frost:Number(current.temperature_2m??0)<=0||forecast.some(x=>x.minC<=0),strongWind:Number(current.wind_speed_10m??0)>=40||forecast.some(x=>x.maxWindKmh>=40),snowfall:Number(current.snowfall??0)>0||forecast.some(x=>x.snowfallCm>0),rain:Number(current.precipitation??0)>0||forecast.some(x=>x.precipitationMm>0)}});
      }).catch(()=>setWeather(current=>current?{...current,sourceAvailable:false}:null));
    return () => controller.abort();
  }, []);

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
      if (imported.announcements) setAnnouncements(((imported.announcements as {items?:Announcement[]}).items ?? []));
      if (imported.meetings) setMeetings(((imported.meetings as {items?:MeetingData[]}).items ?? []).map((m:any,i)=>({id:String(m.id??i),title:String(m.title??'Собрание'),date:String(m.date??m.body??'Дата не указана')})));
    };
    window.addEventListener('spk-imported-data-changed', sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener('spk-imported-data-changed', sync); window.removeEventListener('storage', sync); };
  }, [announcements, meetings, weather, weatherFallbackText, lastUpdated]);

  const publicDocuments = (content?.documents ?? []).filter(doc => doc.isPublic !== false);
  const visibleDocuments = documentCategory === 'all' ? publicDocuments : publicDocuments.filter(doc => (doc.category ?? 'other') === documentCategory);
  const documentCategoryLabels: Record<string, string> = { charter: 'Устав и положения', meetings: 'Собрания и протоколы', finance: 'Сметы и финансы', revision: 'Ревизия', infrastructure: 'Инфраструктура', other: 'Прочее' };

  const budgetPeriods = [
    { id: '2024-2025' as const, label: '2024–2025 гг.' },
    { id: '2025-2026' as const, label: '2025–2026 гг.' },
    { id: '2026-2027' as const, label: '01.08.2026–31.12.2027' },
  ];
  const activeBudgetPeriod = budgetPeriods.find(period => period.id === budgetPeriodId)!;
  const savedBudgetPeriod = content?.budgetPeriods?.[budgetPeriodId];
  const budgetLines = (budgetMode === 'membership' ? savedBudgetPeriod?.membership?.lines : savedBudgetPeriod?.target?.lines) ?? [];
  const displayedBudgetLines = useMemo(() => budgetLines.filter(item => (item.label + ' ' + (item.note ?? '')).toLocaleLowerCase('ru-RU').includes(budgetQuery.trim().toLocaleLowerCase('ru-RU'))).sort((a,b) => budgetSort === 'label' ? a.label.localeCompare(b.label,'ru') : (b.planRub ?? -1) - (a.planRub ?? -1)), [budgetLines,budgetQuery,budgetSort]);
  const budgetPeriodTotal = budgetLines.length ? budgetLines.reduce((sum,line)=>sum+(Number(line.planRub)||0),0) : null;
  const budgetYearTotal = budgetPeriodTotal === null ? null : budgetPeriodId === '2026-2027' ? budgetPeriodTotal * 12 / 17 : budgetPeriodTotal;
  const exportBudget = (format: 'csv' | 'json') => {
    const title = budgetMode === 'membership' ? 'Смета по членским взносам' : 'Смета по целевым взносам';
    const payload = { title, periodId: budgetPeriodId, period: activeBudgetPeriod.label, exportedAt: new Date().toISOString(), lines: displayedBudgetLines };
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
  const publicCalendarItems = useMemo(() => {
    const seasonal = [
      {id:'public-snow-retention',title:'Снегозадержание',date:'15 января 2027',category:'Сезонные работы',description:'Проверить снегозадерживающие щиты, крепления и распределение снега; убедиться, что снег не перекрывает водоотводы, проезды и доступ к общему имуществу.',target:'calendar' as const},
      {id:'public-winter-pruning',title:'Зимняя обрезка',date:'15 февраля 2027',category:'Сезонные работы',description:'Санитарная обрезка сухих и повреждённых ветвей с соблюдением требований безопасности и сезонных ограничений.',target:'calendar' as const},
      {id:'public-tko',title:'Вывоз ТКО — зимний график',date:'По сезонному графику',category:'ТКО',description:'Зимний график вывоза: по понедельникам. Актуальное время и возможные изменения уточняются у регионального оператора.',target:'contacts' as const},
    ];
    const now = new Date(); const due = new Date(now.getFullYear(), now.getMonth() + (now.getDate() > 10 ? 1 : 0), 10);
    const dues = {id:'public-dues',title:'Срок оплаты взносов',date:due.toLocaleDateString('ru-RU'),category:'Платежи',description:'Срок оплаты членского взноса — не позднее 10-го числа следующего месяца в соответствии с п. 6.3 Устава.',target:'billing' as const};
    const meetingsList = upcomingMeetings.map(item=>({id:'meeting-'+item.id,title:item.title,date:item.date,category:'Собрание',description:item.detail??'Информация о повестке и документах доступна в личном кабинете.',target:'meetings' as const}));
    return [...meetingsList,...seasonal,dues];
  }, [upcomingMeetings]);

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
    <header className="public-topbar">
      <a className="public-brand" href="#top" aria-label="СПК ХОРОШОВО-1 — главная">
        <img className="public-brand-logo" src={`${imageBase}logo-khoroshovo-1.png`} alt="" />
        <span><strong>{content.organization}</strong><small>Официальный портал кооператива</small></span>
      </a>
      <nav className="public-desktop-nav" aria-label="Основная навигация">
        {navItems.map(([href, label]) => <a href={href} key={href}>{label}</a>)}
      </nav>
      <Space wrap>
        <Button icon={<EyeOutlined />} aria-pressed={contrast || largeText} onClick={() => { setContrast(value => !value); setLargeText(value => !value); }}>{contrast ? 'Обычный вид' : 'Крупно и контрастно'}</Button>
        <Button onClick={() => void refreshData(true)} loading={loading}>Обновить данные</Button>
        <Button onClick={()=>onLogin("calls")}>Звонки <ArrowRightOutlined /></Button><Button type="primary" onClick={()=>onLogin()}>Личный кабинет <ArrowRightOutlined /></Button>
      </Space>
    </header>
    {loadError && <div className="public-refresh-error" role="status"><Alert type="warning" showIcon message="Не удалось обновить данные. Показана последняя загруженная версия." description={loadError} /></div>}

    <section className="public-hero" id="top">
      <div className="public-hero-copy">
        <Tag className="public-kicker"><span className="public-live-dot" /> МОСКОВСКАЯ ОБЛАСТЬ · КОЛОМЕНСКИЙ ОКРУГ</Tag>
        <Title level={1} className="public-hero-title">СПК&nbsp;<span className="hero-title-last">«ХОРОШОВО-1»</span></Title>
        <Paragraph>Место, где важны земля, природа и люди рядом. Открытая информация о жизни СПК «ХОРОШОВО-1» — для каждого садовода.</Paragraph>
        <Space wrap className="public-hero-actions">
          <Button className="public-cta-primary" type="primary" size="large" onClick={()=>onLogin()}>Войти в кабинет <ArrowRightOutlined /></Button>
          <Button size="large" href="#open-info">Узнать о кооперативе</Button>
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
      <div><strong>{content.territoryStats.plannedPlots}</strong><span>проектируемых участков</span></div>
      <div><strong>{content.territoryStats.ownedPlots}</strong><span>участков с правообладателями</span></div>
      <div><strong>{content.territoryStats.unownedPlots}</strong><span>участков без правообладателей</span></div>
    </section>

    <section className="public-section public-reveal public-demo-section" id="cabinet-access">
      <div className="public-section-heading"><div><Text className="public-eyebrow">СЕРВИСЫ КООПЕРАТИВА</Text><Title level={2}>Личные кабинеты</Title></div><Text type="secondary">Рабочие инструменты для органов управления и садоводов</Text></div>
      <Card className="public-demo-card"><p className="public-demo-intro">Выбери «Личный кабинет», чтобы открыть рабочие разделы: сметы, документы, календарь, обращения, голосование, форум и чат.</p><Button type="primary" size="large" onClick={()=>onLogin()}>Открыть личный кабинет <ArrowRightOutlined /></Button></Card>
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
          <Card id="weather" className="public-weather-card public-bento-card" title={<><WifiOutlined /> Погода в Хорошово</>}>
            {weather ? <>
              <div className="public-weather-main"><strong>{weather.current.temperatureC}°</strong><span>Текущая температура</span></div>
              <div className="public-weather-stats"><span>Ветер <b>{weather.current.windSpeedKmh} км/ч</b></span><span>Осадки <b>{weather.current.precipitationMm} мм</b></span></div>
              <Space wrap>{weather.flags?.frost && <Tag color="blue">Заморозки</Tag>}{weather.flags?.strongWind && <Tag color="orange">Сильный ветер</Tag>}{weather.flags?.snowfall && <Tag color="blue">Снег</Tag>}{weather.flags?.rain && <Tag color="cyan">Дождь</Tag>}</Space>
              {weather.daily?.length ? <div className="public-weather-forecast" aria-label="Прогноз на ближайшие дни">{weather.daily.slice(0,7).map(day=><div key={day.date}><strong>{new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short'}).format(new Date(day.date+'T12:00:00'))}</strong><span>{Math.round(day.minC)}…{Math.round(day.maxC)}°</span><small>Осадки {day.precipitationMm} мм · ветер {Math.round(day.maxWindKmh)} км/ч</small></div>)}</div> : null}
              {weather.sourceAvailable===false&&<Text type="secondary">Показаны последние доступные данные.</Text>}
            </> : <div className="public-weather-fallback"><span className="weather-sun">☀</span><strong>Погода меняется — планы остаются</strong><p>{weatherFallbackText}</p></div>}
            <p><a href="https://yandex.ru/pogoda/?lat=55.1417&lon=38.8144" target="_blank" rel="noopener noreferrer">Прогноз Яндекс Погоды по координатам СПК</a></p>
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
        <div className="budget-period-switch"><label htmlFor="budget-period">Период сметы</label><select id="budget-period" value={budgetPeriodId} onChange={event=>setBudgetPeriodId(event.target.value as typeof budgetPeriodId)}>{budgetPeriods.map(period=><option key={period.id} value={period.id}>{period.label}</option>)}</select></div>
        {budgetLines.length ? <Alert type="success" showIcon message="Показатели рассчитаны по загруженному документу выбранного периода." /> : <Alert type="info" showIcon message="Документ сметы за выбранный период ещё не загружен — показатели появятся автоматически после загрузки файла" />}
        <div className="budget-switch-row">
          <Segmented size="large" block value={budgetMode} onChange={value => setBudgetMode(value as 'membership' | 'target')}
            options={[{ label: 'Смета по членским взносам', value: 'membership' }, { label: 'Смета по целевым взносам', value: 'target' }]} />
        </div>
        {budgetLines.length ? <div className="budget-total-panel">
          <div><Text className="public-eyebrow">{budgetMode === 'membership' ? 'СМЕТА ПО ЧЛЕНСКИМ ВЗНОСАМ' : 'СМЕТА ПО ЦЕЛЕВЫМ ВЗНОСАМ'}</Text>
            <Title level={2}>{formatRub(budgetYearTotal)}</Title><Text>Плановая сумма за год</Text><div className="budget-period-calculated"><Text>В месяц: <strong>{formatRub(savedBudgetPeriod?.[budgetMode]?.monthTotalRub ?? null)}</strong></Text><Text>За период: <strong>{formatRub(budgetPeriodTotal)}</strong></Text><Text>На участок: <strong>{formatRub(savedBudgetPeriod?.[budgetMode]?.perPlotPeriodRub ?? null)}</strong> за период</Text></div>
          </div><SafetyCertificateOutlined className="public-large-icon" />
        </div> : null}
        {budgetLines.length > 0 && <Paragraph className="budget-disclaimer">Показатели рассчитаны автоматически по загруженному документу сметы.</Paragraph>}
        <div className="public-budget-tools"><input type="search" value={budgetQuery} onChange={event=>setBudgetQuery(event.target.value)} placeholder="Поиск по статьям сметы" aria-label="Поиск по статьям сметы"/><select value={budgetSort} onChange={event=>setBudgetSort(event.target.value as 'label'|'plan')} aria-label="Сортировка статей"><option value="label">По названию</option><option value="plan">По плановой сумме</option></select><Button onClick={()=>exportBudget('csv')}>CSV</Button><Button onClick={()=>exportBudget('json')}>JSON</Button><Button onClick={()=>window.print()}>Печать</Button></div>
        <div className="public-budget-lines">{displayedBudgetLines.map(item => {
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
          <p className="public-source-note">При сверке выявлены расхождения: 10 тыс. ₽, 1 тыс. ₽, 1 700 тыс. ₽ и 1 тыс. ₽. <a href={publicAssetUrl('data/gir-bo-anonymized-2021-2025.txt')} target="_blank" rel="noopener noreferrer">Полный текст сверки ГИР БО</a>.</p>
        </div>
      </Card>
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
        <PublicCalendarRadio events={publicCalendarItems} />
        <div className="public-meetings">{publicCalendarItems.map(item => <article className="public-meeting" key={item.id}><CalendarOutlined /><div><button type="button" className="public-event-title" onClick={()=>setSelectedPublicEvent(item)}>{item.title}</button><span>{item.date} · {item.category}</span></div></article>)}</div>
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
            <img src={publicAssetUrl('images/territory-plan.png')} alt="План территории СПК ХОРОШОВО-1" width="1600" height="1100" loading="lazy" decoding="async" /><span>Открыть крупнее</span>
          </button>
          <div className="territory-map-details">{content.accessPoints.map((point, index) => <button type="button"
            className={`territory-point ${selectedPoint === index ? 'is-active' : ''}`} key={point.id}
            onClick={() => { setSelectedPoint(index); setSelectedPlan('territory'); setTerritoryPlanOpen(true); }} aria-pressed={selectedPoint === index}>
            <span className="territory-point-number">{index + 1}</span><span><strong>{point.name}</strong> — {point.detail}</span>
          </button>)}</div>
        </div>
        <details className="topo-plan-details"><summary>Инженерная схема и отметки рельефа</summary>
          <button type="button" className="territory-plan-image-button" onClick={() => { setSelectedPlan('topo'); setTerritoryPlanOpen(true); }} aria-label="Увеличить инженерную схему"><img src={publicAssetUrl('images/topo-plan.png')} alt="Инженерная схема территории и отметки рельефа" width="1600" height="1100" loading="lazy" decoding="async" /><span>Открыть крупнее</span></button></details>
        <div className="public-osm-territory" id="territory-osm-map">
          <iframe title="Расположение массива СПК «ХОРОШОВО-1» на OpenStreetMap" loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=38.7944%2C55.1317%2C38.8344%2C55.1517&layer=mapnik&marker=55.1417%2C38.8144" />
          <a href="https://www.openstreetmap.org/?mlat=55.1417&mlon=38.8144#map=16/55.1417/38.8144" target="_blank" rel="noopener noreferrer">Открыть точку массива на OpenStreetMap</a>
          <span>Все точки доступа привязаны к общей точке массива; точные координаты отдельных калиток не задаются.</span>
        </div>
      </Card>
      <figure className="public-nature-panel"><Text className="public-eyebrow">ПЕЙЗАЖИ И ВПЕЧАТЛЕНИЯ</Text><Title level={3}>Природа и настроение</Title>
        <img className="public-nature-image" src={`${imageBase}Cartina.png`} alt="Художественный пейзаж: река и деревянный мостик" width="1200" height="675" loading="lazy" decoding="async" />
        <figcaption>Художественный пейзаж: река и деревянный мостик (Dejan Trajkovic, Connecting People)</figcaption>
      </figure>
      <Modal open={territoryPlanOpen} onCancel={() => setTerritoryPlanOpen(false)} footer={null} title={selectedPlan==='topo'?"Инженерная схема территории":"План территории СПК «ХОРОШОВО-1»"} width="min(1100px, 96vw)">
        <img className="territory-plan-modal-image" src={publicAssetUrl(selectedPlan==='topo'?'images/topo-plan.png':'images/territory-plan.png')} alt={selectedPlan==='topo'?"Увеличенная инженерная схема":"Увеличенный план территории"} />
        <p>Расположение массива: 55.1417, 38.8144. <a href="https://www.openstreetmap.org/?mlat=55.1417&mlon=38.8144#map=16/55.1417/38.8144" target="_blank" rel="noopener noreferrer">Открыть на OpenStreetMap</a></p>
      </Modal>
    </section>

    <section className="public-help public-reveal" id="help">
      <div><Text className="public-eyebrow">СОСЕДСКАЯ ПОМОЩЬ</Text>
        <img className="public-help-meadow-image" src={`${imageBase}meadow-bright.webp`} alt="Зелёный луг и деревья" width="1200" height="525" loading="lazy" decoding="async" />
        <Title level={2}>Хорошово начинается с участия</Title>
        <Paragraph>Есть вопрос, идея или желание помочь? Выбери удобный канал связи или направь обращение через личный кабинет.</Paragraph>
        <div className="public-helper-list">{content.localHelpers.filter(helper => !/снег|охран|сторож/i.test(helper.role+' '+helper.contact+' '+helper.note)).map(helper => <div className="public-helper" key={helper.id}>
          <strong>{helper.role}</strong><span>{helper.contact}</span>{helper.note && <small>{helper.note}</small>}
        </div>)}</div>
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
      <Row gutter={[16,16]}>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card" title="Рабочий телефон"><Title level={4}><a href="tel:+79778285015">+7 977 828 50 15</a></Title><Text type="secondary">Служебный контакт, опубликованный в реквизитах проекта.</Text></Card></Col>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card public-contact-card" title="Электронная почта"><Title level={5}><a href="mailto:spk.horoshovo-1@yandex.ru">spk.horoshovo-1@yandex.ru</a></Title><Paragraph>Официальная электронная почта СПК.</Paragraph><a className="public-messenger-action" href="mailto:spk.horoshovo-1@yandex.ru">Написать письмо <ArrowRightOutlined /></a></Card></Col>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card public-contact-card public-messenger-card telegram" title={<span><MessengerGlyph id="telegram"/>Telegram-бот</span>}><Title level={5}><a href="https://t.me/SPK_Khoroshovo_Bot" target="_blank" rel="noopener noreferrer">@SPK_Khoroshovo_Bot</a></Title><Paragraph>Официальный бот кооператива.</Paragraph><a className="public-messenger-action" href="https://t.me/SPK_Khoroshovo_Bot" target="_blank" rel="noopener noreferrer">Перейти в Telegram <ArrowRightOutlined /></a></Card></Col>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card public-messenger-card max" title={<span><svg className="messenger-icon" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="maxg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#2b5cff"/><stop offset="1" stop-color="#6c3bff"/></linearGradient></defs><rect x="1" y="1" width="30" height="30" rx="9" fill="url(#maxg)"/><path d="M8 22V10h3l5 6 5-6h3v12h-3v-7l-5 6-5-6v7z" fill="#fff"/></svg>MAX-бот</span>}><strong className="messenger-title">MAX</strong>{isSafeExternalUrl(content.messengerLinks.find(item=>item.id==='max')?.url??null)?<><Paragraph>Официальный канал кооператива.</Paragraph><a className="public-messenger-action" href={content.messengerLinks.find(item=>item.id==='max')!.url!} target="_blank" rel="noopener noreferrer">Перейти в MAX <ArrowRightOutlined /></a></>:<><Paragraph>Ссылка бота ожидает публикации.</Paragraph><span className="messenger-status">Ссылка бота ожидает публикации</span></>}</Card></Col>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card public-messenger-card whatsapp" title={<span><svg className="messenger-icon" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="15" r="13" fill="#25D366"/><path d="M9 25l1-4a10 10 0 1 1 4 3z" fill="none" stroke="#fff" stroke-width="2"/><path d="M12 11c1 4 3 6 7 7l2-2 2 1c0 3-2 4-4 4-5-1-9-5-9-9 0-2 1-3 3-3l1 2z" fill="#fff"/></svg>WhatsApp-бот</span>}><strong className="messenger-title">WhatsApp</strong>{isSafeExternalUrl(content.messengerLinks.find(item=>item.id==='whatsapp')?.url??null)?<><Paragraph>Официальный канал кооператива.</Paragraph><a className="public-messenger-action" href={content.messengerLinks.find(item=>item.id==='whatsapp')!.url!} target="_blank" rel="noopener noreferrer">Перейти в WhatsApp <ArrowRightOutlined /></a></>:<><Paragraph>Ссылка бота ожидает публикации.</Paragraph><span className="messenger-status">Ссылка бота ожидает публикации</span></>}</Card></Col>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card" title="Часы работы"><Tag color="gold">Ожидает публикации</Tag><Paragraph>График приёма правления пока не подтверждён.</Paragraph></Card></Col>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card" title="Местоположение"><Paragraph>Территория СПК «ХОРОШОВО-1»</Paragraph><a href="https://yandex.ru/maps/?ll=38.8144%2C55.1417&z=14" target="_blank" rel="noopener noreferrer">Открыть карту <ArrowRightOutlined /></a></Card></Col>
      </Row>
      <div className="public-osm-map">
        {mapUnavailable ? <div className="public-map-fallback">Встроенная карта временно недоступна. <a href="https://www.openstreetmap.org/?mlat=55.1417&mlon=38.8144#map=15/55.1417/38.8144" target="_blank" rel="noopener noreferrer">Открыть карту OpenStreetMap</a></div> :
          <iframe title="Карта территории СПК «ХОРОШОВО-1»" loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=38.7944%2C55.1317%2C38.8344%2C55.1517&layer=mapnik&marker=55.1417%2C38.8144" onError={()=>setMapUnavailable(true)} />}
      </div>
      
      <Card className="public-info-card" title="Официальные каналы и чаты" style={{marginTop:16}}>
        <Row gutter={[12,12]}>{content.messengerLinks.map(item=><Col xs={24} sm={12} lg={6} key={item.id}>
          <div className={`public-helper public-messenger-card ${item.id}`}><strong className="public-messenger-name"><MessengerGlyph id={item.id}/>{isSafeExternalUrl(item.url)?<a href={item.url} target="_blank" rel="noopener noreferrer">{item.label}</a>:item.label}</strong><span>{item.note}</span>{isSafeExternalUrl(item.url)?<a className="public-messenger-action" href={item.url} target="_blank" rel="noopener noreferrer">Перейти в {item.label} <ArrowRightOutlined /></a>:<Tag color="gold">Ссылка ожидает публикации</Tag>}</div>
        </Col>)}</Row>
      </Card>
      <Row gutter={[16,16]} style={{marginTop:16}}>
        <Col xs={24} md={12}><Card className="public-info-card" title="Вывоз ТКО"><strong>ООО «Каширский региональный оператор»</strong><Paragraph>Договор № КРО2019-9003083. График вывоза: лето (01.05–31.10) — 3 контейнера 1,1 м³ три раза в неделю; зима (01.11–30.04) — 2 контейнера по понедельникам; сетка сухих отходов — два раза в месяц. Телефон диспетчерской ООО «Каширский региональный оператор» ожидает публикации.</Paragraph></Card></Col>
        
      </Row>
      {apiEnabled && <Button type="primary" size="large" style={{marginTop:16}} onClick={()=>onLogin()}>Направить обращение <ArrowRightOutlined /></Button>}
    </section>

    <footer className="public-footer"><div><strong>{content.organization}</strong><span>{content.legal.fullName}</span></div>
      <span>Открытость · Ответственность · Соседство</span>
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
