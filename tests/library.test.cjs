const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const lib = require('../desktop/library.cjs'),
  p = require('../desktop/providers.cjs');
test('impide salir del destino y acepta una subcarpeta', () => {
  assert.equal(lib.inside('C:/music', 'C:/music/a/song.mp3'), true);
  assert.equal(lib.inside('C:/music', 'C:/music/../secret/song.mp3'), false);
  assert.equal(lib.inside('C:/music', 'C:/musical/song.mp3'), false);
  assert.equal(lib.inside('C:/music', 'C:/music'), false);
});
test('normaliza nombres incompatibles con Windows y traversal', () => {
  assert.equal(lib.safePart('CON'), '_CON');
  assert.equal(lib.safePart('AC/DC: Hits?'), 'AC_DC_ Hits_');
  assert.equal(lib.safePart('..'), 'Sin identificar');
  assert.equal(lib.safePart('LPT1.'), '_LPT1');
});
test('las canciones del mismo nombre tienen destinos distintos', () => {
  const items = lib.planOrganization(
    [
      { id: '11111111', file: 'C:/s/one.mp3', artist: 'Artist', album: 'Album', title: 'Song' },
      { id: '22222222', file: 'C:/s/two.mp3', artist: 'Artist', album: 'Album', title: 'Song' },
    ],
    'C:/dest',
  );
  assert.notEqual(items[0].destination, items[1].destination);
});
test('copia sin modificar originales ni sobrescribir destinos; escanea subcarpetas', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amadeus-test-'));
  const src = path.join(root, 'source'),
    dest = path.join(root, 'organized');
  await fs.mkdir(path.join(src, 'album'), { recursive: true });
  const a = path.join(src, 'album', 'one.mp3'),
    b = path.join(src, 'two.FLAC');
  await fs.writeFile(a, 'original-a');
  await fs.writeFile(b, 'original-b');
  await fs.writeFile(path.join(src, 'ignore.txt'), 'text');
  const found = await lib.walk(src);
  assert.equal(found.length, 2);
  const plan = lib.planOrganization(
    [
      { id: '11111111', file: a, artist: 'A', album: 'B', title: 'Song' },
      { id: '22222222', file: b, artist: 'A', album: 'B', title: 'Song' },
    ],
    dest,
  );
  assert.equal((await lib.copyOrganized(plan, dest)).copied, 2);
  await fs.writeFile(plan[0].destination, 'do not overwrite');
  const second = await lib.copyOrganized(plan, dest);
  assert.equal(second.skipped, 2);
  assert.equal(await fs.readFile(a, 'utf8'), 'original-a');
  assert.equal(await fs.readFile(plan[0].destination, 'utf8'), 'do not overwrite');
  const escaped = [{ source: a, destination: path.join(root, 'escaped.mp3') }];
  await assert.rejects(lib.copyOrganized(escaped, dest), /Destino no permitido/);
});
test('no busca metadatos cuando falta el artista', async () => {
  const data = await p.enrich({ artist: 'Artista desconocido' });
  assert.ok(data.errors[0].includes('Sin artista'));
});
test('compara títulos sin acentos y elimina operadores de consultas', () => {
  assert.equal(p.normalize('Björk — Jóga'), p.normalize('Bjork Joga'));
  assert.ok(!p.clean('a" AND artist:(*)').includes('"'));
});
