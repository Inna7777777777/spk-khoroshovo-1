import { useState } from 'react';
import { Alert, Button, Card, Input, Space, Typography } from 'antd';
import { api } from '../lib/api';

const { Paragraph, Text } = Typography;
type AssistantResponse = { status?: string; provider?: string; answer?: string; message?: string };

export default function PublicAssistantWidget({ compact = false }: { compact?: boolean }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function ask() {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setError('');
    setAnswer('');
    try {
      const result = await api<AssistantResponse>('public/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({ message: text }),
      });
      setAnswer(result.answer || result.message || 'Ответ не получен.');
      setQuestion('');
    } catch {
      setError('Не удалось связаться с ИИ-помощником. Попробуй позже.');
    } finally {
      setBusy(false);
    }
  }

  return <Card
    size={compact ? 'small' : 'default'}
    title={<span style={{ color: 'var(--ink)' }}>ИИ-помощник СПК</span>}
    style={{ borderColor: 'var(--cta)', background: 'linear-gradient(145deg, var(--surface), var(--page-warm))' }}
    extra={<Text style={{ color: 'var(--link)' }}>217-ФЗ · открытые сведения</Text>}
  >
    {!compact && <Paragraph type="secondary">Задай вопрос о кооперативе, опубликованных объявлениях, собраниях и работе портала. Не отправляй персональные данные, пароли и платёжные сведения.</Paragraph>}
    <Space direction="vertical" style={{ width: '100%' }}>
      <Input.TextArea
        value={question}
        onChange={event => setQuestion(event.target.value)}
        maxLength={4000}
        autoSize={{ minRows: compact ? 2 : 3, maxRows: 6 }}
        placeholder="Например: когда ближайшее собрание?"
        onPressEnter={event => { if (!event.shiftKey) { event.preventDefault(); void ask(); } }}
      />
      <Button type="primary" loading={busy} disabled={!question.trim()} onClick={() => void ask()} style={{ background: 'var(--grad-cta)', borderColor: 'var(--cta-deep)', color: 'var(--ink)' }}>
        Спросить ИИ
      </Button>
      {error && <Alert type="warning" showIcon message={error} />}
      {answer && <div role="status" style={{ borderLeft: '3px solid var(--cta)', padding: '8px 12px', background: 'var(--page-warm)', borderRadius: 6 }}>
        <Text strong style={{ color: 'var(--ink)' }}>Ответ помощника</Text>
        <Paragraph style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{answer}</Paragraph>
      </div>}
    </Space>
  </Card>;
}
