import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Alert, Button, Card, Col, Input, Row, Select, Space, Tag, Typography, message } from 'antd';
import { dataAdapter } from '../lib/dataAdapter';

const { Text } = Typography;
type Camera = { id: 'central' | 'fire'; label: string; mode: 'hls' | 'webrtc' | 'snapshot'; url: string };
const cameraIds = ['central', 'fire'] as const;
function safeCameraUrl(item: Camera) {
  if (!item.url) return true;
  try {
    const url = new URL(item.url);
    if (url.protocol !== 'https:' || url.origin !== window.location.origin || url.username || url.password) return false;
    if (item.mode === 'hls') return new RegExp('^/cameras/hls/' + item.id + '/').test(url.pathname);
    if (item.mode === 'webrtc') return new RegExp('^/cameras/webrtc/' + item.id + '(?:/|$)').test(url.pathname);
    return false;
  } catch { return false; }
}
export default function GateCameras({ editable = false }: { editable?: boolean }) {
  const [items, setItems] = useState<Camera[]>([]);
  const [draft, setDraft] = useState<Camera[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<Record<string, string>>({});
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [tick, setTick] = useState(Date.now());
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const hlsRefs = useRef<Record<string, Hls>>({});
  const refresh = async () => {
    setError('');
    try {
      const response = await dataAdapter.getGateCameras();
      const safeItems = response.items.filter(item => safeCameraUrl(item));
      setItems(safeItems);
      setDraft(safeItems);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось получить защищённые адреса видеопотоков.');
    } finally { setLoading(false); }
  };
  useEffect(() => {
    void refresh();
    const unsubscribe = dataAdapter.subscribe('gate-cameras', () => void refresh(), 30000);
    return () => {
      unsubscribe();
      Object.values(hlsRefs.current).forEach(instance => instance.destroy());
      hlsRefs.current = {};
    };
  }, []);
  useEffect(() => {
    const nodes = document.querySelectorAll<HTMLElement>('[data-gate-camera]');
    if (!('IntersectionObserver' in window)) {
      nodes.forEach(node => setVisible(value => ({ ...value, [node.dataset.gateCamera ?? '']: true })));
      return;
    }
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      const id = (entry.target as HTMLElement).dataset.gateCamera ?? '';
      setVisible(value => ({ ...value, [id]: entry.isIntersecting }));
    }), { threshold: 0.15 });
    nodes.forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, [items]);
  useEffect(() => {
    const timer = window.setInterval(() => setTick(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    items.forEach(item => {
      if (item.mode !== 'hls') return;
      const video = videoRefs.current[item.id];
      if (!video) return;
      hlsRefs.current[item.id]?.destroy();
      delete hlsRefs.current[item.id];
      if (!visible[item.id]) {
        video.pause(); video.removeAttribute('src'); video.load(); return;
      }
      const onReady = () => {
        void video.play().then(
          () => setStatus(value => ({ ...value, [item.id]: 'Онлайн' })),
          () => setStatus(value => ({ ...value, [item.id]: 'Нажми «Воспроизвести»' })),
        );
      };
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = item.url;
        video.addEventListener('loadedmetadata', onReady, { once: true });
        video.load();
      } else if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
        hlsRefs.current[item.id] = hls;
        hls.loadSource(item.url); hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, onReady);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) setStatus(value => ({ ...value, [item.id]: 'Поток недоступен' }));
        });
      } else setStatus(value => ({ ...value, [item.id]: 'HLS не поддерживается этим браузером' }));
    });
    return () => {
      Object.values(hlsRefs.current).forEach(instance => instance.destroy());
      hlsRefs.current = {};
    };
  }, [items, visible]);

  const addMissingCameras = () => {
    setDraft(current => cameraIds.reduce<Camera[]>((rows, id) => rows.some(item => item.id === id) ? rows : [
      ...rows,
      { id, label: id === 'central' ? 'Центральные ворота' : 'Пожарные ворота', mode: 'hls', url: '' },
    ], current));
  };
  const saveSettings = async () => {
    if (draft.length !== 2 || cameraIds.some(id => !draft.some(item => item.id === id))) {
      message.error('Нужно настроить оба источника камер.');
      return;
    }
    if (draft.some(item => !safeCameraUrl(item))) {
      message.error('Разрешены только HLS/WebRTC URL того же домена без логина и пароля.');
      return;
    }
    setSaving(true);
    try {
      await dataAdapter.saveLandingSection('gateCameras', { items: draft });
      await refresh();
      message.success('Настройки потоков сохранены на сервере.');
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : 'Не удалось сохранить настройки камер.');
    } finally { setSaving(false); }
  };

  return <section className="gate-cameras">
    <div className="public-section-heading"><div><Text className="public-eyebrow">ЗАЩИЩЁННЫЙ ДОСТУП</Text><Typography.Title level={3}>Видеонаблюдение ворот</Typography.Title></div></div>
    {error && <Alert type="error" showIcon message="Не удалось подключить видеонаблюдение" description={error} />}
    {loading ? <Text type="secondary">Загружаем защищённые адреса потоков…</Text> : <Row gutter={[12, 12]}>
      {items.map(item => <Col xs={24} md={12} key={item.id}>
        <div data-gate-camera={item.id}>
          <Card className="public-info-card" title={item.label} extra={<Tag color={status[item.id] === 'Онлайн' ? 'gold' : 'gold'}>{status[item.id] ?? 'Ожидание потока'}</Tag>}>
            {!visible[item.id] ? <div className="gate-camera-placeholder">Плеер запустится при прокрутке к карточке.</div>
              : item.mode === 'webrtc'
                ? <iframe title={item.label} src={item.url} allow="autoplay; fullscreen; picture-in-picture" referrerPolicy="no-referrer" onLoad={() => setStatus(value => ({ ...value, [item.id]: 'Онлайн' }))} onError={() => setStatus(value => ({ ...value, [item.id]: 'Поток недоступен' }))} style={{ width: '100%', aspectRatio: '16/9', border: 0 }} />
                : item.mode === 'snapshot'
                  ? <img src={item.url + (item.url.includes('?') ? '&' : '?') + '_=' + tick} alt={'Снимок: ' + item.label} onError={() => setStatus(value => ({ ...value, [item.id]: 'Поток недоступен' }))} onLoad={() => setStatus(value => ({ ...value, [item.id]: 'Онлайн' }))} style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover' }} />
                  : <video ref={node => { videoRefs.current[item.id] = node; }} autoPlay muted playsInline controls onError={() => setStatus(value => ({ ...value, [item.id]: 'Поток недоступен' }))} onPlaying={() => setStatus(value => ({ ...value, [item.id]: 'Онлайн' }))} style={{ width: '100%', aspectRatio: '16/9', background: '#0A3D42' }} />}
          </Card>
        </div>
      </Col>)}
      {items.length === 0 && <Col xs={24}><Card className="public-info-card"><div className="gate-camera-empty"><span className="gate-camera-empty-mark">LIVE</span><strong>Видеопотоки пока не настроены</strong><Text>Сервер не выдал доступные потоки ворот и территории для этой сессии.</Text></div></Card></Col>}
    </Row>}
    {editable && <Card className="public-info-card" title="Настройки потоков MediaMTX" style={{ marginTop: 16 }}>
      <Text type="secondary">Адреса сохраняются в PostgreSQL через защищённый API. Используй полный HTTPS URL этого же домена: https://домен/cameras/hls/fire/index.m3u8 либо https://домен/cameras/webrtc/fire. Доступ проверяется по сессии личного кабинета; RTSP-адреса и пароли в браузер не вводятся.</Text>
      {draft.map((item, index) => <Card key={item.id} size="small" title={item.label} style={{ marginTop: 10 }}>
        <Input value={item.label} aria-label="Название камеры" onChange={event => setDraft(rows => rows.map((row, i) => i === index ? { ...row, label: event.target.value } : row))} placeholder="Название камеры"/>
        <Select value={item.mode} onChange={mode => setDraft(rows => rows.map((row, i) => i === index ? { ...row, mode } : row))} options={[{ value: 'hls', label: 'HLS (.m3u8)' }, { value: 'webrtc', label: 'WebRTC / iframe' }, ]} style={{ width: '100%', marginTop: 8 }}/>
        <Input value={item.url} placeholder="HTTPS URL потока" onChange={event => setDraft(rows => rows.map((row, i) => i === index ? { ...row, url: event.target.value } : row))} style={{ marginTop: 8 }}/>
      </Card>)}
      {draft.length !== 2 && <Button onClick={addMissingCameras} style={{ marginTop: 12 }}>Добавить поля обеих камер</Button>}
      <Space wrap style={{ marginTop: 12 }}><Button type="primary" loading={saving} disabled={draft.length !== 2} onClick={() => void saveSettings()}>Сохранить настройки</Button></Space>
    </Card>}
  </section>;
}
