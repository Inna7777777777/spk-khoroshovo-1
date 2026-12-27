export type WeatherData = {
  status: 'available';
  fetchedAt?: string;
  current: { temperatureC: number; windSpeedKmh: number; precipitationMm: number; snowfallCm?: number };
  daily: Array<{date:string;minC:number;maxC:number;precipitationMm:number;rainMm?:number;snowfallCm:number;maxWindKmh:number;weatherCode?:number}>;
  sourceAvailable: boolean;
  flags?: { frost?: boolean; strongWind?: boolean; snowOrRain?: boolean; snowfall?: boolean; rain?: boolean };
};

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function mapWeatherPayload(value: unknown): WeatherData | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (raw.status !== 'available' || !raw.current || typeof raw.current !== 'object') return null;
  const current = raw.current as Record<string, unknown>;
  const temperatureC = current.temperatureC;
  const windSpeedKmh = current.windSpeedKmh;
  const precipitationMm = current.precipitationMm;
  if (!finite(temperatureC) || !finite(windSpeedKmh) || !finite(precipitationMm)) return null;
  if (current.snowfallCm !== undefined && !finite(current.snowfallCm)) return null;
  const daily = Array.isArray(raw.daily) ? raw.daily.filter((day): day is Record<string, unknown> =>
    Boolean(day && typeof day === 'object') &&
    typeof (day as Record<string, unknown>).date === 'string' &&
    [ (day as Record<string, unknown>).minC, (day as Record<string, unknown>).maxC,
      (day as Record<string, unknown>).precipitationMm, (day as Record<string, unknown>).snowfallCm,
      (day as Record<string, unknown>).maxWindKmh ].every(finite) &&
    ((day as Record<string, unknown>).rainMm === undefined || finite((day as Record<string, unknown>).rainMm)) &&
    ((day as Record<string, unknown>).weatherCode === undefined || finite((day as Record<string, unknown>).weatherCode))
  ) : [];
  const flags = raw.flags && typeof raw.flags === 'object' ? raw.flags as Record<string, unknown> : undefined;
  return {
    status: 'available',
    fetchedAt: typeof raw.fetchedAt === 'string' ? raw.fetchedAt : undefined,
    sourceAvailable: raw.sourceAvailable === true,
    current: {
      temperatureC, windSpeedKmh, precipitationMm,
      ...(finite(current.snowfallCm) ? { snowfallCm: current.snowfallCm } : {}),
    },
    daily: daily.map(day => ({
      date: day.date as string,
      minC: day.minC as number,
      maxC: day.maxC as number,
      precipitationMm: day.precipitationMm as number,
      ...(finite(day.rainMm) ? { rainMm: day.rainMm } : {}),
      snowfallCm: day.snowfallCm as number,
      maxWindKmh: day.maxWindKmh as number,
      ...(finite(day.weatherCode) ? { weatherCode: day.weatherCode } : {}),
    })),
    flags: flags ? {
      frost: Boolean(flags.frost), strongWind: Boolean(flags.strongWind),
      snowOrRain: Boolean(flags.snowOrRain), snowfall: Boolean(flags.snowfall), rain: Boolean(flags.rain),
    } : undefined,
  };
}
