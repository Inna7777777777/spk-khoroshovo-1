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
      token: { colorPrimary: '#176B4B', colorInfo: '#287F86', colorSuccess: '#23845D', colorWarning: '#B7791F', colorError: '#B6473C', colorText: '#17251F', colorTextSecondary: '#53645B', colorBgLayout: '#F8F6EF', colorBgContainer: '#FFFFFF', colorBorder: '#E3E7DF', borderRadius: 14, borderRadiusLG: 20, controlHeight: 42, fontFamily: 'Manrope, Inter, system-ui, sans-serif' },
      components: { Button: { fontWeight: 700, primaryShadow: '0 8px 20px rgba(23,107,75,.18)' }, Card: { headerFontSize: 16 }, Segmented: { itemSelectedBg: '#E4F3EB', itemSelectedColor: '#14583F' } },
    }}><App /></ConfigProvider>
  </React.StrictMode>
);

if (import.meta.env.VITE_DATA_SOURCE === 'static' && rootElement.hasChildNodes()) {
  hydrateRoot(rootElement, application);
} else {
  createRoot(rootElement).render(application);
}
