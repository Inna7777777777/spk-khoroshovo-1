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
import './light-premium.css';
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
        colorPrimary: '#3DB8C0', colorPrimaryHover: '#2A9AA3', colorPrimaryActive: '#1A7A82', colorInfo: '#1A7A82', colorSuccess: '#1A7A82',
        colorWarning: '#C98A12', colorError: '#C23B3B',
        colorText: '#0A3D42', colorTextSecondary: '#3D5C62', colorTextTertiary: '#3D5C62',
        colorBgBase: '#FFFFFF', colorBgLayout: '#F3FBFC', colorBgContainer: '#FFFFFF', colorTextLightSolid: '#FFFFFF',
        colorFill: '#E6F7F8', colorFillSecondary: '#EAF7F8', colorTextDisabled: '#3D5C62',
        colorBorder: '#C5E4E7', colorLink: '#1A7A82', colorLinkHover: '#2A9AA3',
        colorFillAlter: '#EAF7F8', colorPrimaryBg: '#E6F7F8', colorPrimaryBorder: '#C5E4E7',
        borderRadius: 16, borderRadiusLG: 22, controlHeight: 44,
        fontSize: 15, fontSizeSM: 13, lineHeight: 1.6,
        fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
      },
      components: {
        Button: { fontWeight: 700, primaryShadow: '0 6px 18px rgba(10,61,66,.12)', controlHeight: 44, defaultColor: '#0A3D42', defaultBorderColor: '#C5E4E7', defaultBg: '#FFFFFF' },
        Card: { headerFontSize: 18 },
        Segmented: { itemSelectedBg: '#F8EBD0', itemSelectedColor: '#0A3D42' },
        Menu: { itemSelectedBg: '#E6F7F8', itemSelectedColor: '#0A3D42', itemHoverColor: '#1A7A82' },
        Tabs: { itemSelectedColor: '#0A3D42', itemHoverColor: '#1A7A82', inkBarColor: '#D4A03C' }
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
