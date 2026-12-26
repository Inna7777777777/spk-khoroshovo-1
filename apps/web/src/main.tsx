import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import ruRU from 'antd/locale/ru_RU';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import './styles.css';
import './cabinet-theme.css';
import './editorial-premium.css';
import './industrial-dynamic.css';
import './light-premium.css';
import { dataAdapter, initializeRuntimeConfig } from './lib/dataAdapter';

async function startApplication() {
await initializeRuntimeConfig();
const { default: App } = await import('./App');
const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('SPK_APP_ROOT_NOT_FOUND');

const application = (
  <React.StrictMode>
    <ConfigProvider locale={ruRU} theme={{
      token: {
        colorPrimary: '#C98E2B', colorPrimaryHover: '#E2AD48', colorPrimaryActive: '#9E6916', colorInfo: '#146E66', colorSuccess: '#146E66',
        colorWarning: '#E2AD48', colorError: '#B42318',
        colorText: '#F5F7F6', colorTextSecondary: '#CDE0DD', colorTextTertiary: '#CDE0DD',
        colorBgBase: '#062422', colorBgLayout: '#062422', colorBgContainer: 'rgba(9,44,41,0.92)', colorTextLightSolid: '#062422', colorFill: '#174D47', colorFillSecondary: '#0A3834', colorTextDisabled: '#CDE0DD',
        colorBorder: 'rgba(226,173,72,0.34)', colorLink: '#F5CE7A', colorLinkHover: '#F7D98C',
        colorFillAlter: '#0A3834', colorPrimaryBg: '#174D47', colorPrimaryBorder: '#C98E2B',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 48,
        fontSize: 17, fontSizeSM: 14, lineHeight: 1.65,
        fontFamily: "'Manrope', 'Inter', system-ui, sans-serif"
      },
      components: {
        Button: { fontWeight: 700, primaryShadow: '0 6px 18px rgba(12,70,72,.12)', controlHeight: 44, defaultColor: '#0A5F65', defaultBorderColor: '#A8DDD9', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#D1EFED', itemSelectedColor: '#0A5F65' },
        Menu: { itemSelectedBg: '#E8F7F6', itemSelectedColor: '#0A5F65', itemHoverColor: '#0C737A' },
        Tabs: { itemSelectedColor: '#0A5F65', itemHoverColor: '#0C737A', inkBarColor: '#C9A227' }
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
