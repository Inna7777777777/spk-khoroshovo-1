import type { FastifyInstance } from 'fastify';
const CACHE_TTL_MS = 20 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8_000;
type AvailableWeather = {
 status:'available'; location:{latitude:number;longitude:number}; fetchedAt:string;
 current:{temperatureC:number;windSpeedKmh:number;precipitationMm:number;snowfallCm:number};
 daily:Array<{date:string;minC:number;maxC:number;precipitationMm:number;rainMm:number;snowfallCm:number;maxWindKmh:number;weatherCode:number}>;
 flags:{frost:boolean;strongWind:boolean;snowOrRain:boolean;snowfall:boolean;rain:boolean}; sourceAvailable:true;
};
type UnavailableWeather = {status:'unavailable';location:{latitude:number;longitude:number};fetchedAt:string;current:null;daily:[];flags:null;sourceAvailable:false};
export type WeatherSnapshot = AvailableWeather | UnavailableWeather;
let cache:{expiresAt:number;value:AvailableWeather}|null=null;
function coordinates(){
 const latitude=Number(process.env.SPK_LAT??'55.141700'),longitude=Number(process.env.SPK_LON??'38.814400');
 if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude < -90||latitude>90||longitude < -180||longitude>180)throw new Error('SPK_COORDINATES_MISSING_OR_INVALID');
 return {latitude,longitude};
}
export async function getSpkWeather(now=Date.now()):Promise<AvailableWeather>{
 if(cache&&cache.expiresAt>now)return cache.value;
 const location=coordinates(),url=new URL('https://api.open-meteo.com/v1/forecast');
 url.search=new URLSearchParams({latitude:String(location.latitude),longitude:String(location.longitude),current:'temperature_2m,wind_speed_10m,precipitation,snowfall',daily:'temperature_2m_min,temperature_2m_max,precipitation_sum,rain_sum,snowfall_sum,wind_speed_10m_max,weather_code',forecast_days:'7',timezone:'Europe/Moscow',wind_speed_unit:'kmh'}).toString();
 const response=await fetch(url,{signal:AbortSignal.timeout(REQUEST_TIMEOUT_MS),headers:{accept:'application/json'}});
 if(!response.ok)throw new Error('WEATHER_PROVIDER_UNAVAILABLE');
 const raw=await response.json() as {current?:{temperature_2m?:number;wind_speed_10m?:number;precipitation?:number;snowfall?:number};daily?:{time?:string[];temperature_2m_min?:number[];temperature_2m_max?:number[];precipitation_sum?:number[];rain_sum?:number[];snowfall_sum?:number[];wind_speed_10m_max?:number[];weather_code?:number[]}};
 const current=raw.current,daily=raw.daily;
 const arrays=[daily?.temperature_2m_min,daily?.temperature_2m_max,daily?.precipitation_sum,daily?.rain_sum,daily?.snowfall_sum,daily?.wind_speed_10m_max,daily?.weather_code];
 const currentValues=[current?.temperature_2m,current?.wind_speed_10m,current?.precipitation,current?.snowfall];
 if(!current||currentValues.some(v=>typeof v!=='number'||!Number.isFinite(v))||!daily?.time||daily.time.length!==7||daily.time.some(v=>typeof v!=='string'||!/^\\d{4}-\\d{2}-\\d{2}$/.test(v))||arrays.some(values=>!Array.isArray(values)||values.length!==7||values.some(v=>typeof v!=='number'||!Number.isFinite(v))))throw new Error('WEATHER_PROVIDER_INVALID_RESPONSE');
 const forecast=daily.time.map((date,i)=>({date,minC:daily.temperature_2m_min![i]!,maxC:daily.temperature_2m_max![i]!,precipitationMm:daily.precipitation_sum![i]!,rainMm:daily.rain_sum![i]!,snowfallCm:daily.snowfall_sum![i]!,maxWindKmh:daily.wind_speed_10m_max![i]!,weatherCode:daily.weather_code![i]!}));
 const c={temperatureC:current.temperature_2m!,windSpeedKmh:current.wind_speed_10m!,precipitationMm:current.precipitation!,snowfallCm:current.snowfall!};
 const value:AvailableWeather={status:'available',location,fetchedAt:new Date(now).toISOString(),current:c,daily:forecast,sourceAvailable:true,flags:{frost:c.temperatureC<=0||forecast.some(d=>d.minC<=0),strongWind:c.windSpeedKmh>=40||forecast.some(d=>d.maxWindKmh>=40),snowfall:c.snowfallCm>0||forecast.some(d=>d.snowfallCm>0),rain:c.precipitationMm>0||forecast.some(d=>d.rainMm>0),snowOrRain:c.precipitationMm>0||c.snowfallCm>0||forecast.some(d=>d.precipitationMm>0)}};
 cache={value,expiresAt:now+CACHE_TTL_MS};return value;
}
export async function getSpkWeatherSafe():Promise<WeatherSnapshot>{
 try{return await getSpkWeather();}catch{let location:{latitude:number;longitude:number};try{location=coordinates();}catch{location={latitude:55.141700,longitude:38.814400};}return {status:'unavailable',location,fetchedAt:new Date().toISOString(),current:null,daily:[],flags:null,sourceAvailable:false};}
}
export function registerWeatherRoutes(app:FastifyInstance){app.get('/api/weather',async()=>getSpkWeatherSafe());}
