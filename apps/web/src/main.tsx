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
        colorPrimary: '#1A7A82', colorPrimaryHover: '#2A9AA3', colorPrimaryActive: '#136068', colorInfo: '#136068', colorSuccess: '#1A7A82',
        colorWarning: '#B8832A', colorError: '#B42318',
        colorText: '#0A3D42', colorTextSecondary: '#3D6B70', colorTextTertiary: '#3D6B70',
        colorBgLayout: '#F3FBFC', colorBgContainer: '#FFFFFF', colorTextLightSolid: '#FFFFFF', colorFill: '#E6F7F8', colorFillSecondary: '#F3FBFC', colorTextDisabled: '#52777A',
        colorBorder: '#B8EBEE', colorLink: '#1A7A82', colorLinkHover: '#2A9AA3',
        colorFillAlter: '#E6F7F8', colorPrimaryBg: '#E6F7F8', colorPrimaryBorder: '#B8EBEE',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 48,
        fontSize: 17, fontSizeSM: 14, lineHeight: 1.65,
        fontFamily: 'Manrope, Inter, system-ui, sans-serif'
      },
      components: {
        Button: { fontWeight: 800, primaryShadow: '0 8px 20px rgba(26,122,130,.18)', controlHeight: 48, defaultColor: '#136068', defaultBorderColor: '#B8EBEE', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#E6F7F8', itemSelectedColor: '#0A3D42' },
        Menu: { itemSelectedBg: '#E6F7F8', itemSelectedColor: '#0A3D42', itemHoverColor: '#2A9AA3' },
        Tabs: { itemSelectedColor: '#136068', itemHoverColor: '#2A9AA3', inkBarColor: '#D4A03C' }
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
