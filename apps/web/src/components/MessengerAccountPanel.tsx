import { useEffect, useState } from 'react';
import { Alert, Button, Card, Space, Typography, message } from 'antd';
import { api } from '../lib/api';

const { Text, Paragraph } = Typography;
type LinkState = { linked: boolean; consentedAt?: string | null };
type PublicLanding = { messengerBots?: Array<{ id: string; url: string | null; status: string }> };
export default function MessengerAccountPanel() {
  const [max, setMax] = useState<LinkState>({ linked: false });
  const [whatsapp, setWhatsapp] = useState<LinkState>({ linked: false });
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [maxCode, setMaxCode] = useState('');
  const [whatsappCode, setWhatsappCode] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const [m, w, landing] = await Promise.all([
      api<LinkState>('max/link-status'),
      api<LinkState>('messengers/whatsapp/link-status'),
      api<PublicLanding>('public/landing'),
    ]);
    setMax(m); setWhatsapp(w);
    setUrls(Object.fromEntries((landing.messengerBots ?? []).filter(x => x.status === 'configured' && x.url).map(x => [x.id, x.url!])));
  };
  useEffect(() => { void load().catch(() => message.error('Не удалось загрузить состояние привязки мессенджеров')); }, []);
  async function createMax() {
    setBusy(true);
    try { const result = await api<{startPayload:string}>('max/link-challenge', { method: 'POST', body: '{}' }); setMaxCode(result.startPayload); }
    catch { message.error('Не удалось создать код MAX. Проверь настройки бота.'); }
    finally { setBusy(false); }
  }
  async function createWhatsApp() {
    setBusy(true);
    try { const result = await api<{payload:string}>('messengers/whatsapp/link-challenge', { method: 'POST', body: '{}' }); setWhatsappCode(result.payload); }
    catch { message.error('Не удалось создать код WhatsApp. Проверь настройки бота.'); }
    finally { setBusy(false); }
  }
  async function unlink(channel: 'max' | 'whatsapp') {
    setBusy(true);
    try { await api(channel === 'max' ? 'max/unlink' : 'messengers/whatsapp/unlink', { method: 'POST', body: '{}' }); if (channel === 'max') setMax({ linked: false }); else setWhatsapp({ linked: false }); message.success('Привязка отменена'); }
    catch { message.error('Не удалось отменить привязку'); }
    finally { setBusy(false); }
  }
  return <Card title="Привязка официальных ботов" style={{ maxWidth: 760 }}>
    <Alert type="info" showIcon message="Добровольная привязка" description="Боты не получают ФИО, телефоны, паспортные и кадастровые данные или суммы задолженностей. Используется одноразовый код из личного кабинета. Не отправляй код в групповые чаты." style={{ marginBottom: 16 }}/>
    <Space direction="vertical" style={{ width: '100%' }} size="large">
      <div>
        <Text strong>MAX</Text>
        <Paragraph>{max.linked ? 'Аккаунт привязан.' : 'Аккаунт не привязан.'}</Paragraph>
        {max.linked ? <Button danger loading={busy} onClick={() => void unlink('max')}>Отвязать MAX</Button> : <Button type="primary" loading={busy} disabled={!urls.max} onClick={() => void createMax()}>Создать одноразовую ссылку</Button>}
        {maxCode && <Alert type="success" showIcon message="Код создан на 10 минут" description={<><Paragraph code>{maxCode}</Paragraph>{urls.max ? <a href={urls.max + (urls.max.includes('?') ? '&' : '?') + 'start=' + encodeURIComponent(maxCode)} target="_blank" rel="noreferrer">Открыть бота MAX для привязки</a> : null}</>}/>}
      </div>
      <div>
        <Text strong>WhatsApp</Text>
        <Paragraph>{whatsapp.linked ? 'Аккаунт привязан.' : 'Аккаунт не привязан.'}</Paragraph>
        {whatsapp.linked ? <Button danger loading={busy} onClick={() => void unlink('whatsapp')}>Отвязать WhatsApp</Button> : <Button type="primary" loading={busy} disabled={!urls.whatsapp} onClick={() => void createWhatsApp()}>Создать одноразовый код</Button>}
        {whatsappCode && <Alert type="success" showIcon message="Код создан на 10 минут" description={<><Paragraph code>LINK {whatsappCode}</Paragraph><Text>Открой официальный чат WhatsApp и отправь эту команду боту в личном диалоге.</Text>{urls.whatsapp && <Paragraph><a href={urls.whatsapp} target="_blank" rel="noreferrer">Открыть WhatsApp</a></Paragraph>}</>}/>}
      </div>
    </Space>
  </Card>;
}
