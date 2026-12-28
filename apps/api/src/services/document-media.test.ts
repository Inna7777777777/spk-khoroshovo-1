import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOCUMENT_MEDIA_MIME_BY_EXTENSION, isAllowedMediaSignature } from './document-media.js';

test('allows only known audio/video extensions and MIME types', () => {
  assert.deepEqual(Object.keys(DOCUMENT_MEDIA_MIME_BY_EXTENSION).sort(), ['mp3','mp4','ogg','wav','webm']);
});

test('validates media magic bytes rather than trusting the client MIME type', () => {
  assert.equal(isAllowedMediaSignature('mp3', Buffer.from('ID3')), true);
  assert.equal(isAllowedMediaSignature('mp3', Buffer.from([0xff, 0xfb, 0x90])), true);
  assert.equal(isAllowedMediaSignature('wav', Buffer.from('RIFF0000WAVE')), true);
  assert.equal(isAllowedMediaSignature('ogg', Buffer.from('OggS')), true);
  assert.equal(isAllowedMediaSignature('mp4', Buffer.from([0,0,0,24,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d])), true);
  assert.equal(isAllowedMediaSignature('webm', Buffer.from([0x1a,0x45,0xdf,0xa3])), true);
  assert.equal(isAllowedMediaSignature('mp4', Buffer.from('not a video')), false);
  assert.equal(isAllowedMediaSignature('exe', Buffer.from('MZ')), false);
});
