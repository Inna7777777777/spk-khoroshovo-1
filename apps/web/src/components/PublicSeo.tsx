import { useEffect, useState } from 'react';

type SeoConfig = {
  origin?: string;
  indexable?: boolean;
  verificationCode?: string | null;
  metrikaId?: string | null;
  organization?: {
    name?: string;
    region?: string;
    locality?: string;
    streetAddress?: string;
    latitude?: number;
    longitude?: number;
    publicContact?: string;
  };
};

type PageMeta = { title: string; description: string; label: string };

const PAGES: Record<string, PageMeta> = {
  '/': {
    title: 'СПК «ХОРОШОВО-1» — официальный портал кооператива',
    description: 'Официальный портал СПК «ХОРОШОВО-1» в Нижнем Хорошово Коломенского округа Московской области: устав, документы, инфраструктура, новости и жизнь кооператива.',
    label: 'Главная',
  },
  '/neighborhood': {
    title: 'Соседство и инфраструктура СПК «ХОРОШОВО-1» — новости, объявления и карта территории',
    description: 'Новости, объявления и инфраструктура СПК «ХОРОШОВО-1» в Нижнем Хорошово Московской области: территория, общие пространства, события и полезная информация для садоводов.',
    label: 'Соседство',
  },
  '/documents': {
    title: 'Документы СПК «ХОРОШОВО-1» — устав и открытые документы кооператива',
    description: 'Действующий Устав, опубликованные решения и открытые документы СПК «ХОРОШОВО-1» в Нижнем Хорошово Коломенского округа Московской области, а также материалы кооператива.',
    label: 'Документы',
  },
  '/privacy': {
    title: 'Политика обработки персональных данных СПК «ХОРОШОВО-1» (152-ФЗ)',
    description: 'Политика обработки и защиты персональных данных СПК «ХОРОШОВО-1» по Федеральному закону № 152-ФЗ: сведения об операторе, цели обработки и права субъектов данных.',
    label: 'Политика обработки персональных данных',
  },
};

declare global {
  interface Window {
    ym?: ((...args: unknown[]) => void) & { a?: unknown[][] };
  }
}

function isTemporaryHost(host: string): boolean {
  return /(^|\.)sslip\.io$/i.test(host) || host === 'sslip.io' ||
    host === 'localhost' || host === '127.0.0.1';
}

function normalizePath(pathname: string): string {
  const base = import.meta.env.BASE_URL;
  const withoutBase = base !== '/' && pathname.startsWith(base)
    ? '/' + pathname.slice(base.length)
    : pathname;
  return withoutBase.replace(/\/+$/, '') || '/';
}

function upsertMeta(key: string, content: string, property = false): void {
  const attribute = property ? 'property' : 'name';
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.content = content;
}

function upsertCanonical(url: string): void {
  let element = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!element) {
    element = document.createElement('link');
    element.rel = 'canonical';
    document.head.appendChild(element);
  }
  element.href = url;
}

function setStructuredData(config: SeoConfig, page: PageMeta, path: string, origin: string): void {
  const organization = config.organization ?? {};
  const org: Record<string, unknown> = {
    '@type': 'Organization',
    '@id': origin + '/#organization',
    name: organization.name || 'СПК «ХОРОШОВО-1»',
    alternateName: 'СПК «ХОРОШОВО-1»',
    url: origin + '/',
    address: {
      '@type': 'PostalAddress',
      addressRegion: organization.region || 'Московская область',
      addressLocality: organization.locality || 'село Нижнее Хорошово',
      addressCountry: 'RU',
      ...(typeof organization.streetAddress === 'string' && organization.streetAddress.trim()
        ? { streetAddress: organization.streetAddress.trim() }
        : {}),
    },
  };
  if (Number.isFinite(organization.latitude) && Number.isFinite(organization.longitude)) {
    org.geo = {
      '@type': 'GeoCoordinates',
      latitude: organization.latitude,
      longitude: organization.longitude,
    };
  }
  if (organization.publicContact) {
    org.contactPoint = {
      '@type': 'ContactPoint',
      contactType: 'public information',
      description: organization.publicContact,
    };
  }

  const graph: Record<string, unknown>[] = [
    org,
    {
      '@type': 'WebSite',
      '@id': origin + '/#website',
      url: origin + '/',
      name: 'СПК «ХОРОШОВО-1» — официальный портал кооператива',
      description: 'Официальный портал кооператива: открытые документы, территория среди сосен и берёз, инфраструктура и добрососедство.',
      inLanguage: 'ru-RU',
      publisher: { '@id': origin + '/#organization' },
    },
  ];

  if (path !== '/') {
    const crumbs = [
      { name: 'Главная', url: origin + '/' },
      { name: page.label, url: origin + path },
    ];
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: item.name,
        item: item.url,
      })),
    });
  }

  let script = document.getElementById('spk-seo-jsonld') as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'spk-seo-jsonld';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
}

function loadMetrika(id: string): void {
  if (document.querySelector('script[data-spk-metrika="true"]')) return;
  if (!window.ym) {
    const ym = ((...args: unknown[]) => { (ym.a ??= []).push(args); }) as NonNullable<Window['ym']>;
    window.ym = ym;
  }
  window.ym(id, 'init', {
    clickmap: true,
    trackLinks: true,
    accurateTrackBounce: true,
    webvisor: false,
  });
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://mc.yandex.ru/metrika/tag.js';
  script.dataset.spkMetrika = 'true';
  document.head.appendChild(script);
}

function stopMetrika(): void {
  document.querySelector('script[data-spk-metrika="true"]')?.remove();
  window.ym = undefined;
}

export default function PublicSeo({ privateView = false }: { privateView?: boolean }) {
  const [config, setConfig] = useState<SeoConfig | null>(null);
  const [consent, setConsent] = useState<string>(() => {
    try { return localStorage.getItem('spk_analytics_consent') ?? ''; }
    catch { return ''; }
  });
  const [showSettings, setShowSettings] = useState(false);
  const path = typeof window === 'undefined' ? '/' : normalizePath(window.location.pathname);
  const page = PAGES[path];

  useEffect(() => {
    if (privateView) return;
    let active = true;
    fetch('/api/public/seo', {
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    })
      .then(response => response.ok ? response.json() as Promise<SeoConfig> : null)
      .then(value => { if (active && value) setConfig(value); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [privateView]);

  useEffect(() => {
    const basePath = import.meta.env.BASE_URL === '/'
      ? ''
      : import.meta.env.BASE_URL.replace(/\/$/, '');
    const origin = config?.origin || window.location.origin + basePath;
    const indexable = config?.indexable === true &&
      !isTemporaryHost(window.location.hostname) && !privateView && Boolean(page);

    if (page) {
      document.title = page.title;
      upsertMeta('description', page.description);
    }
    upsertMeta('robots', indexable
      ? 'index, follow, max-image-preview:large'
      : 'noindex, nofollow');

    if (!indexable && page && isTemporaryHost(window.location.hostname)) {
      const previewUrl = window.location.origin + (path === '/' ? '/' : path);
      upsertMeta('og:url', previewUrl, true);
      upsertMeta('og:image', window.location.origin + '/og-cover.png', true);
      upsertMeta('twitter:image', window.location.origin + '/og-cover.png');
    }

    if (indexable) {
      const canonical = origin + (path === '/' ? '/' : path);
      upsertCanonical(canonical);
      const title = page!.title;
      const description = page!.description;
      upsertMeta('og:type', 'website', true);
      upsertMeta('og:site_name', 'СПК «ХОРОШОВО-1»', true);
      upsertMeta('og:locale', 'ru_RU', true);
      upsertMeta('og:title', title, true);
      upsertMeta('og:description', description, true);
      upsertMeta('og:url', canonical, true);
      upsertMeta('og:image', origin + '/og-cover.png', true);
      upsertMeta('og:image:width', '1200', true);
      upsertMeta('og:image:height', '630', true);
      upsertMeta('og:image:alt', 'Сосны и берёзы села Нижнее Хорошово — СПК «ХОРОШОВО-1»', true);
      upsertMeta('twitter:card', 'summary_large_image');
      upsertMeta('twitter:title', title);
      upsertMeta('twitter:description', description);
      upsertMeta('twitter:image', origin + '/og-cover.png');
      if (config) setStructuredData(config, page!, path, origin);
      if (config?.verificationCode) {
        upsertMeta('yandex-verification', config.verificationCode);
      }
      if (config?.metrikaId && consent === 'granted') loadMetrika(config.metrikaId);
      else if (consent === 'denied') stopMetrika();
    } else {
      document.getElementById('spk-seo-jsonld')?.remove();
      document.head.querySelector('link[rel="canonical"]')?.remove();
      stopMetrika();
    }
  }, [config, consent, privateView, path, page]);

  const indexable = config?.indexable === true &&
    typeof window !== 'undefined' && !isTemporaryHost(window.location.hostname) &&
    !privateView && Boolean(page);

  if (!indexable || !config?.metrikaId) return null;

  const saveConsent = (value: 'granted' | 'denied') => {
    try { localStorage.setItem('spk_analytics_consent', value); }
    catch { /* If consent cannot be stored, analytics remains disabled on next visit. */ }
    setConsent(value);
    setShowSettings(false);
  };

  return (
    <>
      {(!consent || showSettings) && (
        <section
          role="dialog"
          aria-modal="false"
          aria-label="Настройки аналитических cookies"
          aria-describedby="spk-cookie-description"
          style={{
            position: 'fixed', zIndex: 1200, right: 16, bottom: 16,
            width: 'min(420px, calc(100vw - 32px))', padding: 18,
            borderRadius: 16, background: 'var(--surface)', color: 'var(--ink)',
            border: '1px solid var(--border)', boxShadow: '0 12px 36px rgba(10,61,66,.14)',
          }}
        >
          <strong>Настройки cookies</strong>
          <p id="spk-cookie-description" style={{ margin: '8px 0 14px', color: 'var(--ink-muted)', fontSize: 14 }}>
            Необязательная Яндекс.Метрика включается только после твоего согласия. Без согласия работают только необходимые функции сайта.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" onClick={() => saveConsent('granted')} style={{
              minHeight: 44, padding: '8px 14px', borderRadius: 10,
              background: 'var(--grad-cta)', color: 'var(--ink)', border: '1px solid var(--cta-deep)', cursor: 'pointer',
            }}>Разрешить аналитику</button>
            <button type="button" onClick={() => saveConsent('denied')} style={{
              minHeight: 44, padding: '8px 14px', border: '1px solid var(--border)',
              borderRadius: 10, background: 'var(--surface)', color: 'var(--ink)', cursor: 'pointer',
            }}>Только необходимые</button>
          </div>
        </section>
      )}
      {consent && !showSettings && (
        <button
          type="button"
          onClick={() => setShowSettings(true)}
          aria-label="Изменить согласие на аналитические cookies"
          style={{
            position: 'fixed', zIndex: 1100, right: 12, bottom: 12,
            minHeight: 36, padding: '6px 10px', border: '1px solid var(--border)',
            borderRadius: 18, background: 'var(--surface)', color: 'var(--ink)', cursor: 'pointer',
          }}
        >Настройки cookies</button>
      )}
    </>
  );
}
