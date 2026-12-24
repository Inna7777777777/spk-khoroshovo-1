import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertOcrRasterSize, buildPdfRasterArgs, MAX_OCR_BYTES, MAX_OCR_RASTER_BYTES, MAX_OCR_RASTER_DIMENSION, normalizeOcrText, validateOcrUpload } from './ocr.js';

const png = Buffer.from([137,80,78,71,13,10,26,10,0]);
const jpeg = Buffer.from([0xff,0xd8,0xff,0,1]);
const pdf = Buffer.from('%PDF-1.7\n');
const webp = Buffer.from('RIFF0000WEBP');

describe('OCR upload validation', () => {
  it('accepts supported PDF and image formats with matching MIME types', () => {
    assert.equal(validateOcrUpload('scan.pdf', 'application/pdf', pdf), 'pdf');
    assert.equal(validateOcrUpload('scan.jpg', 'image/jpeg', jpeg), 'jpg');
    assert.equal(validateOcrUpload('scan.jpeg', 'image/jpeg', jpeg), 'jpeg');
    assert.equal(validateOcrUpload('scan.png', 'image/png', png), 'png');
    assert.equal(validateOcrUpload('scan.webp', 'image/webp', webp), 'webp');
  });
  it('rejects unsupported extensions and MIME mismatches', () => {
    assert.throws(() => validateOcrUpload('scan.tiff', 'image/tiff', png), /OCR_EXTENSION_NOT_ALLOWED/);
    assert.throws(() => validateOcrUpload('scan.png', 'image/jpeg', png), /OCR_MIME_MISMATCH/);
  });
  it('rejects empty, oversized and forged files', () => {
    assert.throws(() => validateOcrUpload('scan.png', 'image/png', Buffer.alloc(0)), /OCR_SIZE_INVALID/);
    assert.throws(() => validateOcrUpload('scan.png', 'image/png', Buffer.alloc(MAX_OCR_BYTES + 1, 1)), /OCR_SIZE_INVALID/);
    assert.throws(() => validateOcrUpload('scan.png', 'image/png', Buffer.from('not a png')), /OCR_FILE_SIGNATURE_INVALID/);
  });
});

describe('OCR text normalization', () => {
  it('normalizes line endings, removes NULs and trims trailing whitespace', () => {
    assert.equal(normalizeOcrText('  Протокол\r\nстрока  \r\n\u0000 '), 'Протокол\nстрока');
  });
});

describe('PDF OCR raster limits', () => {
  it('renders one page at a bounded longest-edge size instead of rasterizing the whole PDF at 200 DPI', () => {
    assert.deepEqual(buildPdfRasterArgs('/tmp/source.pdf', '/tmp/page', 7), [
      '-png', '-scale-to', String(MAX_OCR_RASTER_DIMENSION), '-f', '7', '-l', '7', '/tmp/source.pdf', '/tmp/page',
    ]);
    assert.equal(MAX_OCR_RASTER_DIMENSION, 2200);
  });
});

describe('OCR raster output size guard', () => {
  it('accepts a raster at the configured limit and rejects oversized or invalid sizes', () => {
    assert.doesNotThrow(() => assertOcrRasterSize(MAX_OCR_RASTER_BYTES));
    assert.throws(() => assertOcrRasterSize(MAX_OCR_RASTER_BYTES + 1), /OCR_RASTER_OUTPUT_TOO_LARGE/);
    assert.throws(() => assertOcrRasterSize(0), /OCR_RASTER_OUTPUT_TOO_LARGE/);
    assert.throws(() => assertOcrRasterSize(-1), /OCR_RASTER_OUTPUT_TOO_LARGE/);
    assert.throws(() => assertOcrRasterSize(Number.NaN), /OCR_RASTER_OUTPUT_TOO_LARGE/);
  });
});
