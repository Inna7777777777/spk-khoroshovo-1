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
        colorPrimary: '#0F8A92', colorPrimaryHover: '#0B6E75', colorPrimaryActive: '#0B6E75', colorInfo: '#0F8A92', colorSuccess: '#0F8A92',
        colorWarning: '#B8860B', colorError: '#C23B3B',
        colorText: '#1B2B28', colorTextSecondary: '#5A6F6A', colorTextTertiary: '#5A6F6A',
        colorBgBase: '#FFFFFF', colorBgLayout: '#F3F7F6', colorBgContainer: '#FFFFFF', colorBgElevated: '#FFFFFF', colorTextLightSolid: '#FFFFFF',
        colorFill: '#E7F1ED', colorFillSecondary: '#DCEBE6', colorBgTextHover: '#E7F1ED', colorBgTextActive: '#DCEBE6', colorTextDisabled: '#5A6F6A',
        colorBorder: '#D7E3DF', colorLink: '#0B6E75', colorLinkHover: '#0F8A92',
        colorFillAlter: '#E7F1ED', colorPrimaryBg: '#E7F1ED', colorPrimaryBorder: '#B8D5CC',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 44,
        fontSize: 15, fontSizeSM: 13, lineHeight: 1.6,
        fontFamily: "'Manrope', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
      },
      components: {
        Button: { fontWeight: 700, primaryShadow: '0 8px 20px rgba(184,131,42,.20)', controlHeight: 44, defaultColor: '#1B2B28', defaultBorderColor: '#D7E3DF', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#E7F1ED', itemSelectedColor: '#0B6E75' },
        Menu: { itemSelectedBg: '#E7F1ED', itemSelectedColor: '#1B2B28', itemHoverColor: '#0F8A92' },
        Tabs: { itemSelectedColor: '#0B6E75', itemHoverColor: '#0F8A92', inkBarColor: '#C9A227' }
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
