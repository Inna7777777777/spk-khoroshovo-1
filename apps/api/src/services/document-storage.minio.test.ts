import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReadPresignedUrl, readStoredDocument, writeStoredDocument } from './document-storage.js';

test('real MinIO validates SigV4 and SHA-256, enforces If-None-Match, and authorizes only valid presigned GET', async () => {
  const endpoint = process.env.S3_ENDPOINT;
  const bucket = process.env.S3_BUCKET;
  assert.ok(endpoint, 'S3_ENDPOINT must target the MinIO service');
  assert.ok(bucket, 'S3_BUCKET must be configured');
  assert.equal(process.env.S3_FORCE_PATH_STYLE, 'true');
  assert.equal(process.env.STORAGE_DRIVER, 's3');

  const key = `ci-integration/${Date.now()}-sigv4-document.bin`;
  const payload = Buffer.from('SPK Хорошово-1 live MinIO integration: SHA-256 + SigV4');
  const expectedSha256 = createHash('sha256').update(payload).digest('hex');

  // This PUT is signed by the production storage implementation. MinIO itself
  // validates the AWS4-HMAC-SHA256 signature and the x-amz-content-sha256 digest.
  await writeStoredDocument(key, payload);
  console.log('MinIO signed PUT: HTTP 200; SigV4 accepted by MinIO');

  const readBack = await readStoredDocument(key);
  assert.deepEqual(readBack, payload);
  assert.equal(createHash('sha256').update(readBack).digest('hex'), expectedSha256);
  console.log(`MinIO GET via signed application request: HTTP 200; SHA-256 ${expectedSha256} verified`);

  // The driver sends If-None-Match: * on every immutable object PUT.
  await assert.rejects(
    () => writeStoredDocument(key, Buffer.from('replacement must never overwrite archive')),
    /S3_OBJECT_ALREADY_EXISTS_HTTP_412/
  );
  console.log('MinIO duplicate PUT with If-None-Match: *: HTTP 412; overwrite refused');

  const signedUrl = new URL(await createReadPresignedUrl(key, 90));
  assert.equal(signedUrl.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.equal(signedUrl.searchParams.get('X-Amz-Expires'), '90');
  assert.match(signedUrl.searchParams.get('X-Amz-Signature') ?? '', /^[a-f0-9]{64}$/);
  const signedResponse = await fetch(signedUrl);
  assert.equal(signedResponse.status, 200);
  assert.deepEqual(Buffer.from(await signedResponse.arrayBuffer()), payload);
  assert.equal(signedResponse.headers.get('x-amz-meta-sha256'), expectedSha256);
  console.log('MinIO presigned GET (90-second expiry): HTTP 200; signature and SHA-256 metadata accepted');

  const tamperedUrl = new URL(signedUrl);
  const signature = tamperedUrl.searchParams.get('X-Amz-Signature')!;
  tamperedUrl.searchParams.set('X-Amz-Signature', (signature[0] === '0' ? '1' : '0') + signature.slice(1));
  const tamperedResponse = await fetch(tamperedUrl);
  assert.equal(tamperedResponse.status, 403);
  await tamperedResponse.body?.cancel();
  console.log('MinIO presigned GET with modified signature: HTTP 403; signature rejected');

  const unsignedUrl = new URL(`${endpoint!.replace(/\/$/, '')}/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`);
  const unsignedResponse = await fetch(unsignedUrl);
  assert.equal(unsignedResponse.status, 403);
  await unsignedResponse.body?.cancel();
  console.log('MinIO anonymous GET without authorization: HTTP 403; access denied');
});
