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
      token: { colorPrimary: '#0F8A92', colorInfo: '#0B6E75', colorSuccess: '#0F8A92', colorWarning: '#B4690E', colorError: '#B4690E', colorText: '#122628', colorTextSecondary: '#3B5254', colorBgLayout: '#FAF7F0', colorBgContainer: '#FFFFFF', colorBorder: '#CFE3E2', colorLink: '#8F5108', colorLinkHover: '#B4690E', colorFillAlter: '#EBF7F6', colorPrimaryBg: '#EBF7F6', colorPrimaryBorder: '#0F8A92', borderRadius: 14, borderRadiusLG: 20, controlHeight: 44, fontSize: 16, fontSizeSM: 14, lineHeight: 1.65, fontFamily: 'Manrope, Inter, system-ui, sans-serif' },
      components: { Button: { fontWeight: 700, primaryShadow: '0 8px 20px rgba(15,138,146,.14)', controlHeight: 44, defaultColor: '#0B6E75', defaultBorderColor: '#CFE3E2' }, Card: { headerFontSize: 17 }, Segmented: { itemSelectedBg: '#EBF7F6', itemSelectedColor: '#0B6E75' }, Menu: { itemSelectedBg: '#EBF7F6', itemSelectedColor: '#0B6E75', itemHoverColor: '#0B6E75' }, Tabs: { itemSelectedColor: '#0B6E75', itemHoverColor: '#0F8A92', inkBarColor: '#0F8A92' } },
    }}><App /></ConfigProvider>
  </React.StrictMode>
);

if (import.meta.env.VITE_DATA_SOURCE === 'static' && rootElement.hasChildNodes()) {
  hydrateRoot(rootElement, application);
} else {
  createRoot(rootElement).render(application);
}
