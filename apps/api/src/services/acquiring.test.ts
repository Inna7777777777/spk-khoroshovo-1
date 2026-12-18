import { createHmac } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { afterEach, test } from 'node:test';
import { createAcquiringProvider } from './acquiring/index.js';

const keys = ['ACQUIRING_PROVIDER','ACQUIRING_MOCK_WEBHOOK_SECRET','YOOKASSA_SHOP_ID','YOOKASSA_SECRET_KEY','YOOKASSA_RETURN_URL','TKASSA_TERMINAL_KEY','TKASSA_PASSWORD','TKASSA_SUCCESS_URL','TKASSA_FAIL_URL','CLOUDPAYMENTS_PUBLIC_ID','CLOUDPAYMENTS_API_SECRET','RSHB_ACQUIRING_BASE_URL','RSHB_ACQUIRING_USERNAME','RSHB_ACQUIRING_PASSWORD','RSHB_ACQUIRING_TOKEN','RSHB_ACQUIRING_RETURN_URL','RSHB_ACQUIRING_WEBHOOK_SECRET'];
const before = new Map(keys.map(k => [k, process.env[k]]));
afterEach(() => { for (const key of keys) { const value=before.get(key); if(value===undefined) delete process.env[key]; else process.env[key]=value; } });
function set(values:Record<string,string>) { for (const [k,v] of Object.entries(values)) process.env[k]=v; }
test('returns null when provider is not selected or its credentials are incomplete',()=>{
 delete process.env.ACQUIRING_PROVIDER;
 assert.equal(createAcquiringProvider(),null);
 process.env.ACQUIRING_PROVIDER='yookassa';
 delete process.env.YOOKASSA_SECRET_KEY;
 assert.equal(createAcquiringProvider(),null);
});
test('selects each configured provider',()=>{
 const configs=[
  ['mock',{ACQUIRING_MOCK_WEBHOOK_SECRET:'test-secret'}],
  ['yookassa',{YOOKASSA_SHOP_ID:'shop',YOOKASSA_SECRET_KEY:'secret',YOOKASSA_RETURN_URL:'https://example.test/return'}],
  ['tkassa',{TKASSA_TERMINAL_KEY:'terminal',TKASSA_PASSWORD:'password',TKASSA_SUCCESS_URL:'https://example.test/ok',TKASSA_FAIL_URL:'https://example.test/fail'}],
  ['cloudpayments',{CLOUDPAYMENTS_PUBLIC_ID:'public',CLOUDPAYMENTS_API_SECRET:'secret'}],
  ['rshb',{RSHB_ACQUIRING_BASE_URL:'https://bank.example.test',RSHB_ACQUIRING_USERNAME:'user',RSHB_ACQUIRING_PASSWORD:'pass',RSHB_ACQUIRING_RETURN_URL:'https://example.test/return',RSHB_ACQUIRING_WEBHOOK_SECRET:'secret'}],
 ] as const;
 for (const [name,values] of configs) {
  for (const key of keys) delete process.env[key];
  set({...values,ACQUIRING_PROVIDER:name});
  assert.ok(createAcquiringProvider(),name);
 }
});
test('mock adapter validates HMAC and rejects invalid signatures',async()=>{
 for (const key of keys) delete process.env[key];
 const secret='mock-secret';set({ACQUIRING_PROVIDER:'mock',ACQUIRING_MOCK_WEBHOOK_SECRET:secret});
 const provider=createAcquiringProvider()!;
 const raw=JSON.stringify({id:'order-1',status:'SUCCEEDED',amountRub:'125.00',currency:'RUB',plotNumber:'17',eventId:'event-1'});
 const signature=createHmac('sha256',secret).update(raw).digest('hex');
 const event=await provider.verifyWebhook({'x-mock-signature':signature},raw);
 assert.equal(event.providerPaymentId,'order-1');
 assert.equal(event.amountRub,'125.00');
 assert.equal(event.plotNumber,'17');
 await assert.rejects(()=>provider.verifyWebhook({'x-mock-signature':'00'},raw),/WEBHOOK_SIGNATURE_INVALID/);
});
