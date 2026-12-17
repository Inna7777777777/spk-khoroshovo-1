import type { ParsedImport } from './document-import.js';
import { parseImportBytes } from './document-import.js';

export function oneCStatus() {
  const configured = Boolean(process.env.ONEC_ODATA_URL && process.env.ONEC_USERNAME && process.env.ONEC_PASSWORD);
  return { status: configured ? 'configured' : 'not_configured', mode: configured ? 'odata' : 'file_import', canImportFiles: true, canSync: configured };
}
export function parseOneCFile(fileName: string, mimeType: string, bytes: Buffer): ParsedImport {
  return parseImportBytes(fileName, mimeType, bytes);
}
export async function syncOneC(): Promise<{ status: string; message: string; imported: number }> {
  if (oneCStatus().status === 'not_configured') return { status: 'not_configured', message: 'Для OData синхронизации задайте ONEC_ODATA_URL, ONEC_USERNAME и ONEC_PASSWORD в серверном окружении.', imported: 0 };
  const base = process.env.ONEC_ODATA_URL!.replace(/\\/$/, '');
  const auth = Buffer.from(process.env.ONEC_USERNAME + ':' + process.env.ONEC_PASSWORD).toString('base64');
  const response = await fetch(base, { headers: { Authorization: 'Basic ' + auth, Accept: 'application/json' } });
  if (!response.ok) return { status: 'error', message: '1С OData вернула HTTP ' + response.status, imported: 0 };
  return { status: 'connected', message: 'Соединение с OData подтверждено. Автоматический импорт сущностей включается после согласования endpoint и схемы обмена 1С.', imported: 0 };
}
