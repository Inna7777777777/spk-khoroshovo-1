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
import { dataAdapter, initializeRuntimeConfig } from './lib/dataAdapter';

async function startApplication() {
await initializeRuntimeConfig();
const { default: App } = await import('./App');
const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('SPK_APP_ROOT_NOT_FOUND');

const application = (
  <React.StrictMode>
    <ConfigProvider locale={ruRU} theme={{
      token: { colorPrimary: '#9E6E2B', colorInfo: '#0D949C', colorSuccess: '#0D949C', colorWarning: '#B36207', colorError: '#B36207', colorText: '#0B2224', colorTextSecondary: '#264245', colorBgLayout: '#A8EBE6', colorBgContainer: '#FFFFFF', colorBorder: '#C8DDD9', colorLink: '#8C6226', colorLinkHover: '#A87732', colorFillAlter: '#E6F8F6', colorPrimaryBg: '#FBF5E8', colorPrimaryBorder: '#B36207', borderRadius: 14, borderRadiusLG: 20, controlHeight: 48, fontSize: 17, fontSizeSM: 14, lineHeight: 1.65, fontFamily: 'Manrope, Inter, system-ui, sans-serif' },
      components: { Button: { fontWeight: 800, primaryShadow: '0 5px 14px rgba(122,84,30,.22)', controlHeight: 48, defaultColor: '#0E545A', defaultBorderColor: '#BCD7D4' }, Card: { headerFontSize: 18 }, Segmented: { itemSelectedBg: '#E7F6F4', itemSelectedColor: '#0D949C' }, Menu: { itemSelectedBg: '#E7F6F4', itemSelectedColor: '#0D949C', itemHoverColor: '#8C6226' }, Tabs: { itemSelectedColor: '#0D949C', itemHoverColor: '#8C6226', inkBarColor: '#C79248' } },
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
