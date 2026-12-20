import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildDocumentStoragePath, readStoredDocument, safeStorageFileName, writeStoredDocument } from './document-storage.js';

const previousRoot = process.env.STORAGE_ROOT;
const root = await mkdtemp(path.join(os.tmpdir(), 'spk-document-storage-'));
process.env.STORAGE_ROOT = root;

after(async () => {
  if (previousRoot === undefined) delete process.env.STORAGE_ROOT;
  else process.env.STORAGE_ROOT = previousRoot;
  await rm(root, { recursive: true, force: true });
});

test('builds a safe human-readable document path', () => {
  const relative = buildDocumentStoragePath({
    documentYear: 2026, category: 'RECEIPT', plotNumber: '42',
    versionId: 'version-id', versionNo: 3, fileName: '../../квитанция.pdf',
  });
  assert.match(relative, /^2026\/RECEIPT\/plot-42\/version-id-v3-/);
  assert.ok(relative.endsWith('.pdf'));
  assert.equal(safeStorageFileName('../../..'), 'document');
});

test('writes and reads document bytes under STORAGE_ROOT', async () => {
  const relative = '2026/PROTOCOL/common/version-v1-protocol.pdf';
  const bytes = Buffer.from('%PDF-test');
  await writeStoredDocument(relative, bytes);
  assert.deepEqual(await readStoredDocument(relative), bytes);
});

test('rejects paths that escape STORAGE_ROOT', async () => {
  await assert.rejects(() => readStoredDocument('../../etc/passwd'), /STORAGE_PATH_OUTSIDE_ROOT/);
});
