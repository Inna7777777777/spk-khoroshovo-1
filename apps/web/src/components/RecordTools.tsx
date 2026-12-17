import { useMemo, useState, type ReactNode } from 'react';
import { Button, Input, Select, Space } from 'antd';

type RecordRow = Record<string, unknown>;
type Props<T extends RecordRow> = {
  rows: T[];
  fileName: string;
  statusField?: string;
  children: (filteredRows: T[]) => ReactNode;
};

function printable(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function download(name: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function RecordTools<T extends RecordRow>({ rows, fileName, statusField = 'status', children }: Props<T>) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const statuses = useMemo(() => [...new Set(rows.map(row => printable(row[statusField])).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru')), [rows, statusField]);
  const filtered = useMemo(() => rows.filter(row => {
    const text = Object.values(row).map(printable).join(' ').toLocaleLowerCase('ru-RU');
    return text.includes(query.trim().toLocaleLowerCase('ru-RU')) && (status === 'all' || printable(row[statusField]) === status);
  }), [rows, query, status, statusField]);
  const exportCsv = () => {
    const columns = [...new Set(filtered.flatMap(row => Object.keys(row)))];
    const cell = (value: unknown) => '"' + printable(value).replace(/"/g, '""') + '"';
    const csv = [columns.map(cell).join(';'), ...filtered.map(row => columns.map(key => cell(row[key])).join(';'))].join('\r\n');
    download(fileName + '.csv', '\uFEFF' + csv, 'text/csv;charset=utf-8');
  };
  const exportJson = () => download(fileName + '.json', JSON.stringify(filtered, null, 2), 'application/json;charset=utf-8');
  return <div className="record-tools">
    <Space wrap style={{ width: '100%', marginBottom: 12 }}>
      <Input.Search allowClear value={query} onChange={event => setQuery(event.target.value)} placeholder="Поиск по таблице" style={{ minWidth: 220, flex: 1 }} />
      {statuses.length > 0 && <Select value={status} onChange={setStatus} style={{ minWidth: 170 }} options={[{ value: 'all', label: 'Все значения' }, ...statuses.map(value => ({ value, label: value }))]} />}
      <Button onClick={exportCsv}>Экспорт CSV</Button>
      <Button onClick={exportJson}>Экспорт JSON</Button>
    </Space>
    {children(filtered)}
  </div>;
}
