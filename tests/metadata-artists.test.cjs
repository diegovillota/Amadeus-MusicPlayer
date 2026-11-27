const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path'),
  Profiles = require('../desktop/artists.cjs'),
  { readTrack } = require('../desktop/library.cjs');
test('etiquetas tienen prioridad y las carpetas completan solo metadatos ausentes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amadeus-tags-'));
  try {
    const dir = path.join(root, 'Artista carpeta', 'Álbum carpeta');
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, '03 - Tema.wav');
    await fs.writeFile(file, 'audio');
    await fs.writeFile(path.join(dir, 'folder.jpg'), 'cover');
    const base = { common: {}, format: {} };
    const inferred = await readTrack(file, async () => base, root);
    assert.equal(inferred.artist, 'Artista carpeta');
    assert.equal(inferred.album, 'Álbum carpeta');
    assert.equal(inferred.title, 'Tema');
    assert.equal(inferred.number, 3);
    assert.ok(inferred.cover);
    const tagged = await readTrack(
      file,
      async () => ({
        common: {
          artist: 'Artista etiquetas',
          albumartist: 'Artista álbum',
          album: 'Álbum etiquetas',
          title: 'Título etiquetas',
          track: { no: 9 },
        },
        format: {},
      }),
      root,
    );
    assert.equal(tagged.albumArtist, 'Artista álbum');
    assert.equal(tagged.artist, 'Artista etiquetas');
    assert.equal(tagged.album, 'Álbum etiquetas');
    assert.equal(tagged.number, 9);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
test('fotos de artistas se guardan en caché y no consultan internet sin autorización de ajustes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amadeus-artists-')),
    original = global.fetch;
  let calls = 0;
  try {
    global.fetch = async () => {
      calls++;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          type: 'standard',
          thumbnail: { source: 'https://thumb.wikimedia.org/test.jpg' },
          content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Test' } },
        }),
      };
    };
    const profiles = new Profiles(root);
    assert.deepEqual(await profiles.get(['Test'], false), { Test: {} });
    assert.equal(calls, 0);
    assert.ok((await profiles.get(['Test'], true)).Test.image);
    await profiles.get(['Test'], true);
    assert.equal(calls, 1);
    assert.ok((await new Profiles(root).get(['Test'], false)).Test.image);
  } finally {
    global.fetch = original;
    await fs.rm(root, { recursive: true, force: true });
  }
});
