import { useEffect, useRef, useState, type RefObject } from 'react';
import { Alert, Button, Card, Select, Space, Typography, message } from 'antd';
import { dataAdapter } from '../lib/dataAdapter';

const { Text } = Typography;
const playbackOptions = [0.5, 0.75, 1, 1.25, 1.5, 2].map(value => ({ value, label: value + '×' }));

export default function DocumentMediaPlayer({ documentId, mimeType, title }: { documentId: string; mimeType: string; title: string }) {
  const [source, setSource] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rate, setRate] = useState(1);
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const audio = mimeType.startsWith('audio/');
  const video = mimeType.startsWith('video/');
  useEffect(() => {
    if (mediaRef.current) mediaRef.current.playbackRate = rate;
  }, [rate, source]);
  useEffect(() => () => { if (source) URL.revokeObjectURL(source); }, [source]);
  const load = async () => {
    setLoading(true); setError('');
    try {
      const file = await dataAdapter.downloadDocument(documentId);
      if (file.mimeType !== mimeType || !(file.mimeType.startsWith('audio/') || file.mimeType.startsWith('video/'))) throw new Error('MEDIA_TYPE_MISMATCH');
      const next = URL.createObjectURL(file.blob);
      setSource(next);
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : 'Не удалось загрузить медиафайл';
      setError(text); message.error(text);
    } finally { setLoading(false); }
  };
  if (!audio && !video) return null;
  return <Card size="small" title={audio ? 'Аудиозапись' : 'Видеозапись'} style={{ marginTop: 10, maxWidth: '100%' }}>
    {!source ? <Button loading={loading} onClick={() => void load()}>Воспроизвести на странице</Button> : <>
      <Space wrap style={{ marginBottom: 8 }}>
        <Text type="secondary">Скорость</Text>
        <Select size="small" value={rate} options={playbackOptions} onChange={setRate} style={{ width: 92 }} />
        <Button size="small" onClick={() => { if (source) { URL.revokeObjectURL(source); setSource(null); } }}>Закрыть плеер</Button>
      </Space>
      {audio
        ? <audio ref={mediaRef as RefObject<HTMLAudioElement>} src={source} controls preload="metadata" style={{ width: '100%' }} />
        : <video ref={mediaRef as RefObject<HTMLVideoElement>} src={source} controls playsInline preload="metadata" style={{ width: '100%', maxHeight: 420, background: '#111' }} />}
    </>}
    {error && <Alert type="error" showIcon message={error} style={{ marginTop: 8 }} />}
    <Text strong>{title}</Text><br/><Text type="secondary">Доступ к файлу выдаёт API после проверки сессии и прав на документ; публичная прямая ссылка на закрытую запись не создаётся.</Text>
  </Card>;
}
