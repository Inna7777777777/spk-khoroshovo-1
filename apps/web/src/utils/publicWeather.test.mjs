import test from 'node:test';
import assert from 'node:assert/strict';
import { mapWeatherPayload } from './publicWeather.ts';

const valid = {
  status: 'available',
  fetchedAt: '2026-12-27T10:00:00.000Z',
  sourceAvailable: true,
  current: { temperatureC: -2, windSpeedKmh: 8, precipitationMm: 0, snowfallCm: 0 },
  daily: [{ date: '2026-12-27', minC: -4, maxC: 1, precipitationMm: 0, rainMm: 0, snowfallCm: 0, maxWindKmh: 12, weatherCode: 3 }],
  flags: { frost: true, strongWind: false, snowOrRain: false, snowfall: false, rain: false },
};

test('maps a valid available weather payload and keeps Moscow display timestamp source', () => {
  const mapped = mapWeatherPayload(valid);
  assert.equal(mapped?.status, 'available');
  assert.equal(mapped?.current.temperatureC, -2);
  assert.equal(mapped?.fetchedAt, valid.fetchedAt);
  assert.equal(mapped?.daily.length, 1);
});

test('rejects unavailable payloads and non-finite current measurements', () => {
  assert.equal(mapWeatherPayload({ ...valid, status: 'unavailable' }), null);
  assert.equal(mapWeatherPayload({ ...valid, current: { ...valid.current, temperatureC: Number.NaN } }), null);
  assert.equal(mapWeatherPayload({ ...valid, current: { ...valid.current, windSpeedKmh: Number.POSITIVE_INFINITY } }), null);
});

test('rejects non-finite optional current snowfall and filters invalid optional forecast values', () => {
  assert.equal(mapWeatherPayload({ ...valid, current: { ...valid.current, snowfallCm: Number.NaN } }), null);
  const mapped = mapWeatherPayload({ ...valid, daily: [
    ...valid.daily,
    { ...valid.daily[0], date: '2026-12-28', rainMm: Number.POSITIVE_INFINITY },
    { ...valid.daily[0], date: '2026-12-29', weatherCode: Number.NaN },
  ] });
  assert.equal(mapped?.daily.length, 1);
});
