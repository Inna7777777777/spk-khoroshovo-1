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
        colorPrimary: '#176B67', colorPrimaryHover: '#0F5753', colorPrimaryActive: '#0B4845', colorInfo: '#176B67', colorSuccess: '#2D746B',
        colorWarning: '#D4A03C', colorError: '#C23B3B',
        colorText: '#173F3A', colorTextSecondary: '#60746E', colorTextTertiary: '#60746E',
        colorBgBase: '#FFFFFF', colorBgLayout: '#F6F5EF', colorBgContainer: '#FFFFFF', colorBgElevated: '#FFFFFF', colorTextLightSolid: '#FFFFFF',
        colorFill: '#E8F0EC', colorFillSecondary: '#DFEAE5', colorBgTextHover: '#E8F0EC', colorBgTextActive: '#DFEAE5', colorTextDisabled: '#60746E',
        colorBorder: '#D7DDD3', colorLink: '#0F5753', colorLinkHover: '#0B4845',
        colorFillAlter: '#EEF2EC', colorPrimaryBg: '#E8F0EC', colorPrimaryBorder: '#C9D8D0',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 44,
        fontSize: 15, fontSizeSM: 13, lineHeight: 1.6,
        fontFamily: "'Manrope', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
      },
      components: {
        Button: { fontWeight: 700, primaryShadow: '0 8px 20px rgba(184,131,42,.20)', controlHeight: 44, defaultColor: '#173F3A', defaultBorderColor: '#176B67', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#E8F0EC', itemSelectedColor: '#0B4845' },
        Menu: { itemSelectedBg: '#E6F7F8', itemSelectedColor: '#173F3A', itemHoverColor: '#0F5753' },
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
