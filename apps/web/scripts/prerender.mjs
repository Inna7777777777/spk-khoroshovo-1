import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

const root = process.cwd();
const readJson = async (name) => JSON.parse(await readFile(resolve(root, 'public/data', name), 'utf8'));
const [
  landing, infrastructure, announcements, meetings, messengers, accessPoints, weatherFallback,
] = await Promise.all([
  readJson('landing.json'), readJson('infrastructure.json'), readJson('announcements.json'),
  readJson('meetings.json'), readJson('messengers.json'), readJson('access-points.json'),
  readJson('weather-fallback.json'),
]);

const normaliseMeetings = (items) => items.map((item) => ({
  id: item.id, title: item.title,
  date: item.startsAt ? new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' }).format(new Date(item.startsAt)) : (item.date ?? 'Дата не указана'),
  detail: item.form ?? item.quorum, startsAt: item.startsAt,
}));

const server = await createServer({ configFile: resolve(root, 'vite.config.ts'), optimizeDeps: { noDiscovery: true, include: [], entries: [] }, server: { middlewareMode: true }, appType: 'custom' });
try {
  const [{ default: PublicLanding }, { BUDGET_PERIODS, calculateBudgetPeriod }] = await Promise.all([
    server.ssrLoadModule('/src/components/PublicLanding.tsx'),
    server.ssrLoadModule('/src/lib/dataAdapter.ts'),
  ]);
  const budgetPeriods = Object.fromEntries(Object.keys(BUDGET_PERIODS).map((periodId) => [
    periodId,
    { membership: calculateBudgetPeriod(periodId, []), target: calculateBudgetPeriod(periodId, []) },
  ]));
  const initialData = {
    content: { ...landing, infrastructure, budget: [], targetBudget: [], budgetPeriods, accessPoints, messengerLinks: messengers },
    announcements, meetings: normaliseMeetings(meetings), weather: null,
    weatherFallback: weatherFallback.message, updatedAt: new Date().toISOString(),
  };
  const markup = renderToString(React.createElement(PublicLanding, { onLogin: () => {}, initialData, apiEnabled: (process.env.VITE_DATA_SOURCE ?? 'static') !== 'static' }));
  const htmlPath = resolve(root, 'dist/index.html');
  const html = await readFile(htmlPath, 'utf8');
  const safeInitialData = JSON.stringify(initialData).replace(/</g, '\\u003c');
  const initialDataScript = `<script>window.__SPK_PUBLIC_INITIAL_DATA__=${safeInitialData};</script>`;
  const withData = html.replace('</body>', `${initialDataScript}</body>`);
  const prerendered = withData.replace('<div id="root"></div>', `<div id="root">${markup}</div>`);
  if (prerendered === html) throw new Error('Не найден root placeholder в dist/index.html');
  await writeFile(htmlPath, prerendered, 'utf8');
  console.log(`Prerender complete: ${markup.length} HTML chars inserted into dist/index.html`);
} finally {
  await server.close();
}
