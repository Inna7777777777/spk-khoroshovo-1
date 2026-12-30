import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App as AntApp, Button, Card, Checkbox, Form, Input, Select, Space, Tabs, Typography } from 'antd';
import { api } from '../lib/api';
import { dataAdapter, isEsiaOptional, type CaptchaChallenge, type RegistrationInput } from '../lib/dataAdapter';
const { Title, Text, Paragraph } = Typography;
import type { SessionContextResponse } from '@spk/contracts';
type Session = SessionContextResponse;
type CaptchaState = { challenge:CaptchaChallenge|null; answer:string; response:string };
function useCaptcha(){
 const [captcha,setCaptcha]=useState<CaptchaState>({challenge:null,answer:'',response:''});
 const [loading,setLoading]=useState(false);
 async function refresh(){setLoading(true);try{const challenge=await dataAdapter.loadCaptcha();setCaptcha({challenge,answer:'',response:''});}catch{setCaptcha({challenge:null,answer:'',response:''});}finally{setLoading(false);}}
 useEffect(()=>{void refresh();},[]);
 return {captcha,setCaptcha,refresh,loading};
}
function CaptchaField({value,onChange,onRefresh,loading}:{value:CaptchaState;onChange:(v:CaptchaState)=>void;onRefresh:()=>void;loading:boolean}){
 const challenge=value.challenge;
 const mountRef=useRef<HTMLDivElement|null>(null);
 const [widgetError,setWidgetError]=useState('');
 useEffect(()=>{
  setWidgetError('');
  if(!challenge||challenge.provider==='hmac')return;
  if(!challenge.siteKey){setWidgetError('Сервер не передал открытый ключ CAPTCHA. Обратись к администратору.');return;}
  const parent=mountRef.current;if(!parent)return;
  const host=document.createElement('div');host.id='spk-captcha-widget-'+Math.random().toString(36).slice(2);parent.replaceChildren(host);
  const providerReady=()=>challenge.provider==='turnstile'?Boolean((window as any).turnstile):Boolean((window as any).smartCaptcha);
  const render=()=>{
   const w=window as any;
   try{
    if(challenge.provider==='turnstile'&&w.turnstile){
     const id=w.turnstile.render(host,{sitekey:challenge.siteKey,callback:(token:string)=>onChange({...value,response:token}),'expired-callback':()=>onChange({...value,response:''}),'error-callback':()=>setWidgetError('Cloudflare Turnstile не смог завершить проверку. Обнови задачу и попробуй ещё раз.')});
     host.dataset.widgetId=String(id??'');
    }else if(challenge.provider==='smartcaptcha'&&w.smartCaptcha){
     const id=w.smartCaptcha.render(host,{sitekey:challenge.siteKey,callback:(token:string)=>onChange({...value,response:token})});
     host.dataset.widgetId=String(id??'');
    }else setWidgetError('Виджет проверки не загрузился. Проверь подключение и обнови задачу.');
   }catch{setWidgetError('Не удалось отобразить виджет проверки. Обнови задачу или попробуй позже.');}
  };
  const src=challenge.provider==='turnstile'?'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit':'https://smartcaptcha.yandexcloud.net/captcha.js?render=onload';
  const selector=`script[data-spk-captcha="${challenge.provider}"]`;
  let script=document.querySelector<HTMLScriptElement>(selector);
  const onLoad=()=>{if(script)script.dataset.spkLoaded='true';if(providerReady())render();else setWidgetError('Скрипт проверки загружен, но API виджета недоступен.');};
  const onError=()=>setWidgetError('Не удалось загрузить внешний виджет проверки. Разреши загрузку скриптов и обнови задачу.');
  if(!script){
   script=document.createElement('script');script.src=src;script.async=true;script.defer=true;script.dataset.spkCaptcha=challenge.provider;
   script.addEventListener('load',onLoad,{once:true});script.addEventListener('error',onError,{once:true});document.head.appendChild(script);
  }else if(providerReady())render();
  else if(script.dataset.spkLoaded==='true')onError();
  else {script.addEventListener('load',onLoad,{once:true});script.addEventListener('error',onError,{once:true});}
  return()=>{
   script?.removeEventListener('load',onLoad);script?.removeEventListener('error',onError);
   const widgetId=host.dataset.widgetId;
   try{if(widgetId&&challenge.provider==='turnstile')(window as any).turnstile?.remove?.(widgetId);}catch{/* widget cleanup is best-effort */}
   parent.replaceChildren();
  };
 },[challenge?.provider,challenge?.siteKey]);
 return <Card size="small" style={{marginBottom:12,background:'#FBF3E4',borderColor:'#B8832A'}} title="Проверка капчи">
  {challenge?.provider==='hmac'?<><Text>{challenge.question}</Text><Input value={value.answer} onChange={e=>onChange({...value,answer:e.target.value})} placeholder="Ответ" inputMode="numeric" style={{marginTop:8}}/></>:<><div ref={mountRef} className="spk-captcha-mount" style={{marginTop:8,minHeight:challenge?.siteKey?65:0}}/><Text type="secondary">{challenge?.provider==='smartcaptcha'?'Проверка Яндекс SmartCaptcha':'Проверка Cloudflare Turnstile'}: заверши проверку в виджете ниже.</Text>{widgetError&&<Alert type="warning" showIcon message={widgetError} style={{marginTop:8}}/>}</>}
  <Button type="link" size="small" loading={loading} onClick={onRefresh}>Обновить задачу</Button>
 </Card>;
}
export default function RegistrationPanel({onLogin,onExit}:{onLogin:(s:Session)=>void;onStaticContinue:()=>void;onExit:()=>void}){
 const {message}=AntApp.useApp();
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [notice,setNotice]=useState('');const [mfaChallenge,setMfaChallenge]=useState('');
 const loginCaptcha=useCaptcha(),registerCaptcha=useCaptcha();
 const [requestId,setRequestId]=useState('');const [delivery,setDelivery]=useState<{email:string;phone:string}|null>(null);
 const [esiaStatus,setEsiaStatus]=useState<'configured'|'not_configured'|'unknown'>('unknown');
 const [loginForm]=Form.useForm();const [mfaForm]=Form.useForm();const [registerForm]=Form.useForm();
 useEffect(()=>{let live=true;dataAdapter.getEsiaStatus().then(v=>{if(live)setEsiaStatus(v.status);}).catch(()=>{if(live)setEsiaStatus('unknown');});return()=>{live=false;};},[]);
 async function submitLogin(v:{phone:string;password:string}){
  setBusy(true);setError('');try{
   const cap=loginCaptcha.captcha;const captcha=cap.challenge?.provider==='hmac'?{token:cap.challenge.token,answer:cap.answer}:{response:cap.response};
   if(!cap.challenge||((cap.challenge.provider==='hmac')?!cap.answer.trim():!cap.response.trim()))throw new Error('CAPTCHA_REQUIRED');
   const result=await dataAdapter.login<Session|{mfaRequired:true;challengeToken:string;expiresInSeconds:number}>(v.phone,v.password,captcha);
   if('mfaRequired' in result&&result.mfaRequired){setMfaChallenge(result.challengeToken);loginForm.resetFields(['password']);setNotice('Введи код из приложения-аутентификатора или одноразовый резервный код.');return;}
   onLogin(result as Session);
  }catch(e){const code=e instanceof Error?e.message:'';setError(code==='INVALID_CREDENTIALS'?'Неверный телефон или пароль.':code==='CAPTCHA_INVALID'?'Проверка капчи не пройдена.':code==='CAPTCHA_REQUIRED'?'Реши капчу перед отправкой.':code==='NETWORK_UNAVAILABLE'?'Сервер временно недоступен.':code||'Не удалось войти.');await loginCaptcha.refresh();}finally{setBusy(false);}
 }
 async function submitMfa(v:{code:string}){
  if(!mfaChallenge)return;
  setBusy(true);setError('');
  try{const session=await api<Session>('auth/mfa/verify',{method:'POST',body:JSON.stringify({challengeToken:mfaChallenge,code:v.code.trim()})});setMfaChallenge('');onLogin(session);}
  catch(e){const code=e instanceof Error?e.message:'';setError(code==='MFA_CODE_INVALID'?'Неверный код. Проверь время на устройстве и попробуй ещё раз.':code==='MFA_CODE_ALREADY_USED'?'Этот код уже использован. Дождись следующего кода.':code==='MFA_CHALLENGE_EXPIRED_OR_LOCKED'?'Время подтверждения истекло или превышено число попыток. Войди заново.':code||'Не удалось подтвердить второй фактор.');}
  finally{setBusy(false);}
 }
 async function submitRegistration(v:RegistrationInput){
  setBusy(true);setError('');setNotice('');
  try{
   const cap=registerCaptcha.captcha; if(!cap.challenge||((cap.challenge.provider==='hmac')?!cap.answer.trim():!cap.response.trim()))throw new Error('CAPTCHA_REQUIRED');
   const payload={...v,phone:v.phone.replace(/[\s()-]/g,''),email:v.email.trim().toLowerCase(),captcha:cap.challenge.provider==='hmac'?{token:cap.challenge.token,answer:cap.answer}:{response:cap.response}};
   const result=await dataAdapter.submitRegistration(payload);
   setRequestId(result.requestId);setDelivery(result.delivery);
   setNotice(result.approvalStatus==='pending_approval'?'Заявка принята сервером. Подтверди телефон и e-mail кодами, которые поступят по настроенным каналам связи.':'Заявка зарегистрирована сервером. Проверь статус и подтверждение контактов.');
   registerForm.resetFields(['phoneCode','emailCode']);
  }catch(e){const code=e instanceof Error?e.message:'';setError(code==='PDN_CONSENT_REQUIRED'?'Для отправки заявки отметь согласие на обработку персональных данных.':code==='REGISTRATION_PLOT_NOT_FOUND'?'Участок не найден в реестре СПК. Проверь номер.':code==='REGISTRATION_INPUT_INVALID'?'Проверь телефон, e-mail и пароль (не менее 12 символов).':code==='REGISTRATION_ALREADY_EXISTS'?'Заявка или учётная запись с такими контактами уже существует.':code==='CAPTCHA_INVALID'?'Проверка капчи не пройдена.':code==='CAPTCHA_REQUIRED'?'Реши капчу перед отправкой.':code||'Не удалось отправить заявку.');}finally{setBusy(false);await registerCaptcha.refresh();}
 }
 async function verify(channel:'phone'|'email',code:string){
  if(!requestId||!/^\d{6}$/.test(code))return message.warning('Введи шестизначный код.');
  try{const result=await dataAdapter.verifyRegistrationContact(requestId,channel,code);message.success(result.verified?(channel==='phone'?'Телефон подтверждён':'E-mail подтверждён'):'Код принят сервером, но контакт пока не подтверждён');}
  catch(e){message.error(e instanceof Error?e.message:'Не удалось подтвердить контакт');}
 }
 async function startEsia(){
  try{const status=await dataAdapter.getEsiaStatus();if(status.status!=='configured'){setEsiaStatus('not_configured');setNotice('Обычная регистрация работает без Госуслуг. Подтверждение через ЕСИА необязательно.');return;}window.location.assign('/api/auth/esia/start');}
  catch{setNotice('Не удалось проверить доступность ЕСИА. Можно продолжить обычную регистрацию без Госуслуг.');}
 }
 const esiaHint=useMemo(()=>esiaStatus==='not_configured'?'Обычная регистрация работает без Госуслуг. Подтверждение через ЕСИА необязательно.':esiaStatus==='configured'?'ЕСИА подключена; подтверждение личности можно пройти по желанию.':'Статус Госуслуг будет проверен при нажатии.',[esiaStatus]);
 return <div className="portal-login-wrap"><Card className="portal-login-card" bordered={false}>
  <Space direction="vertical" size={4} style={{width:'100%',marginBottom:18}}><Title level={3} style={{margin:'8px 0 0'}}>СПК «ХОРОШОВО-1»</Title><Text type="secondary">Официальный портал кооператива</Text></Space>
  {error&&<Alert type="error" showIcon message={error} style={{marginBottom:12}}/>}{notice&&<Alert type="info" showIcon message={notice} style={{marginBottom:12}}/>}
  <Tabs items={[
   {key:'login',label:'Вход',children:mfaChallenge?<Form form={mfaForm} layout="vertical" onFinish={submitMfa}><Alert type="info" showIcon message="Дополнительная проверка входа" description="Введи шестизначный код из приложения-аутентификатора или резервный код. Резервный код можно использовать только один раз."/><Form.Item name="code" label="Код подтверждения" rules={[{required:true,message:'Введи код'},{max:32}]}><Input autoComplete="one-time-code" maxLength={32}/></Form.Item><Button type="primary" htmlType="submit" block loading={busy}>Подтвердить и войти</Button><Button block style={{marginTop:8}} onClick={()=>{setMfaChallenge('');mfaForm.resetFields();setError('');setNotice('');}}>Вернуться ко входу</Button></Form>:<Form form={loginForm} layout="vertical" onFinish={submitLogin}><Form.Item name="phone" label="Телефон или e-mail" rules={[{required:true,message:'Укажи телефон или e-mail'}]}><Input autoComplete="username"/></Form.Item><Form.Item name="password" label="Пароль" rules={[{required:true,message:'Укажи пароль'}]}><Input.Password autoComplete="current-password"/></Form.Item><CaptchaField value={loginCaptcha.captcha} onChange={loginCaptcha.setCaptcha} onRefresh={()=>void loginCaptcha.refresh()} loading={loginCaptcha.loading}/><Button type="primary" htmlType="submit" block loading={busy}>Войти</Button><div className="portal-login-links"><a href="#contacts" onClick={onExit}>Забыли пароль?</a></div>{isEsiaOptional()&&<Button block style={{marginTop:8}} onClick={()=>void startEsia()}>Войти через Госуслуги</Button>}</Form>},
   {key:'register',label:'Регистрация',children:<Form form={registerForm} layout="vertical" onFinish={submitRegistration}>
    <Form.Item name="fullName" label="Фамилия, имя, отчество" rules={[{required:true,min:5,max:160,message:'Укажи ФИО полностью'}]}><Input autoComplete="name" maxLength={160}/></Form.Item>
    <Form.Item name="plotNumber" label="Номер участка" rules={[{required:true,max:32,message:'Укажи номер участка'}]}><Input placeholder="Например, 120"/></Form.Item>
    <Form.Item name="membershipStatus" label="Членство в СПК" rules={[{required:true,message:'Выбери статус членства'}]}><Select placeholder="Выбери статус" options={[{value:'MEMBER',label:'Я член СПК'},{value:'NON_MEMBER',label:'Я не являюсь членом СПК'}]}/></Form.Item>
    <Form.Item name="plotRelation" label="Основание пользования участком" rules={[{required:true,message:'Укажи основание пользования'}]}><Select placeholder="Выбери основание" options={[{value:'OWNER',label:'Собственник'},{value:'TENANT',label:'Арендатор'},{value:'FAMILY_MEMBER',label:'Член семьи собственника / арендатора'},{value:'GARDENER',label:'Пользуюсь участком на ином основании'}]}/></Form.Item>
    <Paragraph type="secondary" style={{fontSize:12}}>Указанные членство и основание пользования — сведения со слов заявителя. Они не подтверждают членство, право собственности или аренду и не предоставляют специальные полномочия без проверки документов.</Paragraph>
    <Form.Item name="phone" label="Телефон" rules={[{required:true,pattern:/^\+?[0-9\s()\-]{10,18}$/,message:'Укажи телефон в международном формате'}]}><Input placeholder="+7…" inputMode="tel"/></Form.Item>
    <Form.Item name="email" label="E-mail" rules={[{required:true,type:'email',message:'Проверь e-mail'}]}><Input autoComplete="email"/></Form.Item>
    <Form.Item name="password" label="Пароль" rules={[{required:true,min:12,message:'Не менее 12 символов'}]}><Input.Password autoComplete="new-password"/></Form.Item>
    <Form.Item name="consentAccepted" valuePropName="checked" rules={[{validator:(_,value)=>value===true?Promise.resolve():Promise.reject(new Error('Необходимо согласие на обработку персональных данных'))}]}><Checkbox>Отдельно даю согласие СПК «Хорошово-1» на обработку ФИО, номера участка, заявленного статуса членства и основания пользования участком, телефона и адреса электронной почты для рассмотрения заявки, подтверждения контактов и создания личного кабинета. </Checkbox></Form.Item>
    <Paragraph type="secondary" style={{fontSize:12}}>Перед отправкой заявки ознакомься с <a href="./personal-data-policy.html" target="_blank" rel="noreferrer">Политикой обработки персональных данных</a>.</Paragraph>
    <CaptchaField value={registerCaptcha.captcha} onChange={registerCaptcha.setCaptcha} onRefresh={()=>void registerCaptcha.refresh()} loading={registerCaptcha.loading}/>
    <Button type="primary" htmlType="submit" block loading={busy}>Отправить заявку</Button>
    {isEsiaOptional()&&<><Button block style={{marginTop:8}} onClick={()=>void startEsia()}>Подтвердить через Госуслуги (по желанию)</Button><Text type="secondary" style={{display:'block',fontSize:12,marginTop:6}}>{esiaHint}</Text></>}
    {requestId&&<Card size="small" title="Подтверждение контактов" style={{marginTop:14}}>
      <Text type="secondary">Заявка: {requestId}. Статус: ожидает подтверждения и решения администратора.</Text>
      {(['phone','email'] as const).map(channel=><Form.Item key={channel} label={channel==='phone'?'Код из SMS':'Код из письма'}><Space.Compact style={{width:'100%'}}><Input maxLength={6} inputMode="numeric" id={channel+'-verification-code'}/><Button onClick={()=>{const value=(document.getElementById(channel+'-verification-code') as HTMLInputElement|null)?.value??'';void verify(channel,value);}}>Подтвердить</Button></Space.Compact><Text type="secondary">{delivery?.[channel]==='not_configured'?'Канал отправки не настроен на сервере.':delivery?.[channel]==='sent'?'Код отправлен.':'Статус доставки предоставлен сервером.'}</Text></Form.Item>)}
    </Card>}
   </Form>}
  ]}/>
  <Paragraph type="secondary" style={{fontSize:12,margin:'12px 0 0'}}>Повышенные полномочия выдаются только после проверки заявки администратором. Госуслуги — необязательный способ подтверждения.</Paragraph>
 </Card><Button type="link" block onClick={onExit}>Вернуться на главную</Button></div>;
}
