const normalize = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
function organize(tracks) {
  const tagged = tracks.filter((t) => t.album && t.album !== 'Sin álbum');
  for (const t of tracks) {
    if (t.album !== 'Sin álbum') continue;
    const matches = tagged.filter(
      (x) =>
        normalize(x.title) === normalize(t.title) &&
        (normalize(x.artist) === normalize(t.artist) ||
          normalize(x.artist).split('feat')[0] === normalize(t.artist).split('feat')[0]),
    );
    const albums = new Set(matches.map((x) => normalize(x.album)));
    if (albums.size === 1) {
      const source = matches[0];
      t.album = source.album;
      t.albumArtist = source.albumArtist;
      t.number ||= source.number;
      t.disc ||= source.disc;
      t.year ||= source.year;
      t.cover ||= source.cover;
      t.albumSource = 'matching-local-track';
    }
  }
  const groups = new Map();
  for (const t of tracks) {
    const key = normalize(t.album);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  for (const [key, items] of groups) {
    const explicit = [
      ...new Set(items.filter((t) => t.explicitAlbumArtist).map((t) => t.albumArtist)),
    ];
    const artists = [...new Set(items.map((t) => t.albumArtist || t.artist))];
    const label =
      explicit.length === 1
        ? explicit[0]
        : artists.length === 1
          ? artists[0]
          : artists.every((a) => a.split(',')[0].trim() === artists[0].split(',')[0].trim())
            ? artists[0].split(',')[0].trim()
            : 'Varios artistas';
    const title =
      items.find((t) => t.albumSource !== 'matching-local-track')?.album || items[0].album;
    for (const t of items) {
      t.collectionKey = key;
      t.collectionArtist = label;
      t.album = title;
    }
  }
  return tracks;
}
module.exports = { organize, normalize };
