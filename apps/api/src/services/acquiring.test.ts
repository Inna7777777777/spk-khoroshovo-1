import { createHash, createHmac } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { afterEach, test } from 'node:test';
import { createAcquiringProvider, isMockAcquiringEnabled } from './acquiring/index.js';
import { applyAcquiringWebhook, importRshb1CClientBankExchange } from './receipts.js';

const keys = [
 'NODE_ENV','ACQUIRING_PROVIDER','ACQUIRING_MOCK_WEBHOOK_SECRET',
 'YOOKASSA_SHOP_ID','YOOKASSA_SECRET_KEY','YOOKASSA_RETURN_URL',
 'TKASSA_TERMINAL_KEY','TKASSA_PASSWORD','TKASSA_SUCCESS_URL','TKASSA_FAIL_URL',
 'CLOUDPAYMENTS_PUBLIC_ID','CLOUDPAYMENTS_API_SECRET',
 'RSHB_ACQUIRING_BASE_URL','RSHB_ACQUIRING_USERNAME','RSHB_ACQUIRING_PASSWORD','RSHB_ACQUIRING_TOKEN','RSHB_ACQUIRING_RETURN_URL','RSHB_ACQUIRING_WEBHOOK_SECRET','RSHB_ACQUIRING_REGISTER_PATH','RSHB_ACQUIRING_STATUS_PATH','RSHB_ACQUIRING_RECEIPT_STATUS_PATH','RSHB_ACQUIRING_REQUIRE_FISCAL_RECEIPT','RSHB_ACQUIRING_CALLBACK_URL','RSHB_ACQUIRING_FAIL_URL',
 'SPK_BANK_NAME','SPK_BANK_BIC','SPK_BANK_CORR_ACCOUNT','SPK_BANK_SETTLEMENT_ACCOUNT',
];
const before = new Map(keys.map(k => [k, process.env[k]]));
const originalFetch = globalThis.fetch;
afterEach(() => {
 for (const key of keys) { const value=before.get(key); if(value===undefined) delete process.env[key]; else process.env[key]=value; }
 globalThis.fetch = originalFetch;
});
function cleanEnv() { for (const key of keys) delete process.env[key]; }
function set(values:Record<string,string>) { for (const [k,v] of Object.entries(values)) process.env[k]=v; }
function response(data:Record<string,unknown>) { return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}}); }
function hmac(secret:string,data:string,encoding:'hex'|'base64'='hex') { return createHmac('sha256',secret).update(data).digest(encoding); }
function tkassaToken(fields:Record<string,unknown>,password:string) {
 const canonical=Object.keys(fields).filter(k=>k!=='Token'&&fields[k]!==undefined&&fields[k]!==null&&typeof fields[k]!=='object').sort().map(k=>k+'='+String(fields[k])).join('&')+'&Password='+password;
 return createHash('sha256').update(canonical).digest('hex');
}
function rshbChecksum(fields:Record<string,string>,secret:string) {
 const signed=Object.entries(fields).filter(([k])=>k!=='checksum'&&k!=='sign_alias').sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+';'+v+';').join('');
 return hmac(secret,signed).toUpperCase();
}
const rshbCredentials={ACQUIRING_PROVIDER:'rshb',RSHB_ACQUIRING_BASE_URL:'https://rshb.rbsgate.com/payment/rest',RSHB_ACQUIRING_USERNAME:'merchant-api',RSHB_ACQUIRING_PASSWORD:'test-password',RSHB_ACQUIRING_RETURN_URL:'https://spk.example.test/payments/return',RSHB_ACQUIRING_WEBHOOK_SECRET:'rshb-hook-secret'};
const rshbCallback=()=>{const fields={mdOrder:'gateway-order-123',orderNumber:'merchant-order-001',amount:'12500',operation:'deposited',status:'1'};return JSON.stringify({...fields,checksum:rshbChecksum(fields,rshbCredentials.RSHB_ACQUIRING_WEBHOOK_SECRET)});};

test('returns null when provider is not selected or credentials are incomplete',()=>{
 cleanEnv(); assert.equal(createAcquiringProvider(),null);
 set({ACQUIRING_PROVIDER:'yookassa'}); assert.equal(createAcquiringProvider(),null);
 cleanEnv(); set({ACQUIRING_PROVIDER:'mock'}); assert.equal(createAcquiringProvider(),null);
});

test('selects each of the five configured providers',()=>{
 const configs=[
  ['mock',{ACQUIRING_MOCK_WEBHOOK_SECRET:'mock-secret'}],
  ['yookassa',{YOOKASSA_SHOP_ID:'shop',YOOKASSA_SECRET_KEY:'secret',YOOKASSA_RETURN_URL:'https://example.test/return'}],
  ['tkassa',{TKASSA_TERMINAL_KEY:'terminal',TKASSA_PASSWORD:'password',TKASSA_SUCCESS_URL:'https://example.test/ok',TKASSA_FAIL_URL:'https://example.test/fail'}],
  ['cloudpayments',{CLOUDPAYMENTS_PUBLIC_ID:'public',CLOUDPAYMENTS_API_SECRET:'secret'}],
  ['rshb',{RSHB_ACQUIRING_BASE_URL:'https://rshb.rbsgate.com/payment/rest',RSHB_ACQUIRING_USERNAME:'user',RSHB_ACQUIRING_PASSWORD:'pass',RSHB_ACQUIRING_RETURN_URL:'https://example.test/return',RSHB_ACQUIRING_WEBHOOK_SECRET:'secret'}],
 ] as const;
 for(const [name,values] of configs){cleanEnv();if(name==='mock')process.env.NODE_ENV='test';set({...values,ACQUIRING_PROVIDER:name});assert.ok(createAcquiringProvider(),name);}
});

test('mock provider is unavailable in production even with credentials',()=>{
 cleanEnv();set({NODE_ENV:'production',ACQUIRING_PROVIDER:'mock',ACQUIRING_MOCK_WEBHOOK_SECRET:'mock-secret'});
 assert.equal(createAcquiringProvider(),null);assert.equal(isMockAcquiringEnabled(),false);
});

test('mock provider remains available for isolated non-production tests',()=>{
 cleanEnv();set({NODE_ENV:'test',ACQUIRING_PROVIDER:'mock',ACQUIRING_MOCK_WEBHOOK_SECRET:'mock-secret'});
 assert.ok(createAcquiringProvider());assert.equal(isMockAcquiringEnabled(),true);
});

test('mock: verifies signed callback, rejects invalid signature, and repeats deterministically',async()=>{
 cleanEnv();const secret='mock-secret';set({NODE_ENV:'test',ACQUIRING_PROVIDER:'mock',ACQUIRING_MOCK_WEBHOOK_SECRET:secret});
 const provider=createAcquiringProvider()!;const raw=JSON.stringify({id:'mock-1',status:'SUCCEEDED',amountRub:'125.00',currency:'RUB',plotNumber:'17',eventId:'mock-event-1'});
 const headers={'x-mock-signature':hmac(secret,raw)};
 const first=await provider.verifyWebhook(headers,raw),second=await provider.verifyWebhook(headers,raw);
 assert.deepEqual(second,first);assert.equal(first.amountRub,'125.00');assert.equal(first.plotNumber,'17');
 await assert.rejects(()=>provider.verifyWebhook({'x-mock-signature':'00'},raw),/WEBHOOK_SIGNATURE_INVALID/);
 const mismatch=JSON.parse(raw);mismatch.amountRub='124.00';const changed=JSON.stringify(mismatch);
 await assert.rejects(()=>provider.verifyWebhook(headers,changed),/WEBHOOK_SIGNATURE_INVALID/);
});

test('YooKassa: confirms callback by authenticated GET, repeat, and amount mismatch',async()=>{
 cleanEnv();set({ACQUIRING_PROVIDER:'yookassa',YOOKASSA_SHOP_ID:'shop',YOOKASSA_SECRET_KEY:'secret',YOOKASSA_RETURN_URL:'https://example.test/return'});
 let bankAmount='125.00',calls=0;
 globalThis.fetch=async(url,init)=>{calls++;assert.match(String(url),/\/v3\/payments\/yk-1$/);assert.match(String((init?.headers as any)?.Authorization),/^Basic /);return response({id:'yk-1',status:'succeeded',amount:{value:bankAmount,currency:'RUB'},metadata:{plotNumber:'17'}});};
 const provider=createAcquiringProvider()!,raw=JSON.stringify({event:'payment.succeeded',object:{id:'yk-1'}});
 const one=await provider.verifyWebhook({},raw),two=await provider.verifyWebhook({},raw);
 assert.deepEqual(one,two);assert.equal(one.amountRub,'125.00');assert.equal(one.plotNumber,'17');assert.equal(calls,2);
 bankAmount='124.00';const mismatch=await provider.verifyWebhook({},raw);assert.notEqual(mismatch.amountRub,'125.00');
 await assert.rejects(()=>provider.verifyWebhook({},JSON.stringify({event:'payment.succeeded',object:{}})),/YOOKASSA_PAYMENT_ID_REQUIRED/);
});

test('T-Kassa: verifies Token and confirms amount/status using GetState',async()=>{
 cleanEnv();const password='tk-password';set({ACQUIRING_PROVIDER:'tkassa',TKASSA_TERMINAL_KEY:'terminal',TKASSA_PASSWORD:password,TKASSA_SUCCESS_URL:'https://example.test/ok',TKASSA_FAIL_URL:'https://example.test/fail'});
 let bankAmount=12500,calls=0;
 globalThis.fetch=async(_url,init)=>{calls++;const requestBody=JSON.parse(String(init?.body));assert.equal(requestBody.PaymentId,'tk-1');return response({PaymentId:'tk-1',Status:'CONFIRMED',Amount:bankAmount});};
 const provider=createAcquiringProvider()!;
 const hook:any={TerminalKey:'terminal',PaymentId:'tk-1',OrderId:'merchant-order-001',Amount:12500,Status:'CONFIRMED',DATA:{plotNumber:'17'}};
 hook.Token=tkassaToken(hook,password);const raw=JSON.stringify(hook);
 const one=await provider.verifyWebhook({},raw),two=await provider.verifyWebhook({},raw);
 assert.deepEqual(one,two);assert.equal(one.amountRub,'125.00');assert.equal(one.plotNumber,'17');assert.equal(calls,2);
 bankAmount=12400;const mismatch=await provider.verifyWebhook({},raw);assert.notEqual(mismatch.amountRub,'125.00');
 const invalid={...hook,Token:'00'};await assert.rejects(()=>provider.verifyWebhook({},JSON.stringify(invalid)),/WEBHOOK_SIGNATURE_INVALID/);
});

test('CloudPayments: validates raw-body HMAC, confirms transaction, and rejects changed body',async()=>{
 cleanEnv();const secret='cp-secret';set({ACQUIRING_PROVIDER:'cloudpayments',CLOUDPAYMENTS_PUBLIC_ID:'public',CLOUDPAYMENTS_API_SECRET:secret});
 let bankAmount=125,calls=0;
 globalThis.fetch=async(_url,init)=>{calls++;return response({Success:true,Model:{TransactionId:77,Status:'Completed',Amount:bankAmount,Currency:'RUB'}});};
 const provider=createAcquiringProvider()!,raw=JSON.stringify({TransactionId:77,Amount:125,Currency:'RUB',AccountId:'17'});
 const headers={'content-hmac':hmac(secret,raw,'base64')};
 const one=await provider.verifyWebhook(headers,raw),two=await provider.verifyWebhook(headers,raw);
 assert.deepEqual(one,two);assert.equal(one.amountRub,'125.00');assert.equal(one.plotNumber,'17');assert.equal(calls,2);
 bankAmount=124;const mismatch=await provider.verifyWebhook(headers,raw);assert.notEqual(mismatch.amountRub,'125.00');
 await assert.rejects(()=>provider.verifyWebhook({'content-hmac':'invalid'},raw),/WEBHOOK_SIGNATURE_INVALID/);
});

test('RSHB: registers through standard REST path, redirects to formUrl and checks gateway status on every callback',async()=>{
 cleanEnv();set({...rshbCredentials,RSHB_ACQUIRING_REQUIRE_FISCAL_RECEIPT:'true'});let calls:string[]=[];
 globalThis.fetch=async(url,init)=>{calls.push(String(url));const form=new URLSearchParams(String(init?.body));if(String(url).endsWith('/register.do')){assert.equal(form.get('amount'),'12500');assert.equal(form.get('currency'),'643');assert.equal(form.get('orderNumber'),'merchant-order-001');return response({orderId:'gateway-order-123',formUrl:'https://rshb.rbsgate.com/payment/form?mdOrder=gateway-order-123'});}if(String(url).endsWith('/getReceiptStatus.do'))return response({errorCode:'0',receipt:[{receiptStatus:1,uuid:'fiscal-123',ofd_receipt_url:'https://ofd.example.test/receipt/123'}]});assert.equal(form.get('orderId'),'gateway-order-123');return response({errorCode:'0',orderNumber:'merchant-order-001',orderStatus:2,amount:12500,currency:'643',orderDescription:'Членские взносы (участок №17) | Заказ СПК merchant-order-001'});};
 const provider=createAcquiringProvider()!;
 const intent=await provider.createIntent({idempotencyKey:'merchant-order-001',amount:'125.00',currency:'RUB',method:'CARD',description:'Членские взносы (участок №17)',plotNumber:'17'});
 assert.equal(intent.providerPaymentId,'gateway-order-123');assert.equal(intent.redirectUrl,'https://rshb.rbsgate.com/payment/form?mdOrder=gateway-order-123');
 const raw=rshbCallback(),one=await provider.verifyWebhook({},raw),two=await provider.verifyWebhook({},raw);
 assert.deepEqual(one,two);assert.equal(one.amountRub,'125.00');assert.equal(one.currency,'RUB');assert.equal(one.plotNumber,'17');assert.equal(one.fiscalReceiptId,'fiscal-123');assert.equal(one.fiscalUrl,'https://ofd.example.test/receipt/123');assert.equal(calls.filter(x=>x.endsWith('/getOrderStatusExtended.do')).length,2);assert.equal(calls.filter(x=>x.endsWith('/getReceiptStatus.do')).length,2);
 await assert.rejects(()=>provider.verifyWebhook({},JSON.stringify({...JSON.parse(raw),checksum:'00'})),/WEBHOOK_SIGNATURE_INVALID/);
});

test('RSHB: fiscal receipt is optional by default and when the flag is false',async()=>{
 for (const flag of [undefined,'false']) {
  cleanEnv();
  const config:Record<string,string>={...rshbCredentials};
  if(flag!==undefined) config.RSHB_ACQUIRING_REQUIRE_FISCAL_RECEIPT=flag;
  set(config);
  let receiptCalls=0;
  globalThis.fetch=async(url)=>{
   if(String(url).endsWith('/getReceiptStatus.do')){receiptCalls++;return response({errorCode:'0',receipt:[]});}
   return response({errorCode:'0',orderNumber:'merchant-order-001',orderStatus:2,amount:12500,currency:'643',orderDescription:'Членские взносы (участок №17)'});
  };
  const provider=createAcquiringProvider()!;
  const event=await provider.verifyWebhook({},rshbCallback());
  assert.equal(event.status,'SUCCEEDED');
  assert.equal(event.amountRub,'125.00');
  assert.equal(event.plotNumber,'17');
  assert.equal(event.fiscalReceiptId,undefined);
  assert.equal(event.fiscalUrl,undefined);
  assert.equal(receiptCalls,0);
 }
});

test('RSHB: strict fiscal receipt mode rejects missing UUID or OFD URL',async()=>{
 cleanEnv();set({...rshbCredentials,RSHB_ACQUIRING_REQUIRE_FISCAL_RECEIPT:'true'});
 globalThis.fetch=async(url)=>{
  if(String(url).endsWith('/getReceiptStatus.do'))return response({errorCode:'0',receipt:[{receiptStatus:1,uuid:'fiscal-123'}]});
  return response({errorCode:'0',orderNumber:'merchant-order-001',orderStatus:2,amount:12500,currency:'643',orderDescription:'Членские взносы (участок №17)'});
 };
 const provider=createAcquiringProvider()!;
 await assert.rejects(()=>provider.verifyWebhook({},rshbCallback()),/RSHB_FISCAL_RECEIPT_PENDING/);
});

test('RSHB: endpoint paths are overridable and a gateway amount mismatch remains visible for server rejection',async()=>{
 cleanEnv();set({...rshbCredentials,RSHB_ACQUIRING_REGISTER_PATH:'v2/orders/register',RSHB_ACQUIRING_STATUS_PATH:'v2/orders/status'});
 let statusAmount=12400,lastUrl='';
 globalThis.fetch=async(url)=>{if(String(url).endsWith('/getReceiptStatus.do'))return response({errorCode:'0',receipt:[{receiptStatus:1,uuid:'fiscal-124',ofd_receipt_url:'https://ofd.example.test/receipt/124'}]});lastUrl=String(url);return response({errorCode:'0',orderNumber:'merchant-order-001',orderStatus:2,amount:statusAmount,currency:'643',orderDescription:'Целевой взнос (участок №17)'});};
 const provider=createAcquiringProvider()!,raw=rshbCallback();
 const mismatch=await provider.verifyWebhook({},raw);
 assert.equal(mismatch.amountRub,'124.00');assert.notEqual(mismatch.amountRub,'125.00');assert.match(lastUrl,/v2\/orders\/status$/);
});

test('RSHB 1C import: online-settled order reference is skipped rather than imported twice',async()=>{
 cleanEnv();set({SPK_BANK_NAME:'АО Россельхозбанк (Московский РФ)',SPK_BANK_BIC:'044525430',SPK_BANK_CORR_ACCOUNT:'30101810045250000430',SPK_BANK_SETTLEMENT_ACCOUNT:'40703810663070000020'});
 let createCalls=0,findCalls=0;
 const db:any={payment:{findFirst:async(args:any)=>{findCalls++;assert.equal(args.where.idempotencyKey,'merchant-order-001');return {id:'online-payment-1'};},create:async()=>{createCalls++;throw new Error('duplicate should not be inserted');}}};
 const statement=[
  'СекцияДокумент=Платежное поручение','Номер=451','Дата=18.12.2026','Сумма=125,00',
  'ПолучательСчет=40703810663070000020','ПлательщикСчет=40817810000000000001','Плательщик=Плательщик',
  'НазначениеПлатежа=Членские взносы (участок №17) | Заказ СПК merchant-order-001','КонецДокумента','',
 ].join('\n');
 const result=await importRshb1CClientBankExchange(db,{userId:'admin',roles: ['ACCOUNTANT']},statement);
 assert.deepEqual(result,{imported:0,duplicates:1,skipped:0});assert.equal(findCalls,1);assert.equal(createCalls,0);
});

test('webhook ignores stale failure after settlement and rejects refunds before settlement',async()=>{
 let current:any={id:'payment-settled',status:'SUCCEEDED',amountRub:'125.00',plotNumber:'17',fiscalReceiptId:'fiscal-1',fiscalUrl:'https://ofd.example.test/1'};
 let updates=0,audits=0;
 const db:any={payment:{findFirst:async()=>current,findUnique:async()=>current,updateMany:async({where,data}:any)=>{if(current.status!==where.status)return {count:0};updates++;current={...current,...data};return {count:1};}},auditLog:{create:async({data}:any)=>{audits++;return data;}}};
 const staleFailure:any={verifyWebhook:async()=>({providerPaymentId:'provider-order-1',status:'FAILED',amountRub:'125.00',currency:'RUB',plotNumber:'17',eventId:'late-failure'})};
 const unchanged=await applyAcquiringWebhook(db,staleFailure,{},'{}');
 assert.equal(unchanged.status,'SUCCEEDED');
 assert.equal(updates,0);assert.equal(audits,0);
 current={...current,status:'PENDING',fiscalReceiptId:null,fiscalUrl:null};
 const prematureRefund:any={verifyWebhook:async()=>({providerPaymentId:'provider-order-1',status:'REFUNDED',amountRub:'125.00',currency:'RUB',plotNumber:'17',eventId:'premature-refund'})};
 await assert.rejects(()=>applyAcquiringWebhook(db,prematureRefund,{},'{}'),/INVALID_PAYMENT_STATUS_TRANSITION/);
 assert.equal(updates,0);assert.equal(audits,0);
});
 
test('webhook compare-and-set rechecks a payment settled concurrently',async()=>{
 let current:any={id:'payment-race',status:'PENDING',amountRub:'125.00',plotNumber:'17',fiscalReceiptId:null,fiscalUrl:null};
 let updateAttempts=0,audits=0;
 const db:any={payment:{
  findFirst:async()=>current,findUnique:async()=>current,
  updateMany:async({where}:any)=>{updateAttempts++;assert.equal(where.status,'PENDING');current={...current,status:'SUCCEEDED',fiscalReceiptId:'fiscal-race',fiscalUrl:'https://ofd.example.test/race'};return {count:0};},
 },auditLog:{create:async()=>{audits++;}}};
 const staleFailure:any={verifyWebhook:async()=>({providerPaymentId:'provider-race',status:'FAILED',amountRub:'125.00',currency:'RUB',plotNumber:'17',eventId:'late-race-failure'})};
 const result=await applyAcquiringWebhook(db,staleFailure,{},'{}');
 assert.equal(result.status,'SUCCEEDED');assert.equal(updateAttempts,1);assert.equal(audits,0);
});

test('shared webhook handler is idempotent and rejects amount mismatches before mutation',async()=>{
 let current:any={id:'payment-1',status:'PENDING',amountRub:'125.00',plotNumber:'17',fiscalReceiptId:null,fiscalUrl:null};
 let updates=0,audits=0;
 const db:any={
  payment:{
   findFirst:async()=>current,
   findUnique:async()=>current,
   updateMany:async({where,data}:any)=>{if(current.status!==where.status)return {count:0};updates++;current={...current,...data};return {count:1};},
  },
  auditLog:{create:async({data}:any)=>{audits++;return data;}},
 };
 const provider:any={verifyWebhook:async()=>({providerPaymentId:'provider-order-1',status:'FAILED',amountRub:'125.00',currency:'RUB',plotNumber:'17',eventId:'evt-1'})};
 const first=await applyAcquiringWebhook(db,provider,{},'{}');
 const second=await applyAcquiringWebhook(db,provider,{},'{}');
 assert.equal(first.status,'FAILED');assert.equal(second.status,'FAILED');assert.equal(updates,1);assert.equal(audits,1);
 const mismatchProvider:any={verifyWebhook:async()=>({providerPaymentId:'provider-order-1',status:'FAILED',amountRub:'124.00',currency:'RUB',plotNumber:'17',eventId:'evt-2'})};
 await assert.rejects(()=>applyAcquiringWebhook(db,mismatchProvider,{},'{}'),/PROVIDER_PAYMENT_DETAILS_MISMATCH/);
 assert.equal(updates,1);assert.equal(audits,1);
});
