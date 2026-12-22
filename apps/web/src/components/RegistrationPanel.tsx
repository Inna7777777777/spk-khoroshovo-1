import { useEffect, useMemo, useState } from 'react';
import { Alert, App as AntApp, Button, Card, Checkbox, Form, Input, Select, Space, Tabs, Typography } from 'antd';
import { api } from '../lib/api';
import { dataAdapter, isEsiaOptional, type CaptchaChallenge, type RegistrationInput } from '../lib/dataAdapter';
const { Title, Text, Paragraph } = Typography;
import type { SessionContextResponse } from '@spk/contracts';
type Session = SessionContextResponse;
type CaptchaState = { challenge:CaptchaChallenge|null; answer:string; response:string };
const roles = [
 {value:'GARDENER_MEMBER',label:'Садовод'},
 {value:'USER_NON_MEMBER',label:'Нечлен СПК'},
 {value:'BOARD',label:'Член правления'},
 {value:'CHAIRMAN',label:'Председатель'},
 {value:'AUDITOR',label:'Ревизионная комиссия'},
 {value:'ACCOUNTANT',label:'Бухгалтер'},
];
function useCaptcha(){
 const [captcha,setCaptcha]=useState<CaptchaState>({challenge:null,answer:'',response:''});
 const [loading,setLoading]=useState(false);
 async function refresh(){setLoading(true);try{const challenge=await dataAdapter.loadCaptcha();setCaptcha({challenge,answer:'',response:''});}catch{setCaptcha({challenge:null,answer:'',response:''});}finally{setLoading(false);}}
 useEffect(()=>{void refresh();},[]);
 return {captcha,setCaptcha,refresh,loading};
}
function CaptchaField({value,onChange,onRefresh,loading}:{value:CaptchaState;onChange:(v:CaptchaState)=>void;onRefresh:()=>void;loading:boolean}){
 const challenge=value.challenge;
 useEffect(()=>{
  if(!challenge?.siteKey||challenge.provider==='hmac')return;
  const host=document.createElement('div');host.id='spk-captcha-'+Math.random().toString(36).slice(2);
  const parent=document.getElementById('spk-captcha-mount');if(!parent)return;parent.replaceChildren(host);
  const render=()=>{const w=window as any;try{
   if(challenge.provider==='turnstile'&&w.turnstile)w.turnstile.render(host,{sitekey:challenge.siteKey,callback:(token:string)=>onChange({...value,response:token})});
   if(challenge.provider==='smartcaptcha'&&w.smartCaptcha)w.smartCaptcha.render(host,{sitekey:challenge.siteKey,callback:(token:string)=>onChange({...value,response:token})});
  }catch{/* manual token fallback remains available */}};
  const src=challenge.provider==='turnstile'?'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit':'https://smartcaptcha.yandexcloud.net/captcha.js?render=onload';
  let script=document.querySelector<HTMLScriptElement>('script[data-spk-captcha]');
  if(!script){script=document.createElement('script');script.src=src;script.async=true;script.defer=true;script.dataset.spkCaptcha=challenge.provider;document.head.appendChild(script);}
  if((challenge.provider==='turnstile'&&(window as any).turnstile)||(challenge.provider==='smartcaptcha'&&(window as any).smartCaptcha))render();else script.addEventListener('load',render,{once:true});
  return()=>{script?.removeEventListener('load',render);parent.replaceChildren();};
 },[challenge?.provider,challenge?.siteKey]);

 return <Card size="small" style={{marginBottom:12,background:'#FBF3E4',borderColor:'#B8832A'}} title="Проверка капчи">
  {challenge?.provider==='hmac'?<><Text>{challenge.question}</Text><Input value={value.answer} onChange={e=>onChange({...value,answer:e.target.value})} placeholder="Ответ" inputMode="numeric" style={{marginTop:8}}/></>:<><div id="spk-captcha-mount" style={{marginTop:8}}/><Text type="secondary">{challenge?.provider==='smartcaptcha'?'Проверка Яндекс SmartCaptcha':'Проверка Cloudflare Turnstile'}: завершите проверку в виджете ниже. Если внешний виджет не загрузился, обновите задачу или обратитесь к администратору.</Text><Input value={value.response} onChange={e=>onChange({...value,response:e.target.value})} placeholder="Токен проверки (если виджет не заполнил автоматически)" style={{marginTop:8}}/></>}
  <Button type="link" size="small" loading={loading} onClick={onRefresh}>Обновить задачу</Button>
 </Card>;
}
export default function RegistrationPanel({onLogin,onStaticContinue,onExit}:{onLogin:(s:Session)=>void;onStaticContinue:()=>void;onExit:()=>void}){
 const {message}=AntApp.useApp();
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [notice,setNotice]=useState('');
 const loginCaptcha=useCaptcha(),registerCaptcha=useCaptcha();
 const [requestId,setRequestId]=useState('');const [delivery,setDelivery]=useState<{email:string;phone:string}|null>(null);
 const [esiaStatus,setEsiaStatus]=useState<'configured'|'not_configured'|'unknown'>('unknown');
 const [localDemo,setLocalDemo]=useState<{phone:string;email:string}|null>(null);
 const [loginForm]=Form.useForm();const [registerForm]=Form.useForm();
 const isStatic=dataAdapter.isStatic;
 useEffect(()=>{let live=true;if(!isStatic)dataAdapter.getEsiaStatus().then(v=>{if(live)setEsiaStatus(v.status);}).catch(()=>{if(live)setEsiaStatus('unknown');});else {setEsiaStatus('not_configured');dataAdapter.listRegistrationRequests().then(rows=>{if(!live)return;const pending=rows.find(item=>item.localOnly&&item.approvalStatus==='pending_approval');if(pending){setRequestId(pending.id);if(pending.phoneCode&&pending.emailCode)setLocalDemo({phone:pending.phoneCode,email:pending.emailCode});setDelivery({phone:'local_demo',email:'local_demo'});setNotice('Найдена сохранённая автономная заявка. SMS и письма не отправлялись; коды ниже — только демо.');}}).catch(()=>{});}return()=>{live=false;};},[isStatic]);
 async function submitLogin(v:{phone:string;password:string}){
  setBusy(true);setError('');try{
   const cap=loginCaptcha.captcha;const captcha=cap.challenge?.provider==='hmac'?{token:cap.challenge.token,answer:cap.answer}:{response:cap.response};
   if(!cap.challenge||((cap.challenge.provider==='hmac')?!cap.answer.trim():!cap.response.trim()))throw new Error('CAPTCHA_REQUIRED');
   if(isStatic){if(cap.challenge.provider==='hmac'&&cap.answer.trim()!==cap.challenge.localAnswer)throw new Error('CAPTCHA_INVALID');setNotice('В автономном режиме серверная авторизация недоступна. Можно продолжить в локальном демо-кабинете.');return;}
   onLogin(await api<Session>('auth/login',{method:'POST',body:JSON.stringify({login:v.phone,password:v.password,captcha})}));
  }catch(e){const code=e instanceof Error?e.message:'';setError(code==='INVALID_CREDENTIALS'?'Неверный телефон или пароль.':code==='CAPTCHA_INVALID'?'Проверка капчи не пройдена.':code==='CAPTCHA_REQUIRED'?'Реши капчу перед отправкой.':code==='NETWORK_UNAVAILABLE'?'Сервер временно недоступен.':code||'Не удалось войти.');await loginCaptcha.refresh();}finally{setBusy(false);}
 }
 async function submitRegistration(v:RegistrationInput){
  setBusy(true);setError('');setNotice('');setLocalDemo(null);
  try{
   const cap=registerCaptcha.captcha; if(!cap.challenge||((cap.challenge.provider==='hmac')?!cap.answer.trim():!cap.response.trim()))throw new Error('CAPTCHA_REQUIRED');
   const payload={...v,phone:v.phone.replace(/[\s()-]/g,''),email:v.email.trim().toLowerCase(),captcha:cap.challenge.provider==='hmac'?{token:cap.challenge.token,answer:cap.answer}:{response:cap.response}};
   if(isStatic){
    if(cap.challenge.provider==='hmac'&&cap.answer.trim()!==cap.challenge.localAnswer)throw new Error('CAPTCHA_INVALID');
    const local=await dataAdapter.saveLocalRegistration(payload);
    setRequestId(local.requestId);setLocalDemo({phone:local.phoneCode,email:local.emailCode});setDelivery({email:'local_demo',phone:'local_demo'});
    setNotice('Автономная заявка сохранена только в этом браузере. SMS и письма не отправляются; демо-коды ниже предназначены только для проверки интерфейса.');
   }else{
    const result=await dataAdapter.submitRegistration(payload);setRequestId(result.requestId);setDelivery(result.delivery);setNotice('Заявка отправлена. Подтверди телефон и e-mail кодами, которые поступят по настроенным каналам связи.'); 
   }
   registerForm.resetFields(['phoneCode','emailCode']);
  }catch(e){const code=e instanceof Error?e.message:'';setError(code==='PDN_CONSENT_REQUIRED'?'Для отправки заявки отметь согласие на обработку персональных данных.':code==='REGISTRATION_PLOT_NOT_FOUND'?'Участок не найден в реестре СПК. Проверь номер.':code==='REGISTRATION_INPUT_INVALID'?'Проверь телефон, e-mail и пароль (не менее 12 символов).':code==='REGISTRATION_ALREADY_EXISTS'?'Заявка или учётная запись с такими контактами уже существует.':code==='CAPTCHA_INVALID'?'Проверка капчи не пройдена.':code==='CAPTCHA_REQUIRED'?'Реши капчу перед отправкой.':code||'Не удалось отправить заявку.');}finally{setBusy(false);await registerCaptcha.refresh();}
 }
 async function verify(channel:'phone'|'email',code:string){
  if(!requestId||!/^\d{6}$/.test(code))return message.warning('Введи шестизначный код.');
  try{if(isStatic){const ok=await dataAdapter.verifyLocalRegistration(requestId,channel,code);if(!ok)throw new Error('VERIFICATION_CODE_INVALID');}else await dataAdapter.verifyRegistrationContact(requestId,channel,code);message.success(channel==='phone'?'Телефон подтверждён':'E-mail подтверждён');}
  catch(e){message.error(e instanceof Error?e.message:'Не удалось подтвердить контакт');}
 }
 async function startEsia(){
  if(isStatic){setNotice('В автономном режиме Госуслуги не подключаются. Обычная локальная заявка доступна без ЕСИА.');return;}
  try{const status=await dataAdapter.getEsiaStatus();if(status.status!=='configured'){setEsiaStatus('not_configured');setNotice('Обычная регистрация работает без Госуслуг. Подтверждение через ЕСИА необязательно.');return;}window.location.assign('/api/auth/esia/start');}
  catch{setNotice('Не удалось проверить доступность ЕСИА. Можно продолжить обычную регистрацию без Госуслуг.');}
 }
 const esiaHint=useMemo(()=>esiaStatus==='not_configured'?'Обычная регистрация работает без Госуслуг. Подтверждение через ЕСИА необязательно.':esiaStatus==='configured'?'ЕСИА подключена; подтверждение личности можно пройти по желанию.':'Статус Госуслуг будет проверен при нажатии.',[esiaStatus]);
 return <div className="portal-login-wrap"><Card className="portal-login-card" bordered={false}>
  <Space direction="vertical" size={4} style={{width:'100%',marginBottom:18}}><Title level={3} style={{margin:'8px 0 0'}}>СПК «ХОРОШОВО-1»</Title><Text type="secondary">Официальный портал кооператива</Text></Space>
  {error&&<Alert type="error" showIcon message={error} style={{marginBottom:12}}/>}{notice&&<Alert type="info" showIcon message={notice} style={{marginBottom:12}}/>}
  <Tabs items={[
   {key:'login',label:'Вход',children:<Form form={loginForm} layout="vertical" onFinish={submitLogin}><Form.Item name="phone" label="Телефон или e-mail" rules={[{required:true,message:'Укажи телефон или e-mail'}]}><Input autoComplete="username"/></Form.Item><Form.Item name="password" label="Пароль" rules={[{required:true,message:'Укажи пароль'}]}><Input.Password autoComplete="current-password"/></Form.Item><CaptchaField value={loginCaptcha.captcha} onChange={loginCaptcha.setCaptcha} onRefresh={()=>void loginCaptcha.refresh()} loading={loginCaptcha.loading}/><Button type="primary" htmlType="submit" block loading={busy}>Войти</Button>{isEsiaOptional()&&<Button block style={{marginTop:8}} onClick={()=>void startEsia()}>Войти через Госуслуги</Button>}{isStatic&&<Button block style={{marginTop:8}} onClick={onStaticContinue}>Продолжить в локальный демо-кабинет</Button>}</Form>},
   {key:'register',label:'Регистрация',children:<Form form={registerForm} layout="vertical" onFinish={submitRegistration}>
    <Form.Item name="fullName" label="Фамилия, имя, отчество" rules={[{required:true,min:5,max:160,whitespace:true,message:'Укажи ФИО полностью'}]}><Input autoComplete="name" placeholder="Иванов Иван Иванович"/></Form.Item>
    <Form.Item name="requestedRole" label="Желаемый кабинет" initialValue="GARDENER_MEMBER" rules={[{required:true}]}><Select options={roles}/></Form.Item>
    <Form.Item name="membershipStatus" label="Членство в СПК" rules={[{required:true,message:'Укажи статус членства'}]}><Select placeholder="Выбери статус" options={[{value:'MEMBER',label:'Я являюсь членом СПК'},{value:'NON_MEMBER',label:'Я не являюсь членом СПК'}]}/></Form.Item>
    <Form.Item name="plotRelation" label="Ваш статус на участке" rules={[{required:true,message:'Укажи свой статус на участке'}]}><Select placeholder="Выбери вариант" options={[{value:'OWNER',label:'Собственник участка'},{value:'TENANT',label:'Арендатор участка'},{value:'FAMILY_MEMBER',label:'Член семьи собственника или арендатора'},{value:'GARDENER',label:'Садовод (пользователь участка)'}]}/></Form.Item>
    <Form.Item name="plotNumber" label="Номер участка" rules={[{required:true,max:32,message:'Укажи номер участка'}]}><Input placeholder="Например, 120"/></Form.Item>
    <Form.Item name="phone" label="Телефон" rules={[{required:true,pattern:/^\+?[0-9\s()\-]{10,18}$/,message:'Укажи телефон в международном формате'}]}><Input placeholder="+7…" inputMode="tel"/></Form.Item>
    <Form.Item name="email" label="E-mail" rules={[{required:true,type:'email',message:'Проверь e-mail'}]}><Input autoComplete="email"/></Form.Item>
    <Form.Item name="password" label="Пароль" rules={[{required:true,min:12,message:'Не менее 12 символов'}]}><Input.Password autoComplete="new-password"/></Form.Item>
    <Form.Item name="consentAccepted" valuePropName="checked" rules={[{validator:(_,value)=>value===true?Promise.resolve():Promise.reject(new Error('Необходимо согласие на обработку персональных данных'))}]}><Checkbox>Отдельно даю согласие СПК «Хорошово-1» на обработку указанных мной ФИО, номера участка, статуса членства в СПК, отношения к участку, телефона и e-mail для рассмотрения заявки, проверки контактов и предоставления доступа к личному кабинету. </Checkbox></Form.Item>
    <Paragraph type="secondary" style={{fontSize:12}}>Перед отправкой заявки ознакомься с <a href="./personal-data-policy.html" target="_blank" rel="noreferrer">Политикой обработки персональных данных</a>.</Paragraph>
    <CaptchaField value={registerCaptcha.captcha} onChange={registerCaptcha.setCaptcha} onRefresh={()=>void registerCaptcha.refresh()} loading={registerCaptcha.loading}/>
    <Button type="primary" htmlType="submit" block loading={busy}>Отправить заявку</Button>
    {isEsiaOptional()&&<><Button block style={{marginTop:8}} onClick={()=>void startEsia()}>Подтвердить через Госуслуги (по желанию)</Button><Text type="secondary" style={{display:'block',fontSize:12,marginTop:6}}>{esiaHint}</Text></>}
    {requestId&&<Card size="small" title="Подтверждение контактов" style={{marginTop:14}}>
      <Text type="secondary">Заявка: {requestId}. Статус: ожидает подтверждения и решения администратора.</Text>
      {localDemo&&<Alert type="warning" showIcon message={`Демо-коды только для этого браузера: телефон ${localDemo.phone}, e-mail ${localDemo.email}. Это не реальные SMS или письма.`} style={{marginTop:8}}/>}
      {(['phone','email'] as const).map(channel=><Form.Item key={channel} label={channel==='phone'?'Код из SMS':'Код из письма'}><Space.Compact style={{width:'100%'}}><Input maxLength={6} inputMode="numeric" id={channel+'-verification-code'}/><Button onClick={()=>{const value=(document.getElementById(channel+'-verification-code') as HTMLInputElement|null)?.value??'';void verify(channel,value);}}>Подтвердить</Button></Space.Compact><Text type="secondary">{delivery?.[channel]==='not_configured'?'Канал отправки не настроен на сервере.':delivery?.[channel]==='local_demo'?'Автономный демо-режим.':''}</Text></Form.Item>)}
    </Card>}
   </Form>}
  ]}/>
  <Paragraph type="secondary" style={{fontSize:12,margin:'12px 0 0'}}>Повышенные полномочия выдаются только после проверки заявки администратором. Госуслуги — необязательный способ подтверждения.</Paragraph>
 </Card><Button type="link" block onClick={onExit}>Вернуться на главную</Button></div>;
}
