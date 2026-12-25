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
        colorPrimary: '#167985', colorPrimaryHover: '#218F99', colorPrimaryActive: '#0F6872', colorInfo: '#167985', colorSuccess: '#218F99',
        colorWarning: '#B38332', colorError: '#B42318',
        colorText: '#103F45', colorTextSecondary: '#49696D', colorTextTertiary: '#49696D',
        colorBgLayout: '#F1F8F8', colorBgContainer: '#FFFFFF', colorTextLightSolid: '#FFFFFF', colorFill: '#DDEDEE', colorFillSecondary: '#EAF4F4', colorTextDisabled: '#49696D',
        colorBorder: '#C7DADB', colorLink: '#167985', colorLinkHover: '#B38332',
        colorFillAlter: '#EAF4F4', colorPrimaryBg: '#DDEDEE', colorPrimaryBorder: '#B9DCDD',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 48,
        fontSize: 17, fontSizeSM: 14, lineHeight: 1.65,
        fontFamily: 'Manrope, Inter, system-ui, sans-serif'
      },
      components: {
        Button: { fontWeight: 800, primaryShadow: '0 8px 20px rgba(22,121,133,.18)', controlHeight: 48, defaultColor: '#0F6872', defaultBorderColor: '#B9DCDD', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#DDEDEE', itemSelectedColor: '#0B515A' },
        Menu: { itemSelectedBg: '#DDEDEE', itemSelectedColor: '#0B515A', itemHoverColor: '#218F99' },
        Tabs: { itemSelectedColor: '#0F6872', itemHoverColor: '#218F99', inkBarColor: '#167985' }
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
