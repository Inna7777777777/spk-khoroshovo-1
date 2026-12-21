import { createHash, createHmac } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type StorageDriver = 'fs' | 'db' | 's3';
export interface StoredDocument { storagePath: string | null; bytes?: Buffer }
type S3Config = { endpoint: URL; region: string; bucket: string; accessKeyId: string; secretAccessKey: string; forcePathStyle: boolean };

function s3Config(): S3Config {
  const endpoint = process.env.S3_ENDPOINT?.trim() || process.env.STORAGE_S3_ENDPOINT?.trim() || '';
  const region = process.env.S3_REGION?.trim() || process.env.STORAGE_S3_REGION?.trim() || 'us-east-1';
  const bucket = process.env.S3_BUCKET?.trim() || process.env.STORAGE_S3_BUCKET?.trim() || '';
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim() || process.env.STORAGE_S3_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim() || process.env.STORAGE_S3_SECRET_ACCESS_KEY?.trim() || '';
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) throw new Error('S3_STORAGE_CONFIGURATION_MISSING');
  const url = new URL(endpoint);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('S3_ENDPOINT_INVALID');
  if (url.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) throw new Error('S3_ENDPOINT_HTTPS_REQUIRED');
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('S3_BUCKET_INVALID');
  if (!/^[a-z0-9-]{1,64}$/.test(region)) throw new Error('S3_REGION_INVALID');
  return { endpoint: url, region, bucket, accessKeyId, secretAccessKey, forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? process.env.STORAGE_S3_FORCE_PATH_STYLE ?? 'false') === 'true' };
}

export function storageDriver(): StorageDriver {
  const value = (process.env.STORAGE_DRIVER ?? 'fs').trim().toLowerCase();
  if (value !== 'fs' && value !== 'db' && value !== 's3') throw new Error('STORAGE_DRIVER_MUST_BE_FS_DB_OR_S3');
  if (value === 's3') s3Config();
  return value;
}

export function safeStorageFileName(input: string): string {
  const basename = path.basename(input).normalize('NFKC');
  const extension = path.extname(basename).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 12);
  const stem = path.basename(basename, path.extname(basename)).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+|[.-]+$/g, '').slice(0, 90) || 'document';
  return stem + extension;
}

function storageRoot(): string { return path.resolve(process.env.STORAGE_ROOT?.trim() || '/data/storage'); }
function resolveStoragePath(relativePath: string): string {
  if (!relativePath || path.isAbsolute(relativePath)) throw new Error('INVALID_STORAGE_PATH');
  const root = storageRoot(), target = path.resolve(root, relativePath);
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
  const plotFolder = input.plotNumber ? 'plot-' + input.plotNumber.normalize('NFKC').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+|[.-]+$/g, '').slice(0, 48) : 'common';
  return path.posix.join(String(year), category, plotFolder, `${input.versionId}-v${input.versionNo}-${safeStorageFileName(input.fileName)}`);
}

function sha256(value: Buffer | string): string { return createHash('sha256').update(value).digest('hex'); }
function hmac(key: Buffer | string, value: string): Buffer { return createHmac('sha256', key).update(value).digest(); }
function awsEncode(value: string): string { return encodeURIComponent(value).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase()); }
function awsPath(value: string): string { return value.split('/').map(awsEncode).join('/'); }
function signingKey(secret: string, date: string, region: string): Buffer {
  const dateKey = hmac('AWS4' + secret, date);
  return hmac(hmac(hmac(dateKey, region), 's3'), 'aws4_request');
}
function objectUrl(config: S3Config, key: string): URL {
  const url = new URL(config.endpoint);
  const encodedKey = awsPath(key);
  if (config.forcePathStyle) url.pathname = `${url.pathname.replace(/\/$/, '')}/${awsEncode(config.bucket)}/${encodedKey}`;
  else { url.hostname = `${config.bucket}.${url.hostname}`; url.pathname = `${url.pathname.replace(/\/$/, '')}/${encodedKey}`; }
  return url;
}
function authorization(config: S3Config, method: string, url: URL, payloadHash: string, extraHeaders: Record<string, string> = {}) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const headers: Record<string, string> = { host: url.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate, ...extraHeaders };
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map(name => `${name}:${headers[name]!.trim().replace(/\s+/g, ' ')}\n`).join('');
  const signedHeaders = names.join(';');
  const canonicalRequest = [method, url.pathname, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${date}/${config.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n');
  const signature = hmac(signingKey(config.secretAccessKey, date, config.region), stringToSign).toString('hex');
  return { amzDate, headers, authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` };
}

export async function createReadPresignedUrl(key: string, expiresSeconds = 300): Promise<string> {
  const config = s3Config();
  if (!Number.isInteger(expiresSeconds) || expiresSeconds < 1 || expiresSeconds > 604800) throw new Error('S3_PRESIGN_EXPIRY_INVALID');
  const url = objectUrl(config, key);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${config.region}/s3/aws4_request`;
  const params: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresSeconds),
    'X-Amz-SignedHeaders': 'host',
  };
  const canonicalQuery = Object.entries(params).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${awsEncode(k)}=${awsEncode(v)}`).join('&');
  const canonicalRequest = ['GET', url.pathname, canonicalQuery, `host:${url.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n');
  params['X-Amz-Signature'] = hmac(signingKey(config.secretAccessKey, date, config.region), stringToSign).toString('hex');
  for (const [keyName,value] of Object.entries(params)) url.searchParams.set(keyName,value);
  return url.toString();
}

async function s3Request(method: 'PUT'|'GET', key: string, bytes?: Buffer): Promise<Buffer | void> {
  const config = s3Config(), url = objectUrl(config, key);
  const payload = bytes ?? Buffer.alloc(0), digest = sha256(payload);
  const headers: Record<string, string> = method === 'PUT' ? { 'if-none-match': '*', 'x-amz-meta-sha256': sha256(payload), 'content-type': 'application/octet-stream' } : {};
  const signed = authorization(config, method, url, digest, headers);
  const response = await fetch(url, { method, headers: { ...signed.headers, ...headers, authorization: signed.authorization }, body: method === 'PUT' ? payload : undefined, signal: AbortSignal.timeout(Number(process.env.S3_TIMEOUT_MS || 15000)) });
  if (!response.ok) {
    const status = response.status;
    await response.body?.cancel().catch(() => undefined);
    throw new Error(status === 403 ? 'S3_ACCESS_DENIED' : status === 412 ? 'S3_OBJECT_ALREADY_EXISTS_HTTP_412' : `S3_REQUEST_FAILED_${status}`);
  }
  if (method === 'GET') {
    const result = Buffer.from(await response.arrayBuffer());
    if (sha256(result) !== response.headers.get('x-amz-meta-sha256')) throw new Error('S3_OBJECT_CHECKSUM_METADATA_MISMATCH');
    return result;
  }
}

export async function writeStoredDocument(relativePath: string, bytes: Buffer): Promise<void> {
  const driver = storageDriver();
  if (driver === 's3') { await s3Request('PUT', relativePath, bytes); return; }
  const target = resolveStoragePath(relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes, { flag: 'wx', mode: 0o640 });
}

export async function readStoredDocument(relativePath: string): Promise<Buffer> {
  if (storageDriver() === 's3') return await s3Request('GET', relativePath) as Buffer;
  return readFile(resolveStoragePath(relativePath));
}

export async function removeStoredDocument(relativePath: string): Promise<void> {
  if (storageDriver() === 's3') throw new Error('S3_ARCHIVE_OBJECTS_ARE_IMMUTABLE');
  // This legacy helper remains for local fs cleanup only. S3 objects are never deleted here.
  const { rm } = await import('node:fs/promises');
  await rm(resolveStoragePath(relativePath), { force: true });
}
