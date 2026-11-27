const fs = require('node:fs'),
  fsp = require('node:fs/promises'),
  path = require('node:path'),
  { Readable } = require('node:stream');
const types = {
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aiff': 'audio/aiff',
  '.wma': 'audio/x-ms-wma',
};
function rangeFor(header, size) {
  if (!header) return { start: 0, end: size - 1, status: 200 };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!m || (!m[1] && !m[2])) return null;
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])),
    end = m[1] && m[2] ? Number(m[2]) : size - 1;
  end = Math.min(end, size - 1);
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= size ||
    end < start
  )
    return null;
  return { start, end, status: 206 };
}
async function serveAudio(request, file) {
  try {
    const { size } = await fsp.stat(file);
    const r = rangeFor(request.headers.get('range'), size);
    const headers = {
      'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
    };
    if (!r)
      return new Response(null, {
        status: 416,
        headers: { ...headers, 'Content-Range': 'bytes */' + size },
      });
    headers['Content-Length'] = String(r.end - r.start + 1);
    if (r.status === 206) headers['Content-Range'] = 'bytes ' + r.start + '-' + r.end + '/' + size;
    if (request.method === 'HEAD') return new Response(null, { status: r.status, headers });
    return new Response(Readable.toWeb(fs.createReadStream(file, { start: r.start, end: r.end })), {
      status: r.status,
      headers,
    });
  } catch {
    return new Response('Audio no disponible', {
      status: 404,
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  }
}
module.exports = { rangeFor, serveAudio };
