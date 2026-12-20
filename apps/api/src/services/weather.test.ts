import test from 'node:test';
import assert from 'node:assert/strict';
import { getSpkWeatherSafe } from './weather.js';
test('provider errors return unavailable without fabricated readings', async () => {
 const originalFetch=globalThis.fetch; globalThis.fetch=async()=>new Response('',{status:503});
 try { const result=await getSpkWeatherSafe(); assert.equal(result.status,'unavailable'); assert.equal(result.current,null); assert.deepEqual(result.daily,[]); }
 finally { globalThis.fetch=originalFetch; }
});
