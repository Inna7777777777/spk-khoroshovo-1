import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

export const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
export const IMPORT_MIME: Record<string, string> = {
  csv: 'text/csv',
  json: 'application/json',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
export type ImportRow = { label: string; monthRub: number | null; yearRub: number | null; periodRub: number | null; note: string; status: string };
export type ParsedImport = { sha256: string; rows: ImportRow[]; rawRows: Record<string, unknown>[]; format: string };

function csvRows(source: string): Record<string, unknown>[] {
  const first = source.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (c === '"') { if (quoted && source[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (c === delimiter && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) { if (c === '\r' && source[i + 1] === '\n') i++; row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  const headers = (rows.shift() ?? []).map(v => v.toLocaleLowerCase('ru-RU'));
  return rows.map(values => Object.fromEntries(headers.map((key, index) => [key, values[index] ?? ''])));
}
function xmlDecode(value: string): string {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
}
function unzip(buffer: Buffer, wanted: string): string {
  let offset = 0;
  while (offset + 30 < buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) { offset++; continue; }
    const method = buffer.readUInt16LE(offset + 8);
    const compressed = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLength).toString('utf8');
    const start = offset + 30 + nameLength + extraLength;
    const data = buffer.subarray(start, start + compressed);
    if (name === wanted) {
      if (method === 0) return data.toString('utf8');
      if (method === 8) return inflateRawSync(data).toString('utf8');
      throw new Error('XLSX_COMPRESSION_UNSUPPORTED');
    }
    offset = start + compressed;
  }
  throw new Error('XLSX_PART_NOT_FOUND:' + wanted);
}
function xlsxRows(buffer: Buffer): Record<string, unknown>[] {
  const sheet = unzip(buffer, 'xl/worksheets/sheet1.xml');
  const sharedXml = (() => { try { return unzip(buffer, 'xl/sharedStrings.xml'); } catch { return ''; } })();
  const shared = [...sharedXml.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/g)]
    .map(m => [...m[1]!.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => xmlDecode(x[1]!)).join(''));
  const matrix = [...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(row => {
    const cells: Array<{ index: number; value: string }> = [];
    for (const cell of row[1]!.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const ref = cell[1]!.match(/r="([A-Z]+)\d+"/)?.[1] ?? 'A';
      const index = [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const value = cell[2]!.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? cell[2]!.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? '';
      cells.push({ index, value: /t="s"/.test(cell[1]!) ? shared[Number(value)] ?? '' : xmlDecode(value) });
    }
    const result: string[] = []; for (const cell of cells) result[cell.index] = cell.value; return result;
  });
  const headers = matrix.shift() ?? [];
  return matrix.map(values => Object.fromEntries(headers.map((header, index) => [String(header ?? '').trim().toLocaleLowerCase('ru-RU'), values[index] ?? ''])));
}
function numeric(value: unknown): number | null {
  const raw = String(value ?? '').replace(/[\s\u00a0]/g, '').replace(/,/g, '.').replace(/[₽р]/gi, '');
  if (!raw || raw === '—' || raw === '-') return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}
function pick(row: Record<string, unknown>, patterns: RegExp[]): unknown {
  const key = Object.keys(row).find(candidate => patterns.some(pattern => pattern.test(candidate)));
  return key === undefined ? undefined : row[key];
}
function hasPersonalData(value: string): boolean {
  return /(?:\+7|8)[\s(-]*\d{3}[)\s-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value)
    || /\b[А-ЯЁ][а-яё-]+\s+[А-ЯЁ][а-яё-]+(?:\s+[А-ЯЁ][а-яё-]+)?\b/.test(value)
    || /\b(?:ул\.?|улица|дом|д\.)\s*\S+/i.test(value);
}
export function parseImportBytes(fileName: string, mimeType: string, bytes: Buffer): ParsedImport {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (!IMPORT_MIME[ext]) throw new Error('IMPORT_EXTENSION_NOT_ALLOWED');
  if (mimeType !== IMPORT_MIME[ext]) throw new Error('IMPORT_MIME_MISMATCH');
  if (!bytes.length || bytes.length > MAX_IMPORT_BYTES) throw new Error('IMPORT_SIZE_INVALID');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  let rawRows: Record<string, unknown>[];
  if (ext === 'csv') rawRows = csvRows(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  else if (ext === 'json') {
    const parsed = JSON.parse(bytes.toString('utf8')) as unknown;
    const candidate = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? ((parsed as Record<string, unknown>).rows ?? (parsed as Record<string, unknown>).lines) : null);
    if (!Array.isArray(candidate)) throw new Error('IMPORT_JSON_ROWS_REQUIRED');
    rawRows = candidate.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object' && !Array.isArray(row));
  } else rawRows = xlsxRows(bytes);
  const rows = rawRows.map(row => ({
    label: String(pick(row, [/наимен|статья|расход|работ|^name$|^article$/i]) ?? '').trim(),
    monthRub: numeric(pick(row, [/за месяц|месяц|monthly|month/i])),
    yearRub: numeric(pick(row, [/за год|год|annual|year/i])),
    periodRub: numeric(pick(row, [/17 мес|17 месяц|за период|period|total/i])),
    note: String(pick(row, [/примеч|коммент|note|описан/i]) ?? '').trim(),
    status: String(pick(row, [/статус|status/i]) ?? '').trim(),
  })).filter(row => !hasPersonalData(row.label) && !hasPersonalData(row.note) && !hasPersonalData(row.status)
    && (row.label || row.monthRub !== null || row.yearRub !== null || row.periodRub !== null))
    .map((row, index) => ({ ...row, label: row.label || 'Статья ' + (index + 1) }));
  return { sha256, rows, rawRows, format: ext };
}
