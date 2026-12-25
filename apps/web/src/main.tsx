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
        colorPrimary: '#0F7A82', colorPrimaryHover: '#12828A', colorPrimaryActive: '#0B5D63', colorInfo: '#0F7A82', colorSuccess: '#12828A',
        colorWarning: '#B38332', colorError: '#B42318',
        colorText: '#183133', colorTextSecondary: '#4B6668', colorTextTertiary: '#4B6668',
        colorBgLayout: '#F6F4EE', colorBgContainer: 'rgba(255,253,249,0.88)', colorTextLightSolid: '#FFFFFF', colorFill: '#DDEDEE', colorFillSecondary: '#EAF4F4', colorTextDisabled: '#49696D',
        colorBorder: 'rgba(201,158,72,0.35)', colorLink: '#0B5D63', colorLinkHover: '#C68B3E',
        colorFillAlter: '#EEF6F5', colorPrimaryBg: '#E1EFEC', colorPrimaryBorder: '#BBD9D6',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 48,
        fontSize: 17, fontSizeSM: 14, lineHeight: 1.65,
        fontFamily: "'Manrope', 'Inter', system-ui, sans-serif"
      },
      components: {
        Button: { fontWeight: 800, primaryShadow: '0 6px 20px rgba(15,122,130,.28), 0 0 14px rgba(212,175,55,.25)', controlHeight: 48, defaultColor: '#0B5D63', defaultBorderColor: 'rgba(201,158,72,.35)', defaultBg: 'rgba(255,253,249,.88)' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#E1EFEC', itemSelectedColor: '#0B5D63' },
        Menu: { itemSelectedBg: '#0F7A82', itemSelectedColor: '#FFFFFF', itemHoverColor: '#C68B3E' },
        Tabs: { itemSelectedColor: '#0B5D63', itemHoverColor: '#C68B3E', inkBarColor: '#D4AF37' }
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
