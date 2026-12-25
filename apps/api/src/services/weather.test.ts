import test from 'node:test';
import assert from 'node:assert/strict';
import { getSpkWeatherSafe } from './weather.js';
test('provider errors return unavailable without fabricated readings', async () => {
 const originalFetch=globalThis.fetch; globalThis.fetch=async()=>new Response('',{status:503});
 try { const result=await getSpkWeatherSafe(); assert.equal(result.status,'unavailable'); assert.equal(result.current,null); assert.deepEqual(result.daily,[]); }
 finally { globalThis.fetch=originalFetch; }
});

test('Open-Meteo response is cached for 15 minutes and refreshed after expiry', async () => {
 const originalFetch=globalThis.fetch;
 let calls=0;
 const days=Array.from({length:7},(_,i)=>'2026-12-'+String(i+1).padStart(2,'0'));
 const payload={
  current:{temperature_2m:-2,wind_speed_10m:12,precipitation:0,snowfall:0},
  daily:{
   time:days,
   temperature_2m_min:days.map(()=>-5),
   temperature_2m_max:days.map(()=>1),
   precipitation_sum:days.map(()=>0),
   rain_sum:days.map(()=>0),
   snowfall_sum:days.map(()=>0),
   wind_speed_10m_max:days.map(()=>20),
   weather_code:days.map(()=>0),
  },
 };
 globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify(payload),{status:200,headers:{'Content-Type':'application/json'}});};
 try {
  const { getSpkWeather } = await import('./weather.js');
  const start=Date.UTC(2026,11,1);
  const first=await getSpkWeather(start);
  const cached=await getSpkWeather(start+14*60*1000);
  assert.equal(calls,1);
  assert.equal(cached.fetchedAt,first.fetchedAt);
  await getSpkWeather(start+16*60*1000);
  assert.equal(calls,2);
 } finally { globalThis.fetch=originalFetch; }
});
