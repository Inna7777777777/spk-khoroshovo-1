import React from 'react';
import ReactDOM from 'react-dom/client';
import { ConfigProvider } from 'antd';
import ruRU from 'antd/locale/ru_RU';
import App from './App';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import './styles.css';
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><ConfigProvider locale={ruRU} theme={{ token: { colorPrimary: '#315f4a', borderRadius: 10, fontFamily: 'Manrope, Inter, system-ui, sans-serif' } }}><App /></ConfigProvider></React.StrictMode>,
);
