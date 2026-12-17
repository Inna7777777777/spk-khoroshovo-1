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
      token: { colorPrimary: '#0F8A92', colorInfo: '#0B6E75', colorSuccess: '#0F8A92', colorWarning: '#D48A29', colorError: '#B6473C', colorText: '#1A2422', colorTextSecondary: '#4A5D58', colorBgLayout: '#FAF7F0', colorBgContainer: '#FFFFFF', colorBorder: '#D7E8E6', borderRadius: 14, borderRadiusLG: 20, controlHeight: 42, fontFamily: 'Manrope, Inter, system-ui, sans-serif' },
      components: { Button: { fontWeight: 700, primaryShadow: '0 8px 20px rgba(15,138,146,.18)' }, Card: { headerFontSize: 16 }, Segmented: { itemSelectedBg: '#E2F4F3', itemSelectedColor: '#0B6E75' } },
    }}><App /></ConfigProvider>
  </React.StrictMode>
);

if (import.meta.env.VITE_DATA_SOURCE === 'static' && rootElement.hasChildNodes()) {
  hydrateRoot(rootElement, application);
} else {
  createRoot(rootElement).render(application);
}
