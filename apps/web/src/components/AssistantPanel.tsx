import { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, Select, Space, Spin, Tag, Typography } from 'antd';
import { api } from '../lib/api';

const { Text, Paragraph } = Typography;
type Provider = 'auto' | 'gigachat' | 'deepseek';
type Status = { enabled: boolean; providers: { gigachat: boolean; deepseek: boolean; defaultProvider: string }; privacyMode: string };

export default function AssistantPanel() {
  const [provider, setProvider] = useState<Provider>('auto');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [used, setUsed] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => { api<Status>('assistant/status').then(setStatus).catch(() => setStatus(null)); }, []);
  async function ask() {
    if (!question.trim() || loading) return;
    setLoading(true); setError(''); setAnswer('');
    try {
      const result = await api<{ provider: string; answer: string }>('assistant/chat', { method: 'POST', body: JSON.stringify({ provider, message: question.trim() }) });
      setAnswer(result.answer); setUsed(result.provider);
    } catch (e) {
      const code = e instanceof Error ? e.message : 'ASSISTANT_ERROR';
      setError(code.includes('PERSONAL_DATA') ? 'Не отправляй сюда телефоны, адреса, email, паспортные данные или другие персональные сведения.' : code.includes('NOT_CONFIGURED') ? 'Провайдер ещё не подключён: на сервере не настроены секретные ключи.' : code.includes('RATE_LIMITED') ? 'Превышен лимит запросов. Попробуй позже.' : 'Не удалось получить ответ. Проверь подключение и настройки провайдера.');
    } finally { setLoading(false); }
  }
  return <Card title="СПК-Ассистент" extra={<Tag color="cyan">AI</Tag>}>
    <Paragraph>Помощник по работе с порталом и общим вопросам. Не вводи персональные данные и сведения из закрытых документов.</Paragraph>
    <Space wrap style={{ marginBottom: 12 }}>
      <Select value={provider} onChange={setProvider} style={{ minWidth: 190 }} options={[{ value: 'auto', label: 'Автовыбор модели' }, { value: 'gigachat', label: 'GigaChat' }, { value: 'deepseek', label: 'DeepSeek' }]} />
      <Text type="secondary">GigaChat: {status?.providers.gigachat ? 'настроен' : 'не подключён'} · DeepSeek: {status?.providers.deepseek ? 'настроен' : 'не подключён'}</Text>
    </Space>
    <Input.TextArea value={question} onChange={e => setQuestion(e.target.value)} rows={4} maxLength={4000} placeholder="Напиши вопрос..." onPressEnter={e => { if (!e.shiftKey) { e.preventDefault(); void ask(); } }} />
    <Button type="primary" onClick={() => void ask()} disabled={!question.trim() || loading} loading={loading} style={{ marginTop: 12 }}>Спросить</Button>
    {error && <Alert type="warning" showIcon message={error} style={{ marginTop: 12 }} />}
    {loading && <Spin style={{ display: 'block', marginTop: 16 }} />}
    {answer && <Card size="small" title={used === 'gigachat' ? 'Ответ GigaChat' : 'Ответ DeepSeek'} style={{ marginTop: 16 }}><Paragraph style={{ whiteSpace: 'pre-wrap' }}>{answer}</Paragraph></Card>}
  </Card>;
}
