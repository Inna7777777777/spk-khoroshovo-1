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

import { createServer } from 'node:http';
import { createReadPresignedUrl, removeStoredDocument, storageDriver } from './document-storage.js';

test('S3-compatible driver uploads immutably, verifies sha256, signs expiring GET links, and denies unauthorized reads', async () => {
  const envKeys = ['STORAGE_DRIVER','S3_ENDPOINT','S3_REGION','S3_BUCKET','S3_ACCESS_KEY_ID','S3_SECRET_ACCESS_KEY','S3_FORCE_PATH_STYLE','S3_PRESIGN_TTL_SECONDS'] as const;
  const previous = new Map(envKeys.map(key => [key, process.env[key]]));
  const objects = new Map<string, { bytes: Buffer; sha256: string }>();
  let denyReads = false;
  let badChecksum = false;
  const server = createServer(async (request, response) => {
    const parsedUrl = new URL(request.url ?? '/', 'http://localhost');
    const key = decodeURIComponent(parsedUrl.pathname.replace(/^\/spk-test-bucket\//, ''));
    if (request.method === 'PUT') {
      if (!String(request.headers.authorization ?? '').startsWith('AWS4-HMAC-SHA256 ')) { response.statusCode = 403; response.end(); return; }
      if (objects.has(key)) { response.statusCode = 412; response.end(); return; }
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const bytes = Buffer.concat(chunks);
      objects.set(key, { bytes, sha256: badChecksum ? '0'.repeat(64) : String(request.headers['x-amz-meta-sha256'] ?? '') });
      response.statusCode = 200; response.end(); return;
    }
    if (request.method === 'GET') {
      if (denyReads || (!request.headers.authorization && !parsedUrl.searchParams.has('X-Amz-Signature'))) { response.statusCode = 403; response.end(); return; }
      const object = objects.get(key);
      if (!object) { response.statusCode = 404; response.end(); return; }
      response.setHeader('x-amz-meta-sha256', object.sha256);
      response.end(object.bytes); return;
    }
    response.statusCode = 405; response.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    Object.assign(process.env, {
      STORAGE_DRIVER: 's3', S3_ENDPOINT: `http://127.0.0.1:${address.port}`, S3_REGION: 'us-east-1',
      S3_BUCKET: 'spk-test-bucket', S3_ACCESS_KEY_ID: 'test-access-key', S3_SECRET_ACCESS_KEY: 'test-secret-key',
      S3_FORCE_PATH_STYLE: 'true', S3_PRESIGN_TTL_SECONDS: '120',
    });
    assert.equal(storageDriver(), 's3');
    const key = '2026/PROTOCOL/common/archive-1-v1-act.pdf';
    const bytes = Buffer.from('%PDF-test-archive');
    await writeStoredDocument(key, bytes);
    assert.deepEqual(await readStoredDocument(key), bytes);
    await assert.rejects(() => writeStoredDocument(key, Buffer.from('replacement')), /S3_OBJECT_ALREADY_EXISTS/);
    const signed = new URL(await createReadPresignedUrl(key, 120));
    assert.equal(signed.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
    assert.equal(signed.searchParams.get('X-Amz-Expires'), '120');
    assert.match(signed.searchParams.get('X-Amz-Signature') ?? '', /^[a-f0-9]{64}$/);
    const limitedRead = await fetch(signed);
    assert.equal(limitedRead.status, 200);
    assert.deepEqual(Buffer.from(await limitedRead.arrayBuffer()), bytes);
    await assert.rejects(() => createReadPresignedUrl(key, 604801), /S3_PRESIGN_EXPIRY_INVALID/);
    await assert.rejects(() => removeStoredDocument(key), /S3_ARCHIVE_OBJECTS_ARE_IMMUTABLE/);
    denyReads = true;
    await assert.rejects(() => readStoredDocument(key), /S3_ACCESS_DENIED/);
    denyReads = false;
    assert.equal(objects.has(key), true);
    assert.deepEqual(await readStoredDocument(key), bytes);
    const corruptKey = '2026/AUDIT_ACT/common/checksum-failure.pdf';
    badChecksum = true;
    await writeStoredDocument(corruptKey, Buffer.from('checksum-test'));
    badChecksum = false;
    await assert.rejects(() => readStoredDocument(corruptKey), /S3_OBJECT_CHECKSUM_METADATA_MISMATCH/);
  } finally {
    for (const key of envKeys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
