import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readPublicJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

test('public registry statistics preserve the approved 267/16 split across 283 planned plots', () => {
  const landing = readPublicJson('../../public/data/landing.json');
  const stats = landing.territoryStats;
  assert.equal(stats.plannedPlots, 283);
  assert.equal(stats.ownedPlots, 267);
  assert.equal(stats.unownedPlots, 16);
  assert.equal(stats.ownedPlots + stats.unownedPlots, stats.plannedPlots);
});

test('public contribution policy keeps the approved amounts and reserve rule', () => {
  const landing = readPublicJson('../../public/data/landing.json');
  assert.deepEqual(landing.contributionsPolicy, {
    period: '2025–2026 гг. (12 мес.; принятая и действующая смета)',
    membershipFeeMonthRub: 1000,
    membershipFeeYearRub: 12000,
    membershipDueDay: 'Ежемесячно, не позднее 10-го числа следующего месяца (п. 6.3 Устава)',
    targetFeeYearRub: 5000,
    entranceFeeRub: 1000,
    shareFeeRub: 200000,
    reserveFundRule: '15% от паевого взноса (п. 5.8 Устава)',
    electricityDueDay: 'Ежемесячно до 15-го числа следующего месяца (п. 6.5 Устава)',
  });
});

test('public helper contacts remain privacy-safe and do not publish personal phone numbers', () => {
  const landing = readPublicJson('../../public/data/landing.json');
  assert.ok(Array.isArray(landing.localHelpers));
  for (const helper of landing.localHelpers) {
    assert.equal(typeof helper.contact, 'string');
    assert.doesNotMatch(helper.contact, /(?:\+7|8)\s*[\d(][\d\s()-]{8,}/);
  }
});

test('public gate-camera section points users to the authenticated cabinet without embedding a live feed', () => {
  const source = readFileSync(new URL('../components/PublicLanding.tsx', import.meta.url), 'utf8');
  const sectionStart = source.indexOf('id="gate-cameras"');
  assert.notEqual(sectionStart, -1, 'public gate-camera information section must remain present');
  const sectionEnd = source.indexOf('</section>', sectionStart);
  assert.notEqual(sectionEnd, -1, 'public gate-camera information section must be closed');
  const section = source.slice(sectionStart, sectionEnd);
  assert.match(section, /в личном кабинете после авторизации/i);
  assert.doesNotMatch(section, /<iframe\b|<video\b|rtsp:\/\//i);
});
