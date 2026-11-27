const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const { rangeFor, serveAudio } = require('../desktop/audio.cjs');
test('rangos de audio: completos, parciales, sufijos e inválidos', () => {
  assert.deepEqual(rangeFor(null, 100), { start: 0, end: 99, status: 200 });
  assert.deepEqual(rangeFor('bytes=10-19', 100), { start: 10, end: 19, status: 206 });
  assert.deepEqual(rangeFor('bytes=-10', 100), { start: 90, end: 99, status: 206 });
  assert.deepEqual(rangeFor('bytes=95-999', 100), { start: 95, end: 99, status: 206 });
  assert.equal(rangeFor('bytes=100-101', 100), null);
  assert.equal(rangeFor('bytes=20-10', 100), null);
  assert.equal(rangeFor('bytes=0-1,5-6', 100), null);
  assert.equal(rangeFor('bytes=-0', 100), null);
});
test('el protocolo entrega los bytes pedidos y duración detectable', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'amadeus-audio-'));
  const file = path.join(folder, 'track.wav');
  await fs.writeFile(file, Buffer.from([0, 1, 2, 3, 4, 5]));
  const r = await serveAudio(
    new Request('https://local/audio', { headers: { range: 'bytes=2-4' } }),
    file,
  );
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-length'), '3');
  assert.equal(r.headers.get('content-range'), 'bytes 2-4/6');
  assert.equal(r.headers.get('content-type'), 'audio/wav');
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [2, 3, 4]);
  const bad = await serveAudio(
    new Request('https://local/audio', { headers: { range: 'bytes=9-' } }),
    file,
  );
  assert.equal(bad.status, 416);
  assert.equal(bad.headers.get('content-range'), 'bytes */6');
});
