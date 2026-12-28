import { useEffect, useId, useRef, useState } from 'react';
import { Room, RoomEvent, Track, createLocalTracks } from 'livekit-client';
import { Alert, Button, Card, Input, Space, Tag, Typography } from 'antd';
import { dataAdapter, type CaptchaChallenge } from '../lib/dataAdapter';

const { Text } = Typography;
type Mode = 'public' | 'private';
type CallKind = 'CHAT' | 'MEETING';
type MediaKind = 'AUDIO' | 'VIDEO';
type CaptchaState = { challenge: CaptchaChallenge | null; answer: string; response: string };

function mediaError(error: unknown): string {
  const value = error as { name?: string; message?: string };
  if (value?.name === 'NotAllowedError' || value?.name === 'PermissionDeniedError') return 'Браузер запретил доступ к микрофону или камере. Разреши доступ для этого сайта в настройках браузера и повтори подключение.';
  if (value?.name === 'NotFoundError' || value?.name === 'DevicesNotFoundError') return 'Не найден микрофон или камера. Проверь подключённые устройства и выбранный режим звонка.';
  if (value?.name === 'NotReadableError' || value?.name === 'TrackStartError') return 'Микрофон или камера заняты другим приложением. Закрой использующие их программы и попробуй снова.';
  if (/ice|webrtc|websocket|network|connection|timeout/i.test(value?.message ?? '')) return 'Не удалось установить WebRTC-соединение с медиасервером. Проверь интернет, VPN и доступность сети.';
  return value?.message || 'Не удалось подключиться к медиасерверу LiveKit.';
}

export default function LiveKitCallPanel({ mode, kind = 'CHAT', meetingId, enabled = true, onClose }: {
  mode: Mode;
  kind?: CallKind;
  meetingId?: string;
  enabled?: boolean;
  onClose?: () => void;
}) {
  const captchaMountId = useId().replace(/:/g, '');
  const captchaMountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<Room | null>(null);
  const mediaRef = useRef<HTMLDivElement>(null);
  const [captcha, setCaptcha] = useState<CaptchaState>({ challenge: null, answer: '', response: '' });
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [mediaKind, setMediaKind] = useState<MediaKind>('AUDIO');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected'>('idle');
  const [statusText, setStatusText] = useState(enabled ? 'Готово к подключению' : 'Вызовы временно недоступны');
  const [error, setError] = useState('');
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);

  const refreshCaptcha = async () => {
    setCaptchaLoading(true);
    try {
      const challenge = await dataAdapter.loadCaptcha();
      setCaptcha({ challenge, answer: '', response: '' });
    } catch {
      setCaptcha({ challenge: null, answer: '', response: '' });
      setError('Не удалось загрузить CAPTCHA. Обнови страницу или попробуй позже.');
    } finally {
      setCaptchaLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'public') void refreshCaptcha();
  }, [mode]);

  useEffect(() => {
    if (status === 'idle') setStatusText(enabled ? 'Готово к подключению' : 'Вызовы временно недоступны');
  }, [enabled, status]);

  useEffect(() => {
    const challenge = captcha.challenge;
    if (mode !== 'public' || !challenge?.siteKey || challenge.provider === 'hmac' || !captchaMountRef.current) return;
    const host = document.createElement('div');
    host.id = 'spk-livekit-captcha-' + captchaMountId;
    captchaMountRef.current.replaceChildren(host);
    const render = () => {
      const widgets = window as unknown as { turnstile?: { render: (node: HTMLElement, options: Record<string, unknown>) => void }; smartCaptcha?: { render: (node: HTMLElement, options: Record<string, unknown>) => void } };
      try {
        if (challenge.provider === 'turnstile' && widgets.turnstile) widgets.turnstile.render(host, { sitekey: challenge.siteKey, callback: (token: string) => setCaptcha(old => ({ ...old, response: token })) });
        if (challenge.provider === 'smartcaptcha' && widgets.smartCaptcha) widgets.smartCaptcha.render(host, { sitekey: challenge.siteKey, callback: (token: string) => setCaptcha(old => ({ ...old, response: token })) });
      } catch { setError('Не удалось загрузить внешний виджет CAPTCHA. Обнови проверку.'); }
    };
    const src = challenge.provider === 'turnstile'
      ? 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      : 'https://smartcaptcha.yandexcloud.net/captcha.js?render=onload';
    let script = document.querySelector<HTMLScriptElement>('script[data-spk-captcha="' + challenge.provider + '"]');
    if (!script) {
      script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.defer = true;
      script.dataset.spkCaptcha = challenge.provider;
      document.head.appendChild(script);
    }
    const widgets = window as unknown as { turnstile?: unknown; smartCaptcha?: unknown };
    if ((challenge.provider === 'turnstile' && widgets.turnstile) || (challenge.provider === 'smartcaptcha' && widgets.smartCaptcha)) render();
    else script.addEventListener('load', render, { once: true });
    return () => { script?.removeEventListener('load', render); captchaMountRef.current?.replaceChildren(); };
  }, [mode, captcha.challenge?.provider, captcha.challenge?.siteKey, captchaMountId]);

  useEffect(() => () => { void roomRef.current?.disconnect(); }, []);

  function attachTrack(track: { attach: () => HTMLMediaElement }) {
    const element = track.attach();
    element.style.maxWidth = '100%';
    element.style.maxHeight = '360px';
    element.style.width = '100%';
    element.style.borderRadius = '12px';
    mediaRef.current?.appendChild(element);
  }

  async function connect() {
    if (!enabled || roomRef.current || (kind === 'MEETING' && !meetingId)) return;
    setStatus('connecting');
    setStatusText('Подключение к медиасерверу...');
    setError('');
    let room: Room | null = null;
    try {
      let access: { serverUrl: string; token: string; roomName: string };
      if (mode === 'public') {
        const challenge = captcha.challenge;
        if (!challenge) throw new Error('CAPTCHA_NOT_READY');
        const captchaPayload = challenge.provider === 'hmac'
          ? { token: challenge.token, answer: captcha.answer }
          : { response: captcha.response };
        if (challenge.provider === 'hmac' ? !captcha.answer.trim() : !captcha.response.trim()) throw new Error('CAPTCHA_REQUIRED');
        access = await dataAdapter.requestPublicGuestCallAccess({ roomCode: roomCode.trim(), captcha: captchaPayload });
      } else {
        const response = await dataAdapter.requestCallAccess({ kind, ...(kind === 'MEETING' ? { meetingId } : { channelSlug: 'general' }) });
        if (!('serverUrl' in response) || !('token' in response)) throw new Error('message' in response ? response.message : 'LiveKit не настроен на сервере.');
        access = response;
      }
      room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      room.on(RoomEvent.TrackSubscribed, track => attachTrack(track));
      room.on(RoomEvent.TrackUnsubscribed, track => track.detach().forEach(element => element.remove()));
      room.on(RoomEvent.Disconnected, () => {
        roomRef.current = null;
        setStatus('idle');
        setStatusText('Соединение завершено');
        setMicOn(true);
        setCameraOn(false);
        mediaRef.current?.replaceChildren();
      });
      await room.connect(access.serverUrl, access.token);
      const tracks = await createLocalTracks({ audio: true, video: mediaKind === 'VIDEO' });
      for (const track of tracks) {
        await room.localParticipant.publishTrack(track);
        attachTrack(track);
      }
      setMicOn(true);
      setCameraOn(mediaKind === 'VIDEO');
      setStatus('connected');
      setStatusText('В эфире');
    } catch (cause) {
      await room?.disconnect().catch(() => undefined);
      roomRef.current = null;
      setStatus('idle');
      setStatusText('Не удалось подключиться');
      const code = cause instanceof Error ? cause.message : '';
      setError(code === 'CAPTCHA_REQUIRED' || code === 'CAPTCHA_NOT_READY'
        ? 'Пройди CAPTCHA перед подключением.'
        : code === 'CAPTCHA_INVALID'
          ? 'Проверка CAPTCHA не пройдена. Получи новое задание и повтори попытку.'
          : code === 'RATE_LIMITED' || code === 'GUEST_CALL_RATE_LIMIT'
            ? 'Слишком много попыток подключения. Подожди немного и попробуй снова.'
            : code === 'GUEST_CALL_ACCESS_UNAVAILABLE'
              ? 'Не удалось подготовить публичный звонок. Медиасервер временно недоступен. Попробуй подключиться немного позже.'
              : code === 'LIVEKIT_CONFIGURATION_MISSING'
                ? 'Публичные звонки временно не настроены на сервере. Сообщи администратору СПК.'
                : mediaError(cause));
      if (mode === 'public' && /CAPTCHA/.test(code)) await refreshCaptcha();
    }
  }

  async function disconnect() {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) await room.disconnect();
    setStatus('idle');
    setStatusText('Соединение завершено');
    setMicOn(true);
    setCameraOn(false);
    mediaRef.current?.replaceChildren();
    onClose?.();
  }

  async function toggleMic() {
    if (!roomRef.current) return;
    try { const next = !micOn; await roomRef.current.localParticipant.setMicrophoneEnabled(next); setMicOn(next); }
    catch (cause) { setError(mediaError(cause)); }
  }

  async function toggleCamera() {
    if (!roomRef.current) return;
    try {
      const next = !cameraOn;
      await roomRef.current.localParticipant.setCameraEnabled(next);
      setCameraOn(next);
      if (next) {
        const track = roomRef.current.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
        if (track) attachTrack(track);
      }
    } catch (cause) { setError(mediaError(cause)); }
  }

  return <Card className="livekit-call-panel" title={mode === 'public' ? 'Бесплатная консультация · аудио и видео' : kind === 'MEETING' ? 'Закрытое видеособрание' : 'Закрытый аудио- и видеозвонок'} style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      {mode === 'public' && <>
        <Text>Подключение доступно без входа в личный кабинет. Для открытой комнаты оставь поле кода пустым; для закрытой по приглашению введи код комнаты.</Text>
        <Input value={roomCode} maxLength={32} placeholder="Код комнаты (необязательно)" onChange={event => setRoomCode(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))} disabled={status !== 'idle'} />
        <Card size="small" title="Проверка CAPTCHA" style={{ background: 'var(--page-warm)', borderColor: 'var(--border)' }}>
          {captcha.challenge?.provider === 'hmac'
            ? <><Text>{captcha.challenge.question}</Text><Input inputMode="numeric" value={captcha.answer} onChange={event => setCaptcha(old => ({ ...old, answer: event.target.value }))} placeholder="Ответ" /></>
            : <><div id={captchaMountId} ref={captchaMountRef} /><Text type="secondary">{captcha.challenge?.provider === 'turnstile' ? 'Заверши Cloudflare Turnstile.' : 'Заверши Яндекс SmartCaptcha.'}</Text><Input value={captcha.response} onChange={event => setCaptcha(old => ({ ...old, response: event.target.value }))} placeholder="Токен CAPTCHA" /></>}
          <Button type="link" size="small" loading={captchaLoading} onClick={() => void refreshCaptcha()}>Обновить CAPTCHA</Button>
        </Card>
      </>}
      <Space wrap>
        <Button type={mediaKind === 'AUDIO' ? 'primary' : 'default'} disabled={status !== 'idle'} onClick={() => setMediaKind('AUDIO')}>Аудио</Button>
        <Button type={mediaKind === 'VIDEO' ? 'primary' : 'default'} disabled={status !== 'idle'} onClick={() => setMediaKind('VIDEO')}>Видео</Button>
        <Button type="primary" loading={status === 'connecting'} disabled={!enabled || status !== 'idle' || (mode === 'public' && !captcha.challenge)} onClick={() => void connect()}>Подключиться</Button>
        <Button danger disabled={status === 'idle'} onClick={() => void disconnect()}>Завершить звонок</Button>
      </Space>
      <Space wrap align="center">
        <Tag color={status === 'connected' ? 'gold' : status === 'connecting' ? 'gold' : 'default'}>{statusText}</Tag>
        {status === 'connected' && <>
          <Button size="small" onClick={() => void toggleMic()}>{micOn ? 'Выключить микрофон' : 'Включить микрофон'}</Button>
          <Button size="small" onClick={() => void toggleCamera()}>{cameraOn ? 'Выключить камеру' : 'Включить камеру'}</Button>
        </>}
      </Space>
      <div ref={mediaRef} className="call-media" style={{ display: status === 'connected' ? 'grid' : 'none', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }} />
      {error && <Alert type="error" showIcon message="Не удалось подключиться" description={error} />}
      <Text type="secondary">Медиапоток передаётся напрямую через защищённое соединение LiveKit/WebRTC. Запись звонка не запускается автоматически.</Text>
    </Space>
  </Card>;
}
