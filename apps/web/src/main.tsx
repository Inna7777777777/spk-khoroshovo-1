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
        colorPrimary: '#438F94', colorPrimaryHover: '#5AA4A8', colorPrimaryActive: '#397D82', colorInfo: '#397D82', colorSuccess: '#438F94',
        colorWarning: '#B18D50', colorError: '#B42318',
        colorText: '#244A4D', colorTextSecondary: '#587477', colorTextTertiary: '#587477',
        colorBgLayout: '#EAF3F3', colorBgContainer: '#F8FBFA', colorTextLightSolid: '#FFFFFF', colorFill: '#DFECEC', colorFillSecondary: '#EAF3F3', colorTextDisabled: '#52777A',
        colorBorder: '#C9DADA', colorLink: '#397D82', colorLinkHover: '#5AA4A8',
        colorFillAlter: '#E5EFEE', colorPrimaryBg: '#DFECEC', colorPrimaryBorder: '#C4DCDD',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 48,
        fontSize: 17, fontSizeSM: 14, lineHeight: 1.65,
        fontFamily: 'Manrope, Inter, system-ui, sans-serif'
      },
      components: {
        Button: { fontWeight: 800, primaryShadow: '0 8px 20px rgba(26,122,130,.18)', controlHeight: 48, defaultColor: '#397D82', defaultBorderColor: '#C4DCDD', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#C8DEDD', itemSelectedColor: '#285B60' },
        Menu: { itemSelectedBg: '#E6F7F8', itemSelectedColor: '#285B60', itemHoverColor: '#5AA4A8' },
        Tabs: { itemSelectedColor: '#397D82', itemHoverColor: '#5AA4A8', inkBarColor: '#438F94' }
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
