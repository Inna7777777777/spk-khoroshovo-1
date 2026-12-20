import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type StorageDriver = 'fs' | 'db';
export interface StoredDocument { storagePath: string | null; bytes?: Buffer }

export function storageDriver(): StorageDriver {
  const value = (process.env.STORAGE_DRIVER ?? 'fs').trim().toLowerCase();
  if (value !== 'fs' && value !== 'db') throw new Error('STORAGE_DRIVER_MUST_BE_FS_OR_DB');
  return value;
}

export function safeStorageFileName(input: string): string {
  const basename = path.basename(input).normalize('NFKC');
  const extension = path.extname(basename).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 12);
  const stem = path.basename(basename, path.extname(basename))
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 90) || 'document';
  return stem + extension;
}

function storageRoot(): string {
  return path.resolve(process.env.STORAGE_ROOT?.trim() || '/data/storage');
}

function resolveStoragePath(relativePath: string): string {
  if (!relativePath || path.isAbsolute(relativePath)) throw new Error('INVALID_STORAGE_PATH');
  const root = storageRoot();
  const target = path.resolve(root, relativePath);
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error('STORAGE_PATH_OUTSIDE_ROOT');
  return target;
}

export function buildDocumentStoragePath(input: {
  documentYear: number | null; category: string; plotNumber: string | null;
  versionId: string; versionNo: number; fileName: string;
}): string {
  const year = input.documentYear ?? new Date().getFullYear();
  if (!Number.isInteger(year) || year < 1900 || year > 2200) throw new Error('INVALID_DOCUMENT_YEAR');
  const category = input.category.replace(/[^A-Z0-9_-]/g, '');
  if (!category) throw new Error('INVALID_DOCUMENT_CATEGORY');
  const plotFolder = input.plotNumber
    ? 'plot-' + input.plotNumber.normalize('NFKC').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+|[.-]+$/g, '').slice(0, 48)
    : 'common';
  return path.posix.join(String(year), category, plotFolder, `${input.versionId}-v${input.versionNo}-${safeStorageFileName(input.fileName)}`);
}

export async function writeStoredDocument(relativePath: string, bytes: Buffer): Promise<void> {
  const target = resolveStoragePath(relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes, { flag: 'wx', mode: 0o640 });
}

export async function readStoredDocument(relativePath: string): Promise<Buffer> {
  return readFile(resolveStoragePath(relativePath));
}

export async function removeStoredDocument(relativePath: string): Promise<void> {
  await rm(resolveStoragePath(relativePath), { force: true });
}
