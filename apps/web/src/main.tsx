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
        colorText: '#0D5463', colorTextSecondary: '#2B6672', colorTextTertiary: '#2B6672',
        colorBgLayout: '#F4FCFD', colorBgContainer: '#FFFFFF', colorTextLightSolid: '#FFFFFF', colorFill: '#E6F7F8', colorFillSecondary: '#F3FBFC', colorTextDisabled: '#2B6672',
        colorBorder: '#CFF5F8', colorLink: '#127E8C', colorLinkHover: '#19B5C8',
        colorFillAlter: '#CFF5F8', colorPrimaryBg: '#FDF6E7', colorPrimaryBorder: '#D89E36',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 48,
        fontSize: 17, fontSizeSM: 14, lineHeight: 1.65,
        fontFamily: 'Manrope, Inter, system-ui, sans-serif'
      },
      components: {
        Button: { fontWeight: 800, primaryShadow: '0 8px 20px rgba(25,181,200,.22)', controlHeight: 48, defaultColor: '#0E8FA3', defaultBorderColor: '#CFF5F8', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#CFF5F8', itemSelectedColor: '#0D5463' },
        Menu: { itemSelectedBg: '#F6D884', itemSelectedColor: '#0D5463', itemHoverColor: '#19B5C8' },
        Tabs: { itemSelectedColor: '#127E8C', itemHoverColor: '#19B5C8', inkBarColor: '#D89E36' }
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
