'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CREATOR_AUDIO_CONTENT_TYPES,
  CREATOR_AUDIO_FILE_ACCEPT,
  MAX_CREATOR_AUDIO_UPLOAD_BYTES,
  resolveCreatorAudioContentType,
  validateCreatorAudioFile,
} = require('./creatorAudioContract.js');

test('creator audio contract matches finalized accepted audio formats', () => {
  assert.deepEqual(CREATOR_AUDIO_CONTENT_TYPES, [
    'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/webm',
  ]);
  for (const extension of ['mp4', 'm4a', 'aac', 'ogg', 'opus', 'webm']) {
    assert.match(CREATOR_AUDIO_FILE_ACCEPT, new RegExp(`\\.${extension}(?:,|$)`));
  }
  assert.equal(resolveCreatorAudioContentType('audio/mp4', 'track.mp4'), 'audio/mp4');
  assert.equal(resolveCreatorAudioContentType('', 'track.m4a'), 'audio/m4a');
  assert.equal(resolveCreatorAudioContentType('audio/x-m4a', 'track.m4a'), 'audio/m4a');
  assert.equal(resolveCreatorAudioContentType('audio/wav', 'track.wav'), null);
  assert.equal(resolveCreatorAudioContentType('audio/mpeg', 'track.mp3'), null);
});

test('creator audio upload validation enforces the 16 MiB default cap', () => {
  assert.equal(MAX_CREATOR_AUDIO_UPLOAD_BYTES, 16 * 1024 * 1024);
  assert.deepEqual(validateCreatorAudioFile({ mimeType: 'audio/aac', fileName: 'song.aac', sizeBytes: MAX_CREATOR_AUDIO_UPLOAD_BYTES }), { ok: true, contentType: 'audio/aac' });
  assert.deepEqual(validateCreatorAudioFile({ mimeType: 'audio/aac', fileName: 'song.aac', sizeBytes: MAX_CREATOR_AUDIO_UPLOAD_BYTES + 1 }), { ok: false, reason: 'too_large' });
  assert.deepEqual(validateCreatorAudioFile({ mimeType: 'audio/wav', fileName: 'song.wav', sizeBytes: 1200 }), { ok: false, reason: 'unsupported_format' });
  assert.deepEqual(validateCreatorAudioFile({ mimeType: 'audio/aac', fileName: 'song.aac', sizeBytes: 0 }), { ok: false, reason: 'invalid_size' });
});
