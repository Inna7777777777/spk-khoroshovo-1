import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const execFileAsync = promisify(execFile);
export const MAX_OCR_BYTES = 15 * 1024 * 1024;
export const MAX_OCR_PDF_PAGES = 50;
export const MAX_OCR_RASTER_DIMENSION = 2200;
export const MAX_OCR_RASTER_BYTES = 20 * 1024 * 1024;
export const MAX_OCR_TEXT_CHARS = 2_000_000;
export type OcrResult = { text: string; pagesCount: number; engine: 'tesseract-rus-eng' };
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  png: 'image/png', webp: 'image/webp',
};

export function validateOcrUpload(fileName: string, mimeType: string, bytes: Buffer): string {
  const safeName = fileName.split(/[\\/]/).pop()?.trim() ?? '';
  const ext = safeName.split('.').pop()?.toLowerCase() ?? '';
  if (!safeName || !MIME_BY_EXTENSION[ext]) throw new Error('OCR_EXTENSION_NOT_ALLOWED');
  if (mimeType !== MIME_BY_EXTENSION[ext]) throw new Error('OCR_MIME_MISMATCH');
  if (!bytes.length || bytes.length > MAX_OCR_BYTES) throw new Error('OCR_SIZE_INVALID');
  const signatureOk = ext === 'pdf' ? bytes.subarray(0, 5).toString('ascii') === '%PDF-'
    : ext === 'jpg' || ext === 'jpeg' ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    : ext === 'png' ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    : bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!signatureOk) throw new Error('OCR_FILE_SIGNATURE_INVALID');
  return ext;
}

export function normalizeOcrText(value: string): string {
  return value.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').split('\n').map(line => line.trimEnd()).join('\n').trim();
}

export function assertOcrRasterSize(size: number): void {
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_OCR_RASTER_BYTES) {
    throw new Error('OCR_RASTER_OUTPUT_TOO_LARGE');
  }
}

export function buildPdfRasterArgs(pdfPath: string, prefix: string, page: number): string[] {
  return ['-png', '-scale-to', String(MAX_OCR_RASTER_DIMENSION), '-f', String(page), '-l', String(page), pdfPath, prefix];
}

async function run(command: string, args: string[], timeout = 180_000): Promise<string> {
  const result = await execFileAsync(command, args, { encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  return result.stdout;
}

export async function recognizeDocumentOcr(fileName: string, mimeType: string, bytes: Buffer): Promise<OcrResult> {
  const ext = validateOcrUpload(fileName, mimeType, bytes);
  const directory = await mkdtemp(join(tmpdir(), 'spk-ocr-'));
  try {
    if (ext !== 'pdf') {
      const inputPath = join(directory, 'source.' + ext);
      await writeFile(inputPath, bytes, { flag: 'wx', mode: 0o600 });
      const text = normalizeOcrText(await run('tesseract', [inputPath, 'stdout', '-l', 'rus+eng']));
      return { text, pagesCount: 1, engine: 'tesseract-rus-eng' };
    }

    const pdfPath = join(directory, 'source.pdf');
    await writeFile(pdfPath, bytes, { flag: 'wx', mode: 0o600 });
    const info = await run('pdfinfo', [pdfPath], 30_000);
    const pages = Number(info.match(/^Pages:\s+(\d+)\s*$/m)?.[1] ?? 0);
    if (!Number.isInteger(pages) || pages < 1) throw new Error('OCR_PDF_PAGE_COUNT_UNAVAILABLE');
    if (pages > MAX_OCR_PDF_PAGES) throw new Error('OCR_PDF_TOO_MANY_PAGES');
    const prefix = join(directory, 'page');
    const deadline = Date.now() + 180_000;
    const pageTexts: string[] = [];
    let totalTextChars = 0;
    for (let page = 1; page <= pages; page++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('OCR_PROCESSING_TIMEOUT');
      const imagePath = prefix + '-' + page + '.png';
      await run('pdftoppm', buildPdfRasterArgs(pdfPath, prefix, page), remaining);
      try {
        const imageStat = await stat(imagePath); // Check the generated file before allocating its contents in memory.
        assertOcrRasterSize(imageStat.size);
        const imageBytes = await readFile(imagePath); // Fail closed if rasterization did not produce the expected page.
        assertOcrRasterSize(imageBytes.length); // Retain a post-read check against an unexpected file change.
        const text = normalizeOcrText(await run('tesseract', [imagePath, 'stdout', '-l', 'rus+eng'], Math.max(1, deadline - Date.now())));
        totalTextChars += text.length;
        if (totalTextChars > MAX_OCR_TEXT_CHARS) throw new Error('OCR_TEXT_TOO_LARGE');
        pageTexts.push('--- Страница ' + page + ' ---\n' + text);
      } finally {
        await rm(imagePath, { force: true }).catch(() => undefined);
      }
    }
    return { text: pageTexts.join('\n\n').trim(), pagesCount: pages, engine: 'tesseract-rus-eng' };
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}
