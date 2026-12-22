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
      token: {
        colorPrimary: '#14B8CC', colorPrimaryHover: '#67E8F9', colorPrimaryActive: '#0F8496', colorInfo: '#0F8496', colorSuccess: '#0F8496',
        colorWarning: '#C48822', colorError: '#B42318',
        colorText: '#0D5463', colorTextSecondary: '#397987', colorTextTertiary: '#397987',
        colorBgLayout: '#F4FCFE', colorBgContainer: '#FFFFFF', colorTextLightSolid: '#FFFFFF', colorFill: '#E6F7F8', colorFillSecondary: '#F3FBFC', colorTextDisabled: '#3D6B70',
        colorBorder: '#D4F6FA', colorLink: '#0F8496', colorLinkHover: '#14B8CC',
        colorFillAlter: '#E6F7F8', colorPrimaryBg: '#D4F6FA', colorPrimaryBorder: '#D89E36',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 48,
        fontSize: 17, fontSizeSM: 14, lineHeight: 1.65,
        fontFamily: 'Manrope, Inter, system-ui, sans-serif'
      },
      components: {
        Button: { fontWeight: 800, primaryShadow: '0 7px 18px rgba(168,111,20,.28)', controlHeight: 48, defaultColor: '#0D5463', defaultBorderColor: '#D89E36', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#D4F6FA', itemSelectedColor: '#0D5463' },
        Menu: { itemSelectedBg: '#C98D26', itemSelectedColor: '#FFFFFF', itemHoverColor: '#14B8CC' },
        Tabs: { itemSelectedColor: '#0F8496', itemHoverColor: '#14B8CC', inkBarColor: '#D89E36' }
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
