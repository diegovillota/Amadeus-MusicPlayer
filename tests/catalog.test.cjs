const test = require('node:test'),
  assert = require('node:assert/strict'),
  { organize } = require('../desktop/catalog.cjs');
test('agrupa un álbum con varios intérpretes y completa una copia local sin álbum', () => {
  const tracks = [
    {
      id: '1',
      title: 'Tema',
      artist: 'Artista',
      albumArtist: 'Artista',
      album: 'Disco',
      cover: 'portada',
      number: 1,
    },
    { id: '2', title: 'Otro tema', artist: 'Invitado', albumArtist: 'Invitado', album: 'Disco' },
    { id: '3', title: 'Tema', artist: 'Artista', albumArtist: 'Artista', album: 'Sin álbum' },
  ];
  organize(tracks);
  assert.equal(tracks[0].collectionKey, tracks[1].collectionKey);
  assert.equal(tracks[2].album, 'Disco');
  assert.equal(tracks[2].cover, 'portada');
  assert.equal(tracks[2].collectionKey, tracks[0].collectionKey);
});
test('no inventa un álbum cuando dos discos locales contienen la misma canción', () => {
  const tracks = [
    { title: 'Tema', artist: 'Artista', album: 'Disco 1' },
    { title: 'Tema', artist: 'Artista', album: 'Disco 2' },
    { title: 'Tema', artist: 'Artista', album: 'Sin álbum' },
  ];
  organize(tracks);
  assert.equal(tracks[2].album, 'Sin álbum');
});
