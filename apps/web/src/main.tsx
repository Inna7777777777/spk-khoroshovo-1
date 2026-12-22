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
        colorPrimary: '#19B5C8', colorPrimaryHover: '#5CE1EC', colorPrimaryActive: '#127E8C', colorInfo: '#127E8C', colorSuccess: '#127E8C',
        colorWarning: '#D89E36', colorError: '#B42318',
        colorText: '#0B3B45', colorTextSecondary: '#2B6672', colorTextTertiary: '#2B6672',
        colorBgLayout: '#F4FCFD', colorBgContainer: '#FFFFFF', colorTextLightSolid: '#0B3B45', colorFill: '#E6F7F8', colorFillSecondary: '#F3FBFC', colorTextDisabled: '#3D6B70',
        colorBorder: '#CFF5F8', colorLink: '#127E8C', colorLinkHover: '#19B5C8',
        colorFillAlter: '#E6F7F8', colorPrimaryBg: '#FBF3E4', colorPrimaryBorder: '#D89E36',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 48,
        fontSize: 17, fontSizeSM: 14, lineHeight: 1.65,
        fontFamily: 'Manrope, Inter, system-ui, sans-serif'
      },
      components: {
        Button: { fontWeight: 800, primaryShadow: '0 8px 20px rgba(26,122,130,.18)', controlHeight: 48, defaultColor: '#0B3B45', defaultBorderColor: '#D89E36', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#E6F7F8', itemSelectedColor: '#0B3B45' },
        Menu: { itemSelectedBg: '#F6D884', itemSelectedColor: '#0B3B45', itemHoverColor: '#19B5C8' },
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
