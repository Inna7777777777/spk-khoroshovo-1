import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import ruRU from 'antd/locale/ru_RU';
import App from './App';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('SPK_APP_ROOT_NOT_FOUND');

const application = (
  <React.StrictMode>
    <ConfigProvider locale={ruRU} theme={{
      token: { colorPrimary: '#B36207', colorInfo: '#096970', colorSuccess: '#096970', colorWarning: '#B36207', colorError: '#B36207', colorText: '#0B2224', colorTextSecondary: '#264245', colorBgLayout: '#FBF5E8', colorBgContainer: '#FFFFFF', colorBorder: '#DFC496', colorLink: '#9A5306', colorLinkHover: '#C46E0A', colorFillAlter: '#E6F8F6', colorPrimaryBg: '#FBF5E8', colorPrimaryBorder: '#B36207', borderRadius: 14, borderRadiusLG: 20, controlHeight: 48, fontSize: 17, fontSizeSM: 14, lineHeight: 1.65, fontFamily: 'Manrope, Inter, system-ui, sans-serif' },
      components: { Button: { fontWeight: 800, primaryShadow: '0 8px 22px rgba(154,83,6,.24)', controlHeight: 48, defaultColor: '#9A5306', defaultBorderColor: '#DFC496' }, Card: { headerFontSize: 18 }, Segmented: { itemSelectedBg: '#FBF5E8', itemSelectedColor: '#9A5306' }, Menu: { itemSelectedBg: '#FBF5E8', itemSelectedColor: '#9A5306', itemHoverColor: '#C46E0A' }, Tabs: { itemSelectedColor: '#9A5306', itemHoverColor: '#C46E0A', inkBarColor: '#B36207' } },
    }}><App /></ConfigProvider>
  </React.StrictMode>
);

if (import.meta.env.VITE_DATA_SOURCE === 'static' && rootElement.hasChildNodes()) {
  hydrateRoot(rootElement, application);
} else {
  createRoot(rootElement).render(application);
}
