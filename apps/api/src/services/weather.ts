import type { FastifyInstance } from 'fastify';

const CACHE_TTL_MS = 30 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8_000;
type WeatherSnapshot = {
  location: { latitude: number; longitude: number };
  fetchedAt: string;
  current: { temperatureC: number; windSpeedKmh: number; precipitationMm: number; snowfallCm: number };
  daily: Array<{ date: string; minC: number; maxC: number; precipitationMm: number; rainMm: number; snowfallCm: number; maxWindKmh: number; weatherCode: number }>;
  flags: { frost: boolean; strongWind: boolean; snowOrRain: boolean; snowfall: boolean; rain: boolean };
  sourceAvailable?: boolean;
  fallbackUrl?: string;
};
let cache: { expiresAt: number; value: WeatherSnapshot } | null = null;

function coordinates() {
  const latitude = Number(process.env.SPK_LAT ?? '55.1417');
  const longitude = Number(process.env.SPK_LON ?? '38.8144');
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new Error('SPK_COORDINATES_MISSING_OR_INVALID');
  }
  return { latitude, longitude };
}

export async function getSpkWeather(now = Date.now()): Promise<WeatherSnapshot> {
  if (cache && cache.expiresAt > now) return cache.value;
  const location = coordinates();
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: String(location.latitude), longitude: String(location.longitude),
    current: 'temperature_2m,wind_speed_10m,precipitation,snowfall',
    daily: 'temperature_2m_min,temperature_2m_max,precipitation_sum,rain_sum,snowfall_sum,wind_speed_10m_max,weather_code',
    forecast_days: '7', timezone: 'auto', wind_speed_unit: 'kmh',
  }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error('WEATHER_PROVIDER_UNAVAILABLE');
  const raw = await response.json() as {
    current?: { temperature_2m?: number; wind_speed_10m?: number; precipitation?: number; snowfall?: number };
    daily?: { time?: string[]; temperature_2m_min?: number[]; temperature_2m_max?: number[]; precipitation_sum?: number[]; rain_sum?: number[]; snowfall_sum?: number[]; wind_speed_10m_max?: number[]; weather_code?: number[] };
  };
  const current = raw.current;
  const daily = raw.daily;
  if (!current || !daily?.time || daily.time.length !== 7) throw new Error('WEATHER_PROVIDER_INVALID_RESPONSE');
  const values = (items: number[] | undefined) => items ?? [];
  const forecast = daily.time.map((date, index) => ({
    date, minC: values(daily.temperature_2m_min)[index] ?? 0, maxC: values(daily.temperature_2m_max)[index] ?? 0,
    precipitationMm: values(daily.precipitation_sum)[index] ?? 0, rainMm: values(daily.rain_sum)[index] ?? 0,
    snowfallCm: values(daily.snowfall_sum)[index] ?? 0, maxWindKmh: values(daily.wind_speed_10m_max)[index] ?? 0,
    weatherCode: values(daily.weather_code)[index] ?? 0,
  }));
  const currentData = {
    temperatureC: current.temperature_2m ?? 0, windSpeedKmh: current.wind_speed_10m ?? 0,
    precipitationMm: current.precipitation ?? 0, snowfallCm: current.snowfall ?? 0,
  };
  const value: WeatherSnapshot = {
    location, fetchedAt: new Date(now).toISOString(), current: currentData, daily: forecast,
    flags: {
      frost: currentData.temperatureC <= 0 || forecast.some((day) => day.minC <= 0),
      strongWind: currentData.windSpeedKmh >= 40 || forecast.some((day) => day.maxWindKmh >= 40),
      snowfall: currentData.snowfallCm > 0 || forecast.some((day) => day.snowfallCm > 0),
      rain: currentData.precipitationMm > 0 || forecast.some((day) => day.rainMm > 0),
      snowOrRain: currentData.precipitationMm > 0 || currentData.snowfallCm > 0 || forecast.some((day) => day.precipitationMm > 0),
    },
  };
  cache = { value, expiresAt: now + CACHE_TTL_MS };
  return value;
}

export async function getSpkWeatherSafe(): Promise<WeatherSnapshot> {
  try { return { ...(await getSpkWeather()), sourceAvailable: true }; }
  catch {
    if (cache) return { ...cache.value, sourceAvailable: false, fallbackUrl: 'https://yandex.ru/pogoda/?lat=55.1417&lon=38.8144' };
    return {
      location: { latitude: Number(process.env.SPK_LAT ?? '55.1417'), longitude: Number(process.env.SPK_LON ?? '38.8144') },
      fetchedAt: new Date().toISOString(),
      current: { temperatureC: 0, windSpeedKmh: 0, precipitationMm: 0, snowfallCm: 0 },
      daily: [], flags: { frost: false, strongWind: false, snowOrRain: false, snowfall: false, rain: false },
      sourceAvailable: false, fallbackUrl: 'https://yandex.ru/pogoda/?lat=55.1417&lon=38.8144',
    };
  }
}

export function registerWeatherRoutes(app: FastifyInstance) {
  app.get('/api/weather', async () => getSpkWeatherSafe());
}
