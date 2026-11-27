const normalize = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const clean = (s) => String(s).replace(/[+\-!(){}\[\]^"~*?:\\/|&]/g, ' ');
async function json(url, options = {}) {
  const r = await fetch(url, {
    ...options,
    headers: { 'User-Agent': 'Amadeus/0.2 (personal desktop music player)', ...options.headers },
    signal: AbortSignal.timeout(15000),
  });
  if (r.status === 404) return null;
  if (!r.ok) throw Error('Servicio no disponible (' + r.status + ')');
  return r.json();
}
let mbQueue = Promise.resolve();
function musicbrainz(t) {
  const p = mbQueue.then(async () => {
    await new Promise((r) => setTimeout(r, 1100));
    const data = await json(
      'https://musicbrainz.org/ws/2/recording/?' +
        new URLSearchParams({
          fmt: 'json',
          limit: '5',
          query: 'recording:"' + clean(t.title) + '" AND artist:"' + clean(t.artist) + '"',
        }),
    );
    return data?.recordings?.find(
      (r) =>
        Number(r.score) >= 95 &&
        normalize(r.title) === normalize(t.title) &&
        r['artist-credit']?.some((a) => normalize(a.artist.name) === normalize(t.artist)),
    );
  });
  mbQueue = p.catch(() => {});
  return p;
}
async function enrich(t) {
  const o = { checkedAt: new Date().toISOString(), errors: [] };
  if (t.artist === 'Artista desconocido') {
    o.errors.push('Sin artista identificado. Revisa las etiquetas del archivo.');
    return o;
  }
  const data = await Promise.allSettled([
    musicbrainz(t),
    json(
      'https://lrclib.net/api/get?' +
        new URLSearchParams({
          track_name: t.title,
          artist_name: t.artist,
          album_name: t.album === 'Sin álbum' ? '' : t.album,
          duration: Math.round(t.duration),
        }),
    ),
    json(
      'https://es.wikipedia.org/w/api.php?' +
        new URLSearchParams({
          action: 'query',
          format: 'json',
          prop: 'extracts|info',
          exintro: '1',
          explaintext: '1',
          inprop: 'url',
          redirects: '1',
          titles: t.artist,
        }),
    ),
  ]);
  if (data[0].status === 'fulfilled' && data[0].value) {
    const r = data[0].value;
    o.recordingId = r.id;
    o.suggestedAlbum = r.releases?.[0]?.title;
    o.recordingUrl = 'https://musicbrainz.org/recording/' + r.id;
  } else o.errors.push('MusicBrainz: sin coincidencia fiable o servicio no disponible.');
  if (data[1].status === 'fulfilled' && data[1].value) {
    const l = data[1].value;
    o.lyrics = l.plainLyrics || '';
    o.syncedLyrics = l.syncedLyrics || '';
    o.instrumental = !!l.instrumental;
    o.lyricsUrl = 'https://lrclib.net';
  } else o.errors.push('LRCLIB: letra no encontrada o servicio no disponible.');
  if (data[2].status === 'fulfilled') {
    const p = Object.values(data[2].value?.query?.pages || {})[0];
    if (p?.extract) {
      o.biography = p.extract;
      o.biographyUrl = p.fullurl;
      o.biographyUnverified = true;
    }
  }
  return o;
}
module.exports = { normalize, clean, enrich };
