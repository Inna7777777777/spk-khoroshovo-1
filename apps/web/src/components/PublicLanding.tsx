import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Modal, Progress, Row, Segmented, Skeleton, Space, Tag, Typography } from 'antd';
import { BUDGET_PERIODS, calculateBudgetPeriod, dataAdapter, type BudgetPeriod, type BudgetPeriodId } from '../lib/dataAdapter';
import { SPK_REQUISITES } from '@spk/config';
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
type PublicContacts = Record<string,string> & { phone:string; email:string; hours:string; mapUrl:string; telegramBotUrl:string; snowPhone:string; wastePhone:string };
const DEFAULT_PUBLIC_CONTACTS:PublicContacts = { phone:SPK_REQUISITES.phone,email:'spk.horoshovo-1@yandex.ru',hours:'',mapUrl:'https://yandex.ru/maps/?ll=38.8144%2C55.1417&z=14',telegramBotUrl:'https://t.me/SPK_Khoroshovo_Bot',snowPhone:'',wastePhone:'' };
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
const isSafeExternalUrl = (value: string | null | undefined): value is string => { if (!value) return false; try { return new URL(value).protocol === 'https:'; } catch { return false; } };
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
        messengerLinks:sectionItems('messengerLinks',messengersFallback) as MessengerLink[],
        documents:sectionItems('documents',base.documents??[]) as PublicDocument[],
      },
      announcements:sectionItems('announcements',announcementsFallback) as Announcement[],
      meetings:[
        ...normaliseMeetings(Array.isArray(landing.meetings)?landing.meetings:[]),
        ...sectionItems('meetings',[]).map((m:any,i:number)=>({id:String(m.id??'import-'+i),title:String(m.title??'Собрание'),date:String(m.date??m.body??'Дата не указана')})),
      ],
      weather:landing.weather??null,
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
    optional<WeatherData | null>('/weather', landing.weather ?? null),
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
      messengerLinks: messengers,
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
    fetchJson<BudgetLine[]>(`${dataBase}budget-membership.json`, force),
    fetchJson<BudgetLine[]>(`${dataBase}budget-target.json`, force),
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

export default function PublicLanding({ onLogin, apiEnabled = true, initialData = getPrerenderedData() }: { onLogin: () => void; apiEnabled?: boolean; initialData?: LoadedPublicData }) {
  const [contrast, setContrast] = useState(false);
  const [largeText, setLargeText] = useState(false);
  const [content, setContent] = useState<PublicContent | null>(initialData?.content ?? null);
  const [publicContacts,setPublicContacts] = useState<PublicContacts>(DEFAULT_PUBLIC_CONTACTS);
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
  const [channel, setChannel] = useState('max');
  const [selectedPoint, setSelectedPoint] = useState(0);
  const [territoryPlanOpen, setTerritoryPlanOpen] = useState(false);
  const [documentCategory, setDocumentCategory] = useState('all');
  
  const imageBase = `${import.meta.env.BASE_URL}images/`;

  useEffect(() => { let active=true; dataAdapter.getContacts<PublicContacts>().then(value=>{if(active)setPublicContacts({...DEFAULT_PUBLIC_CONTACTS,...value});}).catch(()=>{/* keep verified public defaults */}); return ()=>{active=false;}; }, []);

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
    const refreshBudget = () => { void refreshData(true); };
    window.addEventListener('spk-budget-period-changed', refreshBudget);
    return () => window.removeEventListener('spk-budget-period-changed', refreshBudget);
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

  const selectedMessenger = content?.messengerLinks.find(item => item.id === channel);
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
  const visibleMeetings = meetings;
  const upcomingMeetings = useMemo(() => meetings
    .filter(item => item.startsAt && Date.parse(item.startsAt) >= Date.now())
    .sort((a, b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!)), [meetings]);

  if (!content) {
    return <main className="public-landing public-loading-page" id="main-content" aria-busy={loading}>
      <div className="public-loading-shell">
        <div className="public-loading-brand"><span className="public-live-dot" /> СПК&nbsp;«Хорошово‑1»</div>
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
        <Button type="primary" onClick={onLogin}>Личный кабинет <ArrowRightOutlined /></Button>
      </Space>
    </header>
    {loadError && <div className="public-refresh-error" role="status"><Alert type="warning" showIcon message="Не удалось обновить данные. Показана последняя загруженная версия." description={loadError} /></div>}

    <section className="public-hero" id="top">
      <div className="public-hero-copy">
        <Tag className="public-kicker"><span className="public-live-dot" /> МОСКОВСКАЯ ОБЛАСТЬ · КОЛОМЕНСКИЙ ОКРУГ</Tag>
        <Title level={1} className="public-hero-title">СПК&nbsp;<span className="hero-title-last">«Хорошово‑1»</span></Title>
        <Paragraph>Место, где важны земля, природа и люди рядом. Открытая информация о жизни СПК «Хорошово-1» — для каждого садовода.</Paragraph>
        <Space wrap className="public-hero-actions">
          <Button className="public-cta-primary" type="primary" size="large" onClick={onLogin}>Войти в кабинет <ArrowRightOutlined /></Button>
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
      <Card className="public-demo-card"><p className="public-demo-intro">Выбери «Личный кабинет», чтобы открыть рабочие разделы: сметы, документы, календарь, обращения, голосование, форум и чат.</p><Button type="primary" size="large" onClick={onLogin}>Открыть личный кабинет <ArrowRightOutlined /></Button></Card>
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
        <Alert type="info" showIcon message="Сметы" description={budgetLines.length ? 'Показатели рассчитаны по загруженному документу выбранного периода.' : 'Документ сметы за выбранный период ещё не загружен — показатели появятся автоматически после загрузки файла'} />
        <div className="budget-switch-row">
          <Segmented size="large" block value={budgetMode} onChange={value => setBudgetMode(value as 'membership' | 'target')}
            options={[{ label: 'Смета по членским взносам', value: 'membership' }, { label: 'Смета по целевым взносам', value: 'target' }]} />
        </div>
        {budgetLines.length ? <div className="budget-total-panel">
          <div><Text className="public-eyebrow">{budgetMode === 'membership' ? 'СМЕТА ПО ЧЛЕНСКИМ ВЗНОСАМ' : 'СМЕТА ПО ЦЕЛЕВЫМ ВЗНОСАМ'}</Text>
            <Title level={2}>{formatRub(budgetYearTotal)}</Title><Text>Плановая сумма за год</Text><div className="budget-period-calculated"><Text>В месяц: <strong>{formatRub(savedBudgetPeriod?.[budgetMode]?.monthTotalRub ?? null)}</strong></Text><Text>За период: <strong>{formatRub(budgetPeriodTotal)}</strong></Text><Text>На участок: <strong>{formatRub(savedBudgetPeriod?.[budgetMode]?.perPlotPeriodRub ?? null)}</strong> за период</Text></div>
          </div><SafetyCertificateOutlined className="public-large-icon" />
        </div> : <p className="public-empty-state">Документ сметы за выбранный период ещё не загружен — показатели появятся автоматически после загрузки файла</p>}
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

    <section className="public-section public-reveal public-documents-section" id="public-documents">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОТКРЫТЫЕ МАТЕРИАЛЫ</Text><Title level={2}>Публичные документы</Title></div></div>
      <Card className="public-info-card"><Space wrap style={{marginBottom:16}}><Button type={documentCategory==='all'?'primary':'default'} onClick={()=>setDocumentCategory('all')}>Все</Button>{[...new Set(publicDocuments.map(doc=>doc.category??'other'))].map(category=><Button key={category} type={documentCategory===category?'primary':'default'} onClick={()=>setDocumentCategory(category)}>{documentCategoryLabels[category]??category}</Button>)}</Space>{visibleDocuments.length ? visibleDocuments.map(doc => <div className="public-document-row" key={doc.id}><div><strong>{doc.title}</strong><small>{doc.fileName}{doc.sizeLabel ? ` · ${doc.sizeLabel}` : ''}{doc.uploadedAt ? ` · Загружен ${new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'}).format(new Date(doc.uploadedAt))}` : ''}</small>{doc.showTextPreview && doc.extractedText && <details style={{marginTop:8}}><summary>Читать текст документа</summary><div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',padding:12}}>{doc.extractedText}</div></details>}</div>{doc.path && <a href={`${import.meta.env.BASE_URL}${doc.path}`} target="_blank" rel="noopener noreferrer">Открыть / скачать <ArrowRightOutlined /></a>}</div>) : <p className="public-empty-state">Публичные документы пока не опубликованы.</p>}</Card>
    </section>\n\n    <section className="public-section public-reveal" id="territory">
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
    <section className="public-section public-reveal" id="contacts">
      <div className="public-section-heading"><div><Text className="public-eyebrow">ОФИЦИАЛЬНЫЕ КАНАЛЫ</Text><Title level={2}>Контакты СПК «Хорошово-1»</Title></div></div>
      <Row gutter={[16,16]}>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card" title="Рабочий телефон"><Title level={4}><a href={`tel:${SPK_REQUISITES.phone.replace(/[^+0-9]/g,'')}`}>{SPK_REQUISITES.phone}</a></Title><Text type="secondary">Служебный контакт, опубликованный в реквизитах проекта.</Text></Card></Col>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card" title="Электронная почта">{publicContacts.email?<Title level={4}><a href={"mailto:"+publicContacts.email}>{publicContacts.email}</a></Title>:<Tag color="gold">Ожидает публикации</Tag>}<Text type="secondary">Официальный адрес, опубликованный в разделе контактов прежнего репозитория СПК.</Text></Card></Col>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card" title="Часы работы">{publicContacts.hours||<Tag color="gold">Ожидает публикации</Tag>}</Card></Col>
        <Col xs={24} md={12} xl={6}><Card className="public-info-card" title="Местоположение"><Paragraph>Территория СПК «Хорошово-1»</Paragraph>{isSafeExternalUrl(publicContacts.mapUrl)?<a href={publicContacts.mapUrl} target="_blank" rel="noopener noreferrer">Открыть карту <ArrowRightOutlined /></a>:<Tag color="gold">Ссылка ожидает публикации</Tag>}</Card></Col>
      </Row>
      <Card className="public-info-card" title="Официальные каналы и чаты" style={{marginTop:16}}>
        <Row gutter={[12,12]}>{content.messengerLinks.map(item=><Col xs={24} sm={12} lg={6} key={item.id}>
          <div className="public-helper"><strong>{item.label}</strong><span>{item.note}</span>{isSafeExternalUrl(item.url)?<a href={item.url} target="_blank" rel="noopener noreferrer">Перейти в {item.label} <ArrowRightOutlined /></a>:<Tag color="gold">Ожидает публикации</Tag>}</div>
        </Col>)}</Row>
        {isSafeExternalUrl(publicContacts.telegramBotUrl)&&<Paragraph style={{marginTop:12}}><a href={publicContacts.telegramBotUrl} target="_blank" rel="noopener noreferrer">Официальный Telegram-бот СПК <ArrowRightOutlined /></a></Paragraph>}
      </Card>
      <Row gutter={[16,16]} style={{marginTop:16}}>
        <Col xs={24} md={12}><Card className="public-info-card" title="Вывоз ТКО"><strong>ООО «Каширский региональный оператор»</strong><Paragraph>Договор № КРО2019-9003083.</Paragraph>{publicContacts.wastePhone?<a href={"tel:"+publicContacts.wastePhone.replace(/[^+0-9]/g,"")}>{publicContacts.wastePhone}</a>:<Tag color="gold">Телефон диспетчерской ожидает публикации</Tag>}</Card></Col>
        <Col xs={24} md={12}><Card className="public-info-card" title="Расчистка снега"><Paragraph>Подрядчик и служебный контакт в проверенных материалах не обнаружены.</Paragraph>{publicContacts.snowPhone?<a href={"tel:"+publicContacts.snowPhone.replace(/[^+0-9]/g,"")}>{publicContacts.snowPhone}</a>:<Tag color="gold">Ожидает публикации</Tag>}</Card></Col>
      </Row>
      {apiEnabled && <Button type="primary" size="large" style={{marginTop:16}} onClick={onLogin}>Направить обращение <ArrowRightOutlined /></Button>}
    </section>

    <footer className="public-footer"><div><strong>{content.organization}</strong><span>{content.legal.fullName}</span></div>
      <span>Открытость · Ответственность · Соседство</span>
      <span className="public-updated-at" aria-live="polite">Данные обновлены: {lastUpdated ? formatUpdatedTime(lastUpdated) : '—'}</span>
      {apiEnabled && <Button type="link" onClick={onLogin}>Войти в кабинет <ArrowRightOutlined /></Button>}
    </footer>
  </main></>;
}
