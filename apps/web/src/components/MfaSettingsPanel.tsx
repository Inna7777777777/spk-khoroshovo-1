import { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, Space, Typography, message } from 'antd';
import { api } from '../lib/api';

const { Text, Paragraph } = Typography;
type MfaStatus = { enabled: boolean; recoveryCodesRemaining: number };
type Setup = { secret: string; otpauthUrl: string; algorithm: string; digits: number; periodSeconds: number };

export default function MfaSettingsPanel() {
  const [status,setStatus]=useState<MfaStatus|null>(null);
  const [password,setPassword]=useState('');
  const [code,setCode]=useState('');
  const [setup,setSetup]=useState<Setup|null>(null);
  const [recoveryCodes,setRecoveryCodes]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function refresh(){try{setStatus(await api<MfaStatus>('auth/mfa/status'));}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить настройки безопасности.');}}
  useEffect(()=>{void refresh();},[]);
  async function begin(){setBusy(true);setError('');try{setSetup(await api<Setup>('auth/mfa/setup',{method:'POST',body:JSON.stringify({password})}));setPassword('');}catch(e){setError(e instanceof Error?e.message:'Не удалось начать настройку MFA.');}finally{setBusy(false);}}
  async function confirm(){setBusy(true);setError('');try{const result=await api<{enabled:boolean;recoveryCodes:string[]}>('auth/mfa/confirm',{method:'POST',body:JSON.stringify({code})});setRecoveryCodes(result.recoveryCodes);setSetup(null);setCode('');await refresh();message.success('Двухфакторная авторизация включена.');}catch(e){setError(e instanceof Error?e.message:'Не удалось подтвердить код.');}finally{setBusy(false);}}
  async function disable(){setBusy(true);setError('');try{await api('auth/mfa/disable',{method:'POST',body:JSON.stringify({password,code})});setPassword('');setCode('');setSetup(null);setRecoveryCodes([]);await refresh();message.success('Двухфакторная авторизация отключена.');}catch(e){setError(e instanceof Error?e.message:'Не удалось отключить MFA.');}finally{setBusy(false);}}
  if(!status)return <Card size="small" title="Двухфакторная авторизация">{error?<Alert type="error" message={error}/>:<Text type="secondary">Загрузка…</Text>}</Card>;
  return <Card size="small" title="Двухфакторная авторизация" style={{marginTop:16}}>
    <Paragraph>Дополнительный одноразовый код при входе. Поддерживается любое приложение-аутентификатор с TOTP (например, Aegis, 2FAS, Google Authenticator). Включение добровольное.</Paragraph>
    {error&&<Alert type="error" showIcon message={error} style={{marginBottom:12}}/>}
    {status.enabled?<><Alert type="success" showIcon message="Второй фактор включён" description={'Осталось резервных кодов: '+status.recoveryCodesRemaining+'. Каждый резервный код используется один раз.'}/><Space direction="vertical" style={{width:'100%',marginTop:12}}><Input.Password value={password} onChange={e=>setPassword(e.target.value)} placeholder="Текущий пароль"/><Input value={code} onChange={e=>setCode(e.target.value)} placeholder="Код приложения или резервный код" maxLength={32}/><Button danger disabled={!password||!code} loading={busy} onClick={()=>void disable()}>Отключить второй фактор</Button></Space></>:setup?<><Alert type="warning" showIcon message="Сохрани секрет только в своём приложении-аутентификаторе" description="Секрет передаётся один раз при настройке. Не отправляй его другим людям и не вставляй в публичные QR-сервисы."/><Paragraph>Ключ для ручного ввода:</Paragraph><Text code copyable>{setup.secret}</Text><Paragraph style={{marginTop:12}}>Ссылка настройки (можно открыть на том же устройстве):</Paragraph><Text code copyable>{setup.otpauthUrl}</Text><Input value={code} onChange={e=>setCode(e.target.value)} placeholder="Шестизначный код из приложения" maxLength={6} inputMode="numeric" style={{marginTop:12}}/><Button type="primary" block disabled={!/^\d{6}$/.test(code)} loading={busy} onClick={()=>void confirm()}>Подтвердить и включить</Button></>:<><Alert type="info" showIcon message="Второй фактор выключен" description="Для настройки потребуется текущий пароль и приложение-аутентификатор."/><Input.Password value={password} onChange={e=>setPassword(e.target.value)} placeholder="Текущий пароль" style={{marginTop:12}}/><Button type="primary" block style={{marginTop:8}} disabled={!password} loading={busy} onClick={()=>void begin()}>Настроить двухфакторную авторизацию</Button></>}
    {recoveryCodes.length>0&&<Card size="small" style={{marginTop:12}} title="Резервные коды — покажутся только сейчас"><Alert type="warning" showIcon message="Сохрани эти коды в безопасном месте. Повторно посмотреть их нельзя."/><Paragraph>{recoveryCodes.map((item,index)=><Text code key={item} copyable style={{display:'inline-block',margin:'4px 8px 4px 0'}}>{item}</Text>)}</Paragraph><Button onClick={()=>setRecoveryCodes([])}>Я сохранил(а) коды</Button></Card>}
  </Card>;
}
