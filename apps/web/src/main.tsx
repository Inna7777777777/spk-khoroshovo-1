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

async function startApplication() {
await initializeRuntimeConfig();
const { default: App } = await import('./App');
const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('SPK_APP_ROOT_NOT_FOUND');

const application = (
  <React.StrictMode>
    <ConfigProvider locale={ruRU} theme={{
      algorithm: antdTheme.defaultAlgorithm,
      token: {
        colorPrimary: '#0286CC', colorPrimaryHover: '#0074B8', colorPrimaryActive: '#005F96', colorInfo: '#0286CC', colorSuccess: '#168A78',
        colorWarning: '#D4A03C', colorError: '#C23B3B',
        colorText: '#0A3D42', colorTextSecondary: '#3D5C62', colorTextTertiary: '#3D5C62',
        colorBgBase: '#FFFFFF', colorBgLayout: '#F3FBFC', colorBgContainer: '#FFFFFF', colorBgElevated: '#FFFFFF', colorTextLightSolid: '#FFFFFF',
        colorFill: '#E5F4FC', colorFillSecondary: '#D3ECFA', colorBgTextHover: '#E5F4FC', colorBgTextActive: '#D3ECFA', colorTextDisabled: '#3D5C62',
        colorBorder: '#B9DFF1', colorLink: '#0074B8', colorLinkHover: '#005F96',
        colorFillAlter: '#EAF6FC', colorPrimaryBg: '#E5F4FC', colorPrimaryBorder: '#A9D8F0',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 44,
        fontSize: 15, fontSizeSM: 13, lineHeight: 1.6,
        fontFamily: "'Manrope', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
      },
      components: {
        Button: { fontWeight: 700, primaryShadow: '0 8px 20px rgba(184,131,42,.20)', controlHeight: 44, defaultColor: '#0A3D42', defaultBorderColor: '#0286CC', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#E5F4FC', itemSelectedColor: '#005F96' },
        Menu: { itemSelectedBg: '#E6F7F8', itemSelectedColor: '#0A3D42', itemHoverColor: '#0074B8' },
        Tabs: { itemSelectedColor: '#1A7A82', itemHoverColor: '#2A9AA3', inkBarColor: '#D4A03C' }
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
