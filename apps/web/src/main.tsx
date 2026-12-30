import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { ConfigProvider, theme as antdTheme } from 'antd';
import ruRU from 'antd/locale/ru_RU';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import './styles.css';
import { dataAdapter, initializeRuntimeConfig } from './lib/dataAdapter';
import OfflineStatusIndicator from './components/OfflineStatusIndicator';

async function startApplication() {
await initializeRuntimeConfig();
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => undefined);
}
const { default: App } = await import('./App');
const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('SPK_APP_ROOT_NOT_FOUND');

const cssToken = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const application = (
  <React.StrictMode>
    <OfflineStatusIndicator />
    <ConfigProvider locale={ruRU} theme={{
      algorithm: antdTheme.defaultAlgorithm,
      token: {
        colorPrimary: cssToken('--primary', '#3DB8C0'),
        colorPrimaryHover: cssToken('--link-hover', '#2A9AA3'),
        colorPrimaryActive: cssToken('--link', '#1A7A82'),
        colorInfo: cssToken('--primary', '#3DB8C0'),
        colorSuccess: cssToken('--link', '#1A7A82'),
        colorWarning: cssToken('--cta', '#D4A03C'),
        colorError: cssToken('--cta-deep', '#B8832A'),
        colorText: cssToken('--ink', '#0A3D42'),
        colorTextSecondary: cssToken('--ink-muted', '#3D5C62'),
        colorTextTertiary: cssToken('--ink-muted', '#3D5C62'),
        colorBgBase: cssToken('--surface', '#FFFFFF'),
        colorBgLayout: cssToken('--page', '#F3FBFC'),
        colorBgContainer: cssToken('--surface', '#FFFFFF'),
        colorBgElevated: cssToken('--surface', '#FFFFFF'),
        colorTextLightSolid: '#FFFFFF',
        colorFill: cssToken('--teal-50', '#E6F7F8'),
        colorFillSecondary: cssToken('--teal-50', '#E6F7F8'),
        colorBgTextHover: cssToken('--teal-50', '#E6F7F8'),
        colorBgTextActive: cssToken('--teal-50', '#E6F7F8'),
        colorTextDisabled: cssToken('--ink-muted', '#3D5C62'),
        colorBorder: cssToken('--border', '#C5E4E7'),
        colorLink: cssToken('--link', '#1A7A82'),
        colorLinkHover: cssToken('--link-hover', '#2A9AA3'),
        colorFillAlter: '#E6F7F8',
        colorPrimaryBg: '#E6F7F8',
        colorPrimaryBorder: cssToken('--border', '#C5E4E7'),
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 44,
        fontSize: 15, fontSizeSM: 13, lineHeight: 1.6,
        fontFamily: "'Manrope', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
      },
      components: {
        Button: { fontWeight: 700, primaryShadow: '0 8px 20px rgba(184,131,42,.20)', controlHeight: 44, defaultColor: cssToken('--ink', '#0A3D42'), defaultBorderColor: cssToken('--primary', '#3DB8C0'), defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#E6F7F8', itemSelectedColor: cssToken('--link', '#1A7A82') },
        Menu: { itemSelectedBg: '#E6F7F8', itemSelectedColor: cssToken('--ink', '#0A3D42'), itemHoverColor: cssToken('--link-hover', '#2A9AA3') },
        Tabs: { itemSelectedColor: cssToken('--link', '#1A7A82'), itemHoverColor: cssToken('--link-hover', '#2A9AA3'), inkBarColor: cssToken('--cta', '#D4A03C') }
      }
    }}><App /></ConfigProvider>
  </React.StrictMode>
);

if (dataAdapter.isStatic && rootElement.hasChildNodes()) {
  hydrateRoot(rootElement, application);
} else {
  createRoot(rootElement).render(application);
}
}
void startApplication();
