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
        colorPrimary: '#0F8A92', colorPrimaryHover: '#0C737A', colorPrimaryActive: '#0A5F65', colorInfo: '#0F8A92', colorSuccess: '#1B8A5A',
        colorWarning: '#C98A12', colorError: '#C23B3B',
        colorText: '#1A2E2B', colorTextSecondary: '#3D524E', colorTextTertiary: '#5F736F',
        colorBgBase: '#FFFFFF', colorBgLayout: '#F4F8F7', colorBgContainer: '#FFFFFF', colorTextLightSolid: '#FFFFFF',
        colorFill: '#E8F7F6', colorFillSecondary: '#EAF3F1', colorTextDisabled: '#7B8C88',
        colorBorder: '#D5E4E0', colorLink: '#0C737A', colorLinkHover: '#0A5F65',
        colorFillAlter: '#EAF3F1', colorPrimaryBg: '#E8F7F6', colorPrimaryBorder: '#A8DDD9',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 44,
        fontSize: 15, fontSizeSM: 13, lineHeight: 1.6,
        fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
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
