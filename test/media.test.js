import assert from 'node:assert/strict';
import test from 'node:test';
import { extractViewOnce } from '../src/media.js';

const MAX = 50 * 1024 * 1024;
const img = (extra = {}) => ({
  mimetype: 'image/jpeg',
  fileLength: 12345,
  url: 'https://example.invalid/x',
  mediaKey: Buffer.from('k'),
  ...extra,
});

test('view-once image/video/audio valid (semua wrapper)', () => {
  for (const wrapper of ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension']) {
    const r = extractViewOnce({ [wrapper]: { message: { imageMessage: img() } } }, MAX);
    assert.equal(r.ok, true, wrapper);
    assert.equal(r.kind, 'image');
  }
  const video = extractViewOnce(
    { viewOnceMessageV2: { message: { videoMessage: img({ mimetype: 'video/mp4' }) } } },
    MAX,
  );
  assert.equal(video.kind, 'video');
  const audio = extractViewOnce(
    {
      viewOnceMessage: {
        message: { audioMessage: img({ mimetype: 'audio/ogg; codecs=opus', ptt: true }) },
      },
    },
    MAX,
  );
  assert.equal(audio.kind, 'audio');
  assert.equal(audio.ptt, true);
});

test('media langsung dengan flag viewOnce valid', () => {
  const r = extractViewOnce({ imageMessage: img({ viewOnce: true }) }, MAX);
  assert.equal(r.ok, true);
});

test('bukan view-once ditolak', () => {
  const r = extractViewOnce({ imageMessage: img() }, MAX);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'not-view-once');
});

test('quoted kosong / bukan media ditolak tanpa crash', () => {
  assert.equal(extractViewOnce(null, MAX).code, 'no-quote');
  assert.equal(extractViewOnce({}, MAX).code, 'not-media');
  assert.equal(extractViewOnce({ conversation: 'halo' }, MAX).code, 'not-media');
});

test('ukuran melebihi batas ditolak (termasuk fileLength Long)', () => {
  const big = extractViewOnce(
    { viewOnceMessage: { message: { imageMessage: img({ fileLength: MAX + 1 }) } } },
    MAX,
  );
  assert.equal(big.code, 'too-large');
  const long = extractViewOnce(
    {
      viewOnceMessage: {
        message: { imageMessage: img({ fileLength: { low: 0, high: 1 } }) }, // 4 GB
      },
    },
    MAX,
  );
  assert.equal(long.code, 'too-large');
});

test('mime aneh & data media kosong ditolak', () => {
  const mime = extractViewOnce(
    { viewOnceMessage: { message: { imageMessage: img({ mimetype: 'application/pdf' }) } } },
    MAX,
  );
  assert.equal(mime.code, 'bad-mime');
  const empty = extractViewOnce(
    {
      viewOnceMessage: {
        message: { imageMessage: { mimetype: 'image/jpeg', fileLength: 10 } },
      },
    },
    MAX,
  );
  assert.equal(empty.code, 'no-media-data');
});
