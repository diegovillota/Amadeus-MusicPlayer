const fs = require('node:fs/promises'),
  path = require('node:path'),
  crypto = require('node:crypto');
const extensions = new Set([
  '.mp3',
  '.flac',
  '.m4a',
  '.ogg',
  '.wav',
  '.aac',
  '.opus',
  '.aiff',
  '.wma',
]);
function inside(root, target) {
  const r = path.relative(path.resolve(root), path.resolve(target));
  return r !== '' && !r.startsWith('..' + path.sep) && r !== '..' && !path.isAbsolute(r);
}
function safePart(value) {
  let s = String(value || 'Sin identificar')
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 120);
  if (!s) s = 'Sin identificar';
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i.test(s)) s = '_' + s;
  return s;
}
async function walk(root, excluded = []) {
  const found = [];
  const dirs = [root];
  while (dirs.length) {
    const dir = dirs.pop();
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (e) {
      throw new Error('No se puede leer la carpeta: ' + dir);
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (excluded.some((x) => path.resolve(x) === path.resolve(p))) continue;
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) dirs.push(p);
      else if (e.isFile() && extensions.has(path.extname(e.name).toLowerCase())) found.push(p);
    }
  }
  return found.sort((a, b) => a.localeCompare(b));
}
async function readTrack(file, parseFile, root) {
  const stat = await fs.stat(file),
    m = await parseFile(file),
    p = m.common.picture?.[0];
  const parts = root && inside(root, file) ? path.relative(root, file).split(path.sep) : [],
    nested = parts.length >= 3,
    folderAlbum = nested ? parts[parts.length - 2] : null,
    folderArtist = nested ? parts[parts.length - 3] : null,
    filename = path.basename(file, path.extname(file)),
    prefix = /^(\d{1,3})[ ._-]+(.+)$/.exec(filename),
    nameMatch = /^(.+) - ([^-]+)$/.exec(prefix?.[2] || filename),
    nameArtist = nameMatch?.[2]?.trim(),
    nameTitle = nameMatch?.[1]?.trim();
  let artwork =
    p && p.data.length < 4000000
      ? 'data:' + p.format + ';base64,' + Buffer.from(p.data).toString('base64')
      : null;
  if (!artwork)
    for (const name of ['cover.jpg', 'folder.jpg', 'front.jpg', 'cover.png', 'folder.png']) {
      try {
        const location = path.join(path.dirname(file), name),
          info = await fs.stat(location);
        if (info.size > 4000000) continue;
        artwork =
          'data:image/' +
          (name.endsWith('.png') ? 'png' : 'jpeg') +
          ';base64,' +
          (await fs.readFile(location)).toString('base64');
        break;
      } catch {}
    }
  return {
    id: crypto.createHash('sha256').update(path.resolve(file)).digest('hex').slice(0, 24),
    file,
    size: stat.size,
    mtime: stat.mtimeMs,
    metadataVersion: 3,
    artistSource:
      m.common.artist || m.common.albumartist
        ? 'tags'
        : folderArtist
          ? 'folder'
          : nameArtist
            ? 'filename'
            : 'unknown',
    explicitAlbumArtist: !!m.common.albumartist,
    title: m.common.title || nameTitle || prefix?.[2] || filename,
    artist:
      m.common.artist ||
      m.common.albumartist ||
      folderArtist ||
      nameArtist ||
      'Artista desconocido',
    album: m.common.album || folderAlbum || 'Sin álbum',
    albumArtist:
      m.common.albumartist ||
      m.common.artist ||
      folderArtist ||
      nameArtist ||
      'Artista desconocido',
    year: m.common.year || null,
    number: m.common.track?.no || Number(prefix?.[1]) || 0,
    disc: m.common.disk?.no || 0,
    duration: m.format.duration || 0,
    format: m.format.codec || path.extname(file).slice(1).toUpperCase(),
    bitrate: Math.round((m.format.bitrate || 0) / 1000),
    sampleRate: m.format.sampleRate || 0,
    channels: m.format.numberOfChannels || 0,
    genre: m.common.genre?.join(', ') || '',
    cover: artwork,
    favorite: false,
  };
}
function planOrganization(tracks, root) {
  return tracks
    .filter((t) => !t.missing)
    .map((t) => {
      const artist = safePart(t.albumArtist || t.artist),
        album = safePart(t.album),
        prefix = t.number ? String(t.number).padStart(2, '0') + ' - ' : '';
      const name =
        prefix +
        safePart(t.title) +
        ' [' +
        t.id.slice(0, 8) +
        ']' +
        path.extname(t.file).toLowerCase();
      const destination = path.join(root, artist, album, name);
      if (!inside(root, destination)) throw Error('Destino fuera de la carpeta');
      return { id: t.id, source: t.file, destination, relative: path.relative(root, destination) };
    });
}
async function copyOrganized(plan, root) {
  let copied = 0,
    skipped = 0;
  const errors = [];
  for (const item of plan) {
    if (!inside(root, item.destination)) throw Error('Destino no permitido');
    try {
      await fs.mkdir(path.dirname(item.destination), { recursive: true });
      await fs.copyFile(item.source, item.destination, require('node:fs').constants.COPYFILE_EXCL);
      copied++;
    } catch (e) {
      if (e.code === 'EEXIST') skipped++;
      else errors.push({ file: path.basename(item.source), message: e.message });
    }
  }
  return { copied, skipped, errors };
}
module.exports = { extensions, inside, safePart, walk, readTrack, planOrganization, copyOrganized };
