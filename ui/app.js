'use strict';
const $ = (s) => document.querySelector(s),
  api = window.amadeus;
let audio = $('#audio'),
  spareAudio = document.createElement('audio'),
  fade = null,
  fadeTimer = 0;
const audioNodes = new WeakMap();
spareAudio.preload = 'metadata';
document.body.append(spareAudio);
let initialCollection = true;
let artistProfiles = {},
  artistRequests = new Set();
let playlists = [],
  playlistId = null,
  albumGroup = null,
  drawerOpen = false,
  screenMode = false,
  playlistAction = 'create',
  waveAbort,
  waveBusy = false;
let tracks = [],
  settings = {
    leftVisible: true,
    rightVisible: true,
    leftWidth: 235,
    rightWidth: 305,
    spectrum: true,
    online: true,
    libraryVisible: true,
    browserExpanded: true,
    theme: 'dark',
    customTheme: { background: '#080808', panel: '#101010', text: '#bcbcbc', accent: '#adc0c7' },
  },
  view = 'library',
  artistFilter = '',
  albumFilter = '',
  genreFilter = '',
  folderFilter = '',
  sortKey = 'artist',
  sortDirection = 1,
  selectedId = null,
  currentId = null,
  rightTab = 'lyrics',
  leftTab = 'bio',
  folderMode = false,
  shuffle = false,
  repeat = false,
  organization = null,
  context,
  analyser,
  frequencyData,
  peaks = [],
  waveformToken = 0,
  loadingIds = new Set();
const Theme = window.AmadeusTheme,
  collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
let themeDraft,
  themePalette,
  filterCache,
  trackPage = 0,
  queueLimit = 100,
  lyricRows = [],
  lyricOwner = null,
  activeLyric = -1,
  spectrumFrame = 0,
  lastSpectrumTime = 0,
  searchTimer;
const pageSize = 200,
  waveformCache = new Map();
let liveWaveData;
const preview = !api,
  demo = new URLSearchParams(location.search).has('demo');
function node(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}
function time(n) {
  n = Number.isFinite(n) ? n : 0;
  return Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
}
function status(s) {
  $('#status').textContent = s;
}
function selected() {
  return tracks.find((t) => t.id === selectedId) || tracks.find((t) => t.id === currentId);
}
function current() {
  return tracks.find((t) => t.id === currentId);
}
function cover(selector, t) {
  const e = $(selector),
    src = t?.cover || '';
  if (e._coverSource === src) return;
  e._coverSource = src;
  e.replaceChildren();
  if (src) {
    const img = node('img');
    img.src = src;
    img.alt = t.album || 'Portada';
    img.decoding = 'async';
    e.append(img);
  } else e.append(node('span', '♪'));
}
function filtered() {
  const q = $('#search').value.toLocaleLowerCase(),
    key = JSON.stringify([
      q,
      view,
      playlistId,
      albumGroup,
      artistFilter,
      albumFilter,
      genreFilter,
      folderFilter,
      sortKey,
      sortDirection,
    ]);
  if (filterCache?.tracks === tracks && filterCache.key === key) return filterCache.list;
  const source =
    view === 'playlists' && playlistId
      ? (playlists.find((p) => p.id === playlistId)?.trackIds || [])
          .map((id) => tracks.find((t) => t.id === id))
          .filter(Boolean)
      : tracks;
  const list = source
    .filter(
      (t) =>
        (!albumGroup || albumKey(t) === albumGroup) &&
        (view !== 'favorites' || t.favorite) &&
        (!artistFilter ||
          t.artist === artistFilter ||
          (t.albumArtist || t.artist) === artistFilter) &&
        (!albumFilter || t.album === albumFilter) &&
        (!genreFilter || t.genre === genreFilter) &&
        (!folderFilter || t.relative.replace(/\\/g, '/').startsWith(folderFilter)) &&
        [t.title, t.artist, t.album, t.genre, t.relative].join(' ').toLocaleLowerCase().includes(q),
    )
    .sort((a, b) => {
      const x = a[sortKey] || '',
        y = b[sortKey] || '';
      return (
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : collator.compare(String(x), String(y))) * sortDirection ||
        collator.compare(a.album, b.album) ||
        a.disc - b.disc ||
        a.number - b.number
      );
    });
  filterCache = { tracks, key, list };
  return list;
}
function applyTheme(input) {
  const normalized = Theme.normalize(input);
  themePalette = Theme.palette(normalized);
  document.documentElement.dataset.theme = normalized.theme;
  document.documentElement.style.colorScheme = themePalette.scheme;
  for (const [key, value] of Object.entries(themePalette))
    if (key !== 'scheme') document.documentElement.style.setProperty('--' + key, value);
  drawWave();
  updateSpectrum();
}
function appearance() {
  settings.libraryVisible = true;
  let left = settings.leftVisible ? settings.leftWidth : 0,
    right = settings.rightVisible ? settings.rightWidth : 0;
  const center = true,
    available = Math.max(340, window.innerWidth - 360);
  if (center && left + right > available) {
    const ratio = available / (left + right);
    if (left) left = Math.max(170, left * ratio);
    if (right) right = Math.max(170, right * ratio);
  }
  document.documentElement.style.setProperty('--left', left + 'px');
  document.documentElement.style.setProperty('--right', right + 'px');
  const work = $('.workspace');
  work.classList.toggle('left-hidden', !settings.leftVisible);
  work.classList.toggle('right-hidden', !settings.rightVisible);
  work.classList.toggle('center-hidden', !center);
  work.style.gridTemplateColumns = center
    ? [left + 'px', left ? '5px' : '0', 'minmax(0,1fr)', right ? '5px' : '0', right + 'px'].join(
        ' ',
      )
    : settings.rightVisible
      ? [left + 'px', left ? '5px' : '0', '0', '0', 'minmax(0,1fr)'].join(' ')
      : 'minmax(0,1fr) 0 0 0 0';
  $('#centralLibrary').hidden = !center;
  document.body.classList.toggle('library-collapsed', !center);
  document.body.classList.toggle('spectrum-hidden', !settings.spectrum);
  $('.workspace').classList.toggle('drawer-open', drawerOpen && !settings.rightVisible);
  $('#drawerControls').hidden = settings.leftVisible || settings.rightVisible;
  resizeCanvases();
  applyTheme($('#settingsDialog').open && themeDraft ? themeDraft : settings);
}
async function saveAppearance() {
  try {
    if (api)
      await api.saveSettings({
        leftVisible: settings.leftVisible,
        rightVisible: settings.rightVisible,
        leftWidth: settings.leftWidth,
        rightWidth: settings.rightWidth,
        spectrum: settings.spectrum,
        libraryVisible: settings.libraryVisible,
        browserExpanded: settings.browserExpanded,
      });
    else localStorage.setItem('amadeus-layout', JSON.stringify(settings));
  } catch (e) {
    status(e.message);
  }
}
function render() {
  const list = filtered();
  const pages = Math.max(1, Math.ceil(list.length / pageSize));
  trackPage = Math.min(trackPage, pages - 1);
  $('.pagination').hidden = pages === 1;
  $('#pageInfo').textContent = trackPage + 1 + ' / ' + pages;
  $('#previousPage').disabled = trackPage === 0;
  $('#nextPage').disabled = trackPage === pages - 1;
  $('#totalCount').textContent = tracks.length + ' canciones';
  $('#visibleCount').textContent =
    list.length + ' pistas · ' + time(list.reduce((n, t) => n + t.duration, 0));
  $('#selectionSummary').textContent =
    [artistFilter, albumFilter, genreFilter, folderFilter].filter(Boolean).join(' / ') ||
    'Toda la colección';
  $('#trackRows').replaceChildren();
  $('#emptyState').hidden = !!list.length;
  if (!list.length && tracks.length) {
    $('#emptyState h2').textContent = 'Sin resultados';
    $('#emptyState p').textContent = 'Prueba otra búsqueda o elimina los filtros.';
    $('#emptyChooseFolder').hidden = true;
  } else {
    $('#emptyState h2').textContent = 'Tu colección, en Amadeus.';
    $('#emptyState p').textContent = 'Elige una carpeta para reunir y ordenar tus canciones.';
    $('#emptyChooseFolder').hidden = false;
  }
  (settings.libraryVisible === false
    ? []
    : list.slice(trackPage * pageSize, (trackPage + 1) * pageSize)
  ).forEach((t, i) => {
    const row = node(
      'tr',
      undefined,
      'track' +
        (selectedId === t.id ? ' selected' : '') +
        (currentId === t.id ? ' playing' : '') +
        (t.missing ? ' missing' : ''),
    );
    row.dataset.id = t.id;
    row.tabIndex = 0;
    row.setAttribute('aria-label', t.title + ' de ' + t.artist);
    row.onclick = () => {
      selectedId = t.id;
      document
        .querySelectorAll('#trackRows tr')
        .forEach((x) => x.classList.toggle('selected', x.dataset.id === t.id));
      sides();
      $('#refreshInfo').disabled = false;
    };
    row.ondblclick = () => play(t.id);
    row.oncontextmenu = (e) => {
      e.preventDefault();
      showTrackMenu(t, e.clientX, e.clientY);
    };
    row.onkeydown = (e) => {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        const r = row.getBoundingClientRect();
        showTrackMenu(t, r.left + 50, r.top + 10);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        play(t.id);
      }
    };
    row.append(
      node(
        'td',
        currentId === t.id && !audio.paused
          ? '▶'
          : String(t.number || trackPage * pageSize + i + 1),
        'number',
      ),
    );
    const title = node('td', undefined, 'track-title-cell'),
      content = node('div', undefined, 'track-title-content'),
      thumbnail = node('span', undefined, 'track-thumbnail');
    thumbnail.setAttribute('aria-hidden', 'true');
    if (t.cover) {
      const image = node('img');
      image.src = t.cover;
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.onerror = () => thumbnail.replaceChildren(node('span', '♪'));
      thumbnail.append(image);
    } else thumbnail.append(node('span', '♪'));
    content.append(thumbnail, node('span', t.title, 'track-title-text'));
    title.append(content);
    if (t.missing) title.title = 'Archivo no encontrado';
    row.append(
      title,
      artistCell(t),
      albumCell(t),
      node('td', String(t.year || '—'), 'year'),
      node('td', time(t.duration), 'track-duration'),
    );
    const cell = node('td'),
      b = node('button', t.favorite ? '♥' : '♡', 'track-favorite' + (t.favorite ? ' on' : ''));
    b.setAttribute('aria-label', 'Favorito: ' + t.title);
    b.onclick = (e) => {
      e.stopPropagation();
      favorite(t.id);
    };
    cell.append(b);
    row.append(cell);
    $('#trackRows').append(row);
  });
  sides();
  player();
  $('#refreshInfo').disabled = !selected();
  renderCollections();
}
function sourceLink(parent, label, url) {
  if (!url) return;
  const b = node('button', label, 'source-link');
  b.onclick = () =>
    api
      ? api.openSource(url).catch((e) => status(e.message))
      : window.open(url, '_blank', 'noopener');
  parent.append(b);
}
function sides() {
  const t = selected();
  cover(
    '#artistCover',
    t ? { ...t, cover: artistProfiles[t.albumArtist || t.artist]?.image || null } : null,
  );
  renderPlaybackHeader();
  $('#artistName').textContent = t?.artist || 'Sin selección';
  $('#artistMeta').textContent = t
    ? tracks.filter((x) => x.artist === t.artist).length + ' canciones en la biblioteca'
    : 'Selecciona una canción';
  $('#artistView').hidden = folderMode;
  $('#artistText').replaceChildren();
  if (t && leftTab === 'file') {
    $('#artistText').append(
      node(
        'div',
        [
          t.fileName,
          t.relative,
          '',
          t.format + ' · ' + (t.bitrate ? t.bitrate + ' kbps' : 'Bitrate variable'),
          (t.sampleRate ? t.sampleRate / 1000 + ' kHz' : '') +
            ' · ' +
            (t.channels ? t.channels + ' canales' : ''),
          'Duración: ' + time(t.duration),
          'Tamaño: ' + (t.size / 1048576).toFixed(1) + ' MB',
          '',
          'Metadatos del archivo',
        ].join('\n'),
      ),
    );
    const b = node('button', 'Mostrar archivo ↗', 'source-link');
    b.onclick = () => api?.showFolder(t.id);
    $('#artistText').append(b);
  } else if (t?.online?.biography) {
    $('#artistText').append(
      node('div', t.online.biography),
      node('p', 'Artículo por nombre · verifica que corresponda a este artista.', 'muted'),
    );
    sourceLink($('#artistText'), 'Wikipedia ↗', t.online.biographyUrl);
  } else
    $('#artistText').textContent = t
      ? loadingIds.has(t.id)
        ? 'Buscando información…'
        : 'Biografía no disponible. Usa «Información» para buscar o actualizar.'
      : 'La información del artista aparecerá aquí.';
  renderRight();
}
function parseLrc(text) {
  return text
    .split(/\r?\n/)
    .flatMap((line) => {
      const matches = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)],
        body = line.replace(/\[[^\]]*\]/g, '').trim();
      return matches.map((m) => ({ time: Number(m[1]) * 60 + Number(m[2]), text: body }));
    })
    .sort((a, b) => a.time - b.time);
}
function renderPlaybackHeader() {
  const t = current() || selected();
  if ($('#screenCover')) {
    cover('#screenCover', t);
    $('#screenTitle').textContent = t?.title || 'Amadeus';
    $('#screenArtist').textContent = t?.artist || 'Selecciona una canción';
    $('#screenAlbum').textContent = t?.album || '';
  }
  cover('#albumCover', t);
  $('#playbackTitle').textContent = t?.title || 'Nada en reproducción';
  $('#playbackArtist').textContent = t?.artist || 'Selecciona una canción';
  $('#albumTitle').textContent = t?.album || 'Sin álbum';
  $('#albumSubtitle').textContent = t?.year ? '· ' + t.year : '';
}
function renderRight() {
  const t = current() || selected(),
    e = $('#rightContent');
  lyricRows = [];
  activeLyric = -1;
  lyricOwner = t?.id;
  $('#rightTrackCount').textContent = currentId ? '●' : '—';
  e.replaceChildren();
  if (rightTab === 'queue') {
    const list = filtered();
    if (!list.length) e.textContent = 'La cola está vacía.';
    list.slice(0, queueLimit).forEach((t, i) => {
      const b = node('button', undefined, 'queue-item' + (currentId === t.id ? ' active' : '')),
        d = node('div');
      d.append(node('strong', t.title), node('small', t.artist));
      b.append(node('span', String(i + 1).padStart(2, '0')), d);
      b.onclick = () => play(t.id);
      e.append(b);
    });
    if (list.length > queueLimit) {
      const more = node('button', 'Mostrar más canciones', 'outlined queue-more');
      more.onclick = () => {
        queueLimit += 100;
        renderRight();
      };
      e.append(more);
    }
    return;
  }
  if (!t) {
    e.textContent =
      'Selecciona una canción para ver ' + (rightTab === 'lyrics' ? 'su letra.' : 'sus detalles.');
    return;
  }
  if (rightTab === 'info') {
    e.append(
      node('h3', t.title),
      node(
        'p',
        [
          t.artist,
          t.album,
          t.year || 'Año sin identificar',
          t.genre || 'Género sin identificar',
          t.format + ' · ' + time(t.duration),
          t.audioIdentified ? 'Identificado por AcoustID' : 'Etiquetas locales',
        ].join('\n'),
      ),
    );
    if (t.online?.suggestedAlbum) e.append(node('p', 'Álbum sugerido: ' + t.online.suggestedAlbum));
    sourceLink(e, 'MusicBrainz ↗', t.online?.recordingUrl);
    return;
  }
  if (t.online?.instrumental) {
    e.textContent = 'Pista instrumental.';
    return;
  }
  if (t.online?.syncedLyrics) {
    parseLrc(t.online.syncedLyrics).forEach((l) => {
      const p = node('div', l.text || '♪', 'lyrics-line');
      p.dataset.time = l.time;
      lyricRows.push(p);
      e.append(p);
    });
    highlightLyrics();
  } else if (t.online?.lyrics) e.append(node('div', t.online.lyrics));
  else
    e.append(
      node(
        'div',
        loadingIds.has(t.id)
          ? 'Buscando letra…'
          : t.online?.errors?.join('\n') ||
              'Letra no disponible. Usa «Información» para consultar los proveedores.',
      ),
    );
  if (t.online?.lyrics || t.online?.syncedLyrics)
    sourceLink(e, 'Letra · LRCLIB ↗', t.online.lyricsUrl);
}
function highlightLyrics() {
  if (lyricOwner !== currentId || !lyricRows.length) return;
  let low = 0,
    high = lyricRows.length - 1,
    active = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (Number(lyricRows[mid].dataset.time) <= audio.currentTime) {
      active = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  if (active === activeLyric) return;
  if (activeLyric >= 0) lyricRows[activeLyric].classList.remove('active');
  activeLyric = active;
  if (active >= 0) {
    lyricRows[active].classList.add('active');
    lyricRows[active].scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }
}
function player() {
  const t = current();
  $('#nowTitle').textContent = t?.title || 'Nada en reproducción';
  $('#nowArtist').textContent = t?.artist || 'Amadeus';
  $('#nowFavorite').textContent = t?.favorite ? '♥' : '♡';
  cover('#miniCover', t);
  $('#totalTime').textContent = time(audio.duration || t?.duration || 0);
  $('#playPause').textContent = audio.paused ? '▶' : 'Ⅱ';
  $('#audioFormat').textContent = t
    ? [
        t.format,
        t.bitrate ? t.bitrate + ' KBPS' : '',
        t.sampleRate ? t.sampleRate / 1000 + ' KHZ' : '',
      ]
        .filter(Boolean)
        .join(' / ')
    : 'ESPECTRO DE AUDIO';
}
async function reload() {
  if (!api) return;
  const s = await api.snapshot();
  tracks = s.tracks;
  playlists = s.playlists || [];
  settings = s.settings;
  if (initialCollection) {
    settings.libraryVisible = true;
    initialCollection = false;
  }
  appearance();
  render();
}
async function favorite(id) {
  if (!id) return;
  if (api) {
    const s = await api.favorite(id);
    tracks = s.tracks;
    playlists = s.playlists || [];
  } else {
    const t = tracks.find((t) => t.id === id);
    t.favorite = !t.favorite;
    filterCache = null;
  }
  render();
}
async function fetchInfo(id, refresh = false) {
  if (!api || !settings.online) return;
  if (loadingIds.has(id)) return;
  loadingIds.add(id);
  sides();
  try {
    const t = await api.enrich(id, refresh);
    tracks = tracks.map((x) => (x.id === id ? t : x));
  } catch (e) {
    status(e.message);
  } finally {
    loadingIds.delete(id);
    sides();
  }
}
async function play(id) {
  const t = tracks.find((t) => t.id === id);
  if (!t) return;
  if (t.missing) {
    status('Archivo no encontrado. Actualiza la carpeta.');
    return;
  }
  cancelFade();
  currentId = id;
  selectedId = id;
  peaks = [];
  waveformToken++;
  waveAbort?.abort();
  if (preview) {
    render();
    status('Vista de diseño · reproducción disponible en escritorio');
    return;
  }
  audio.crossOrigin = 'anonymous';
  audio.src = t.url;
  setupAudio();
  render();
  try {
    await context.resume();
    await audio.play();
    status(t.title);
    waveform(t, waveformToken);
  } catch {
    status('No se pudo reproducir el archivo o su formato.');
  }
  fetchInfo(id);
}
function move(direction) {
  const list = filtered().filter((t) => !t.missing);
  if (!list.length) return;
  const i = list.findIndex((t) => t.id === currentId);
  play(
    list[
      shuffle
        ? Math.floor(Math.random() * list.length)
        : (i + direction + list.length) % list.length
    ].id,
  );
}
function setupAudio() {
  if (!context) {
    context = new AudioContext();
    analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.78;
    analyser.connect(context.destination);
    frequencyData = new Uint8Array(analyser.frequencyBinCount);
  }
  connectAudio(audio);
}
function connectAudio(element) {
  if (!audioNodes.has(element)) {
    const source = context.createMediaElementSource(element),
      gain = context.createGain();
    source.connect(gain);
    gain.connect(analyser);
    audioNodes.set(element, { source, gain });
  }
  return audioNodes.get(element).gain;
}
function resizeCanvas(c) {
  const d = devicePixelRatio || 1,
    w = c.clientWidth,
    h = c.clientHeight;
  if (!w || !h) return;
  const nw = Math.round(w * d),
    nh = Math.round(h * d);
  if (c.width !== nw || c.height !== nh) {
    c.width = nw;
    c.height = nh;
  }
}
function resizeCanvases() {
  resizeCanvas($('#spectrum'));
  resizeCanvas($('#waveform'));
  drawWave();
}
function updateSpectrum() {
  if (spectrumFrame) cancelAnimationFrame(spectrumFrame);
  spectrumFrame = 0;
  lastSpectrumTime = 0;
  if (!document.hidden && settings.spectrum) drawSpectrum(performance.now());
}
function drawSpectrum(timestamp = 0) {
  spectrumFrame = 0;
  if (document.hidden || !settings.spectrum) return;
  if (timestamp - lastSpectrumTime >= 32 || lastSpectrumTime === 0) {
    lastSpectrumTime = timestamp;
    const c = $('#spectrum'),
      g = c.getContext('2d'),
      w = c.width,
      h = c.height;
    g.clearRect(0, 0, w, h);
    if (analyser) analyser.getByteFrequencyData(frequencyData);
    const bars = Math.min(420, Math.max(60, Math.floor(w / 5))),
      bw = w / bars;
    g.fillStyle = themePalette?.spectrumDim || '#405e6d';
    for (let i = 0; i < bars; i++) {
      const index = Math.floor(Math.pow(i / bars, 2) * (frequencyData?.length || 1)),
        v = frequencyData?.[index] || 0,
        height = (v / 255) * h * 0.8;
      g.globalAlpha = 0.35 + v / 400;
      g.fillRect(i * bw, h - height, Math.max(1, bw - 2), height);
    }
    g.globalAlpha = 1;
    g.fillStyle = themePalette?.spectrumBright || '#9cb7c5';
    for (let i = 0; i < bars; i++) {
      const index = Math.floor(Math.pow(i / bars, 2) * (frequencyData?.length || 1)),
        height = ((frequencyData?.[index] || 0) / 255) * h * 0.8;
      if (height > 2) g.fillRect(i * bw, h - height - 3, Math.max(1, bw - 2), 1);
    }
    g.fillStyle = themePalette?.line || '#25343c';
    g.fillRect(0, h - 1, w, 1);
  }
  if (!audio.paused) spectrumFrame = requestAnimationFrame(drawSpectrum);
}
async function waveform(t, token) {
  while (waveBusy) {
    await new Promise((r) => setTimeout(r, 40));
    if (token !== waveformToken) return;
  }
  if (token !== waveformToken) return;
  const cacheKey = t.id + ':' + t.mtime;
  if (waveformCache.has(cacheKey)) {
    peaks = waveformCache.get(cacheKey);
    waveformCache.delete(cacheKey);
    waveformCache.set(cacheKey, peaks);
    drawWave();
    return;
  }
  if (
    t.size > 100 * 1048576 ||
    t.duration * (t.sampleRate || 44100) * (t.channels || 2) * 4 > 256 * 1048576
  ) {
    status('Reproduciendo · archivo demasiado grande para analizar la onda completa');
    return;
  }
  waveBusy = true;
  waveAbort = new AbortController();
  try {
    const response = await fetch(t.url, { signal: waveAbort.signal });
    if (!response.ok) throw Error();
    const buffer = await response.arrayBuffer();
    if (token !== waveformToken) return;
    const decoded = await context.decodeAudioData(buffer);
    if (token !== waveformToken) return;
    const count = 1600,
      step = Math.max(1, Math.floor(decoded.length / count)),
      channels = Array.from({ length: decoded.numberOfChannels }, (_, i) =>
        decoded.getChannelData(i),
      ),
      result = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let peak = 0;
      for (
        let j = i * step;
        j < Math.min((i + 1) * step, decoded.length);
        j += Math.max(1, Math.floor(step / 100))
      )
        for (const ch of channels) peak = Math.max(peak, Math.abs(ch[j]));
      result[i] = peak;
    }
    peaks = result;
    waveformCache.set(cacheKey, peaks);
    while (waveformCache.size > 8) waveformCache.delete(waveformCache.keys().next().value);
    drawWave();
  } catch (e) {
    if (e.name !== 'AbortError' && token === waveformToken)
      status('Reproduciendo · forma de onda no disponible para este archivo');
  } finally {
    waveBusy = false;
  }
}
function drawWave() {
  const c = $('#waveform'),
    g = c.getContext('2d');
  resizeCanvas(c);
  const w = c.width,
    h = c.height;
  g.clearRect(0, 0, w, h);
  const pos = audio.duration ? audio.currentTime / audio.duration : 0;
  if (!peaks.length) {
    g.fillStyle = themePalette?.line || '#363c40';
    g.fillRect(0, h / 2, w, 1);
    g.fillStyle = themePalette?.accent || '#9eb2bd';
    g.fillRect(0, h / 2, w * pos, 1);
    return;
  }
  peaks.forEach((peak, i) => {
    const x = (i / peaks.length) * w,
      v = Math.max(1, peak * h * 0.45);
    g.fillStyle =
      i / peaks.length <= pos
        ? themePalette?.accent || '#b8c6cc'
        : themePalette?.faint || '#495257';
    g.fillRect(x, h / 2 - v, Math.max(1, w / peaks.length), v * 2);
  });
}
async function importAction(action) {
  if (!api) {
    status('Abre Amadeus con npm start para acceder a tus carpetas.');
    return;
  }
  status('Leyendo música…');
  $('#settingsStatus').textContent = 'Leyendo música…';
  try {
    const s = await action();
    tracks = s.tracks;
    settings = s.settings;
    appearance();
    render();
    const msg =
      s.added +
      ' canciones añadidas' +
      (s.errors?.length ? ' · ' + s.errors.length + ' archivos no se pudieron leer' : '');
    status(msg);
    $('#settingsStatus').textContent = msg;
    $('#settingsFolder').textContent = settings.folder || 'Sin carpeta';
  } catch (e) {
    status(e.message);
    $('#settingsStatus').textContent = e.message;
  }
}
function openSettings() {
  [
    ['minimizeOnCloseSetting', 'minimizeOnClose'],
    ['watchSetting', 'watch'],
    ['leftSetting', 'leftVisible'],
    ['rightSetting', 'rightVisible'],
    ['spectrumSetting', 'spectrum'],
    ['onlineSetting', 'online'],
  ].forEach(([id, key]) => ($('#' + id).checked = !!settings[key]));
  $('#crossfadeSetting').value = settings.crossfadeSeconds || 0;
  updateCrossfadeLabel();
  $('#leftWidth').value = settings.leftWidth;
  $('#rightWidth').value = settings.rightWidth;
  $('#settingsFolder').textContent = settings.folder || 'Sin carpeta';
  $('#settingsStatus').textContent = '';
  themeDraft = Theme.normalize(settings);
  syncThemeControls();
  $('#settingsDialog').showModal();
}
async function saveSettings() {
  const input = {
    ...themeDraft,
    minimizeOnClose: $('#minimizeOnCloseSetting').checked,
    crossfadeSeconds: Number($('#crossfadeSetting').value),
    watch: $('#watchSetting').checked,
    leftVisible: $('#leftSetting').checked,
    rightVisible: $('#rightSetting').checked,
    spectrum: $('#spectrumSetting').checked,
    online: $('#onlineSetting').checked,
    leftWidth: Number($('#leftWidth').value),
    rightWidth: Number($('#rightWidth').value),
  };
  try {
    settings = api ? await api.saveSettings(input) : { ...settings, ...input };
    if (!settings.crossfadeSeconds) cancelFade();
    appearance();
    $('#settingsDialog').close();
    status('Ajustes guardados');
    if (!api) saveAppearance();
  } catch (e) {
    $('#settingsStatus').textContent = e.message;
  }
}
async function organize() {
  if (!api) {
    $('#settingsStatus').textContent = 'Disponible en la aplicación de escritorio.';
    return;
  }
  try {
    organization = await api.planOrganization();
    if (!organization) return;
    $('#organizationSummary').textContent =
      organization.total + ' archivos se copiarán por artista y álbum.';
    $('#organizationRoot').textContent = organization.root;
    $('#organizationPreview').textContent =
      organization.items
        .slice(0, 100)
        .map((x) => x.relative)
        .join('\n') +
      (organization.total > 100 ? '\n… y ' + (organization.total - 100) + ' archivos más.' : '');
    $('#organizationStatus').textContent = '';
    $('#copyOrganization').disabled = false;
    $('#organizationDialog').showModal();
  } catch (e) {
    $('#settingsStatus').textContent = e.message;
  }
}
async function copy() {
  const b = $('#copyOrganization');
  b.disabled = true;
  $('#organizationStatus').textContent = 'Creando copias…';
  try {
    const r = await api.copyOrganization(organization.token);
    $('#organizationStatus').textContent =
      r.copied +
      ' copias creadas · ' +
      r.skipped +
      ' destinos existentes omitidos · ' +
      r.errors.length +
      ' errores';
    if (r.errors.length)
      $('#organizationPreview').textContent = r.errors
        .map((x) => x.file + ': ' + x.message)
        .join('\n');
    await reload();
  } catch (e) {
    $('#organizationStatus').textContent = e.message;
  }
}
function splitter(id, key, direction) {
  const e = $(id);
  let origin,
    start,
    dragging = false;
  e.onpointerdown = (event) => {
    if (event.button !== 0) return;
    dragging = true;
    origin = event.clientX;
    start = settings[key];
    e.classList.add('dragging');
    e.setPointerCapture(event.pointerId);
  };
  e.onpointermove = (event) => {
    if (!dragging) return;
    settings[key] = Math.max(170, Math.min(480, start + (event.clientX - origin) * direction));
    appearance();
  };
  e.onpointerup = () => {
    if (!dragging) return;
    dragging = false;
    e.classList.remove('dragging');
    saveAppearance();
  };
  e.onpointercancel = () => {
    dragging = false;
    e.classList.remove('dragging');
  };
  e.onkeydown = (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    settings[key] = Math.max(
      170,
      Math.min(480, settings[key] + (event.key === 'ArrowRight' ? 10 : -10) * direction),
    );
    appearance();
    saveAppearance();
  };
}
$('#settingsButton').onclick = openSettings;
$('#closeSettings').onclick = () => {
  applyTheme(settings);
  $('#settingsDialog').close();
};
$('#settingsDialog').addEventListener('cancel', () => applyTheme(settings));
$('#saveSettings').onclick = saveSettings;
['chooseFolder', 'emptyChooseFolder'].forEach(
  (id) => ($('#' + id).onclick = () => importAction(() => api.chooseFolder())),
);
$('#addFiles').onclick = () => importAction(() => api.importFiles());
$('#rescan').onclick = () => importAction(() => api.rescan());
$('#search').oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    trackPage = 0;
    render();
  }, 120);
};
document.querySelectorAll('[data-view]').forEach(
  (b) =>
    (b.onclick = () => {
      settings.libraryVisible = true;
      appearance();
      trackPage = 0;
      view = b.dataset.view;
      artistFilter = '';
      albumFilter = '';
      genreFilter = '';
      folderFilter = '';
      saveAppearance();
      document
        .querySelectorAll('[data-view]')
        .forEach((x) => x.classList.toggle('active', x === b));
      if (view === 'folders') folderMode = true;
      render();
    }),
);
document.querySelectorAll('[data-sort]').forEach(
  (b) =>
    (b.onclick = () => {
      if (sortKey === b.dataset.sort) sortDirection *= -1;
      else {
        sortKey = b.dataset.sort;
        sortDirection = 1;
      }
      render();
    }),
);
[
  ['lyricsTab', 'lyrics'],
  ['queueTab', 'queue'],
  ['infoTab', 'info'],
].forEach(
  ([id, tab]) =>
    ($('#' + id).onclick = () => {
      rightTab = tab;
      document
        .querySelectorAll('.right-tabs button')
        .forEach((x) => x.classList.toggle('active', x.id === id));
      renderRight();
    }),
);
$('#bioTab').onclick = () => {
  leftTab = 'bio';
  $('#bioTab').classList.add('active');
  $('#fileTab').classList.remove('active');
  sides();
};
$('#fileTab').onclick = () => {
  leftTab = 'file';
  $('#fileTab').classList.add('active');
  $('#bioTab').classList.remove('active');
  sides();
};
$('#toggleLeft').onclick = () => {
  settings.leftVisible = !settings.leftVisible;
  appearance();
  saveAppearance();
};
$('#toggleRight').onclick = () => {
  settings.rightVisible = !settings.rightVisible;
  drawerOpen = false;
  appearance();
  saveAppearance();
};
splitter('#leftSplitter', 'leftWidth', 1);
splitter('#rightSplitter', 'rightWidth', -1);
$('#playPause').onclick = async () => {
  if (!current()) {
    const first = filtered().find((t) => !t.missing);
    if (first) play(first.id);
    return;
  }
  if (preview) return;
  try {
    if (audio.paused) {
      setupAudio();
      await context.resume();
      await audio.play();
    } else audio.pause();
  } catch {
    status('No se pudo reproducir el audio.');
  }
};
$('#previous').onclick = () => (audio.currentTime > 3 ? (audio.currentTime = 0) : move(-1));
$('#next').onclick = () => move(1);
$('#shuffle').onclick = () => {
  shuffle = !shuffle;
  $('#shuffle').classList.toggle('active', shuffle);
  $('#shuffle').setAttribute('aria-pressed', shuffle);
};
$('#repeat').onclick = () => {
  repeat = !repeat;
  $('#repeat').classList.toggle('active', repeat);
  $('#repeat').setAttribute('aria-pressed', repeat);
};
$('#nowFavorite').onclick = () => favorite(currentId);
audio.volume = 0.7;
$('#volume').oninput = (e) => {
  audio.volume = spareAudio.volume = Number(e.target.value);
};
$('#seek').oninput = (e) => {
  cancelFade();
  if (Number.isFinite(audio.duration))
    audio.currentTime = (Number(e.target.value) / 1000) * audio.duration;
};
audio.ontimeupdate = () => {
  $('#currentTime').textContent = time(audio.currentTime);
  $('#seek').value = audio.duration ? (audio.currentTime / audio.duration) * 1000 : 0;
  drawWave();
  highlightLyrics();
  maybeCrossfade();
};
audio.onloadedmetadata = player;
audio.onplay = () => {
  $('#spectrumStatus').textContent = 'AUDIO EN VIVO';
  player();
  renderPlaybackHeader();
  updateSpectrum();
};
audio.onpause = () => {
  cancelFade();
  $('#spectrumStatus').textContent = 'EN PAUSA';
  player();
  updateSpectrum();
};
audio.onerror = () => status('Archivo no disponible o formato no compatible.');
audio.onended = () => (repeat ? play(currentId) : move(1));
$('#refreshInfo').onclick = () => {
  if (selected()) fetchInfo(selected().id, true);
};
$('#organizeButton').onclick = organize;
$('#closeOrganization').onclick = () => $('#organizationDialog').close();
$('#copyOrganization').onclick = copy;
$('#destinationExplorer').onclick = () => api?.showFolder('destination');
window.addEventListener('resize', appearance);
document.addEventListener('keydown', (e) => {
  if (
    e.code === 'Space' &&
    !['INPUT', 'TEXTAREA', 'BUTTON'].includes(e.target.tagName) &&
    !document.querySelector('dialog[open]')
  ) {
    e.preventDefault();
    $('#playPause').click();
  }
});
if (api) {
  reload().catch((e) => status(e.message));
  let changeTimer;
  api.onChange(() => {
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => reload().catch((e) => status(e.message)), 120);
  });
} else {
  try {
    const saved = JSON.parse(localStorage.getItem('amadeus-layout'));
    if (saved) settings = { ...settings, ...saved };
  } catch {}
  if (demo) {
    const songs = [
      ['Nocturne No. 2', 'Frédéric Chopin', 'Nocturnes', 1832, 272, 'Piano'],
      ['Clair de lune', 'Claude Debussy', 'Suite bergamasque', 1905, 301, 'Impresionismo'],
      ['Gymnopédie No. 1', 'Erik Satie', 'Trois Gymnopédies', 1888, 197, 'Piano'],
      ['Lacrimosa', 'Wolfgang Amadeus Mozart', 'Requiem', 1791, 206, 'Clásica'],
      ['Piano Concerto No. 21', 'Wolfgang Amadeus Mozart', 'Piano Concertos', 1785, 448, 'Clásica'],
      ['The Four Seasons — Spring', 'Antonio Vivaldi', 'The Four Seasons', 1725, 218, 'Barroco'],
      [
        'Goldberg Variations — Aria',
        'Johann Sebastian Bach',
        'Goldberg Variations',
        1741,
        259,
        'Barroco',
      ],
      ['Moonlight Sonata', 'Ludwig van Beethoven', 'Piano Sonatas', 1801, 367, 'Piano'],
      ['Arabesque No. 1', 'Claude Debussy', 'Deux Arabesques', 1891, 241, 'Impresionismo'],
      ['Nocturne in C-sharp minor', 'Frédéric Chopin', 'Nocturnes', 1830, 255, 'Piano'],
      ['Gnossienne No. 1', 'Erik Satie', 'Gnossiennes', 1890, 211, 'Piano'],
      ['Eine kleine Nachtmusik', 'Wolfgang Amadeus Mozart', 'Serenades', 1787, 349, 'Clásica'],
      [
        'Cello Suite No. 1 — Prelude',
        'Johann Sebastian Bach',
        'Cello Suites',
        1720,
        164,
        'Barroco',
      ],
      ['The Four Seasons — Winter', 'Antonio Vivaldi', 'The Four Seasons', 1725, 224, 'Barroco'],
    ];
    tracks = songs.map((n, i) => ({
      id: 'demo-' + i,
      title: n[0],
      artist: n[1],
      album: n[2],
      year: n[3],
      duration: n[4],
      genre: n[5],
      number: i + 1,
      disc: 1,
      format: 'FLAC',
      bitrate: 941,
      sampleRate: 44100,
      channels: 2,
      size: 30000000,
      favorite: [0, 3, 8].includes(i),
      fileName: n[0] + '.flac',
      relative: n[1] + '/' + n[2] + '/' + n[0] + '.flac',
    }));
    selectedId = 'demo-3';
    currentId = 'demo-3';
    tracks[3].online = {
      biography:
        'Vista de diseño con datos de muestra.\n\nWolfgang Amadeus Mozart (1756–1791) fue un compositor y pianista del periodo clásico.\n\nEste panel mostrará la biografía consultada en Wikipedia y su fuente.',
      instrumental: true,
    };
    rightTab = 'queue';
    $('#lyricsTab').classList.remove('active');
    $('#queueTab').classList.add('active');
    status('Vista de diseño · datos de muestra');
  } else status('Vista previa · abre la app de escritorio para importar música');
  appearance();
  render();
}
updateSpectrum();

function syncThemeControls() {
  document
    .querySelectorAll('[data-theme]')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset.theme === themeDraft.theme));
  $('#customThemeFields').hidden = themeDraft.theme !== 'custom';
  for (const [id, key] of [
    ['customBackground', 'background'],
    ['customPanel', 'panel'],
    ['customText', 'text'],
    ['customAccent', 'accent'],
  ])
    $('#' + id).value = themeDraft.customTheme[key];
}
document.querySelectorAll('[data-theme]').forEach(
  (b) =>
    (b.onclick = () => {
      themeDraft.theme = b.dataset.theme;
      syncThemeControls();
      applyTheme(themeDraft);
    }),
);
for (const [id, key] of [
  ['customBackground', 'background'],
  ['customPanel', 'panel'],
  ['customText', 'text'],
  ['customAccent', 'accent'],
])
  $('#' + id).oninput = (e) => {
    themeDraft.customTheme[key] = e.target.value;
    applyTheme(themeDraft);
  };

$('#previousPage').onclick = () => {
  trackPage = Math.max(0, trackPage - 1);
  render();
  $('.table-scroll').scrollTop = 0;
};
$('#nextPage').onclick = () => {
  trackPage++;
  render();
  $('.table-scroll').scrollTop = 0;
};
document.addEventListener('visibilitychange', updateSpectrum);
function renderCollections() {
  const grid = $('#collectionGrid'),
    isArtists = view === 'artists' && !artistFilter,
    isAlbums = view === 'albums' && !albumGroup,
    isPlaylists = view === 'playlists' && !playlistId;
  grid.hidden = !(isAlbums || isPlaylists || isArtists);
  $('.table-scroll').hidden = isAlbums || isPlaylists || isArtists;
  $('#playlistActions').hidden = view !== 'playlists';
  for (const id of ['playlistBack', 'renamePlaylist', 'deletePlaylist', 'removePlaylistTrack'])
    $('#' + id).hidden = !playlistId;
  $('#albumBack').hidden = !albumGroup && !artistFilter;
  $('#albumBack').textContent = artistFilter ? 'Todos los artistas' : 'Todos los álbumes';
  grid.replaceChildren();
  if (isAlbums) {
    const groups = new Map();
    for (const t of filtered()) {
      const key = albumKey(t);
      if (!groups.has(key))
        groups.set(key, {
          key,
          title: t.album,
          artist: t.collectionArtist || t.albumArtist || t.artist,
          track: t,
          count: 0,
        });
      const g = groups.get(key);
      g.count++;
      if (!g.track.cover && t.cover) g.track = t;
    }
    for (const g of groups.values()) {
      const b = node('button', undefined, 'collection-card'),
        art = node('div', undefined, 'cover');
      if (g.track.cover) {
        const img = node('img');
        img.src = g.track.cover;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = g.title;
        art.append(img);
      } else art.textContent = '♪';
      b.append(
        art,
        node('strong', g.title),
        node('small', g.artist),
        node('small', g.count + ' pistas'),
      );
      b.onclick = () => {
        albumGroup = g.key;
        filterCache = null;
        trackPage = 0;
        render();
      };
      grid.append(b);
    }
  }
  if (isPlaylists) {
    const q = $('#search').value.toLocaleLowerCase();
    for (const p of playlists.filter((p) => p.name.toLocaleLowerCase().includes(q))) {
      const b = node('button', undefined, 'collection-card');
      const t = tracks.find((t) => p.trackIds.includes(t.id) && t.cover),
        art = node('div', undefined, 'cover');
      if (t) {
        const img = node('img');
        img.src = t.cover;
        img.loading = 'lazy';
        art.append(img);
      } else art.textContent = '≡';
      b.append(art, node('strong', p.name), node('small', p.trackIds.length + ' pistas'));
      b.onclick = () => {
        playlistId = p.id;
        filterCache = null;
        trackPage = 0;
        render();
      };
      grid.append(b);
    }
    if (!playlists.length) grid.append(node('p', 'Crea tu primera playlist con «Nueva playlist».'));
  }
  if (view === 'playlists' && playlistId)
    $('#selectionSummary').textContent =
      playlists.find((p) => p.id === playlistId)?.name || 'Playlist';
  renderArtists(grid);
}
async function changePlaylist(action, input) {
  try {
    const s = await api.playlist(action, input);
    tracks = s.tracks;
    playlists = s.playlists;
    filterCache = null;
    render();
    return true;
  } catch (e) {
    status(e.message);
    return false;
  }
}
function playlistDialog(action) {
  if (!api) return;
  playlistAction = action;
  $('#playlistDialogTitle').textContent =
    action === 'add'
      ? 'Añadir pista a playlist'
      : action === 'rename'
        ? 'Renombrar playlist'
        : 'Nueva playlist';
  $('#playlistName').hidden = action === 'add';
  $('#playlistName').required = action !== 'add';
  $('#playlistName').value =
    action === 'rename' ? playlists.find((p) => p.id === playlistId)?.name || '' : '';
  $('#playlistSelect').hidden = action !== 'add';
  $('#playlistSelect').replaceChildren();
  for (const p of playlists) {
    const o = node('option', p.name);
    o.value = p.id;
    $('#playlistSelect').append(o);
  }
  if (action === 'add' && !playlists.length) {
    playlistAction = 'create-add';
    $('#playlistName').hidden = false;
    $('#playlistName').required = true;
    $('#playlistSelect').hidden = true;
    $('#playlistDialogTitle').textContent = 'Crear playlist y añadir pista';
  }
  $('#playlistDialog').showModal();
}
$('#newPlaylist').onclick = () => playlistDialog('create');
$('#renamePlaylist').onclick = () => playlistDialog('rename');
$('#addPlaylistTrack').onclick = () => {
  if (selected()) playlistDialog('add');
  else status('Selecciona una pista primero');
};
$('#cancelPlaylist').onclick = () => $('#playlistDialog').close();
$('#playlistForm').onsubmit = async (e) => {
  e.preventDefault();
  let ok;
  if (playlistAction === 'add')
    ok = await changePlaylist('add', { id: $('#playlistSelect').value, trackIds: [selected().id] });
  else if (playlistAction === 'rename')
    ok = await changePlaylist('rename', { id: playlistId, name: $('#playlistName').value });
  else {
    ok = await changePlaylist('create', { name: $('#playlistName').value });
    if (ok && playlistAction === 'create-add')
      ok = await changePlaylist('add', { id: playlists.at(-1).id, trackIds: [selected().id] });
  }
  if (ok) $('#playlistDialog').close();
};
$('#playlistBack').onclick = () => {
  playlistId = null;
  filterCache = null;
  render();
};
$('#albumBack').onclick = () => {
  albumGroup = null;
  artistFilter = '';
  filterCache = null;
  render();
};
$('#deletePlaylist').onclick = async () => {
  const id = playlistId;
  playlistId = null;
  await changePlaylist('delete', { id });
};
$('#removePlaylistTrack').onclick = () => {
  if (selected()) changePlaylist('remove', { id: playlistId, trackId: selected().id });
};
document.querySelectorAll('[data-view]').forEach((b) =>
  b.addEventListener('click', () => {
    playlistId = null;
    albumGroup = null;
    filterCache = null;
    render();
  }),
);
document.querySelectorAll('[data-drawer]').forEach(
  (b) =>
    (b.onclick = () => {
      rightTab = b.dataset.drawer;
      drawerOpen = true;
      document
        .querySelectorAll('.right-tabs button')
        .forEach((x) =>
          x.classList.toggle(
            'active',
            x.id === { lyrics: 'lyricsTab', queue: 'queueTab', info: 'infoTab' }[rightTab],
          ),
        );
      appearance();
      renderRight();
    }),
);
$('#closeDrawer').onclick = () => {
  drawerOpen = false;
  appearance();
};
async function setScreen(enabled) {
  screenMode = enabled;
  document.body.classList.toggle('screen-mode', enabled);
  $('#screensaver').hidden = !enabled;
  renderPlaybackHeader();
  try {
    await api?.fullscreen(enabled);
  } catch (e) {
    status(e.message);
  }
  requestAnimationFrame(() => {
    resizeCanvases();
    updateSpectrum();
  });
}
$('#screensaverButton').onclick = () => setScreen(!screenMode);
$('#exitScreensaver').onclick = () => setScreen(false);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (screenMode) setScreen(false);
    else if (drawerOpen) {
      drawerOpen = false;
      appearance();
    }
  }
});
for (const selector of ['#albumCover', '#screenCover']) {
  const element = $(selector);
  let frame = 0,
    x = 0,
    y = 0;
  element.addEventListener('pointermove', (e) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = element.getBoundingClientRect();
    x = (e.clientX - r.left) / r.width - 0.5;
    y = (e.clientY - r.top) / r.height - 0.5;
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        element.style.transform = `perspective(1000px) rotateY(${x * 10}deg) rotateX(${-y * 10}deg) scale(1.025)`;
      });
  });
  element.addEventListener('pointerleave', () => {
    cancelAnimationFrame(frame);
    frame = 0;
    element.style.transform = '';
  });
}
function renderArtists(grid) {
  if (view !== 'artists' || artistFilter) return;
  const groups = new Map();
  for (const t of filtered()) {
    const name = t.albumArtist || t.artist;
    groups.set(name, (groups.get(name) || 0) + 1);
  }
  for (const [name, count] of [...groups].sort(([a], [b]) => collator.compare(a, b))) {
    const card = node('div', undefined, 'artist-card'),
      button = node('button', undefined, 'collection-card'),
      art = node('div', undefined, 'cover');
    art.dataset.artist = name;
    paintArtist(art, name);
    button.append(art, node('strong', name), node('small', count + ' pistas'));
    button.onclick = () => {
      artistFilter = name;
      filterCache = null;
      trackPage = 0;
      render();
    };
    card.append(button);
    const profile = artistProfiles[name];
    if (profile?.source) sourceLink(card, 'Foto · Wikipedia ↗', profile.source);
    grid.append(card);
  }
  loadArtistProfiles([...groups.keys()]);
}
function paintArtist(element, name) {
  element.replaceChildren();
  const profile = artistProfiles[name];
  if (profile?.image) {
    const image = node('img');
    image.src = profile.image;
    image.alt = name;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.onerror = () => {
      element.replaceChildren(
        node(
          'span',
          name
            .split(/\s+/)
            .slice(0, 2)
            .map((s) => s[0])
            .join(''),
        ),
      );
    };
    element.append(image);
  } else
    element.append(
      node(
        'span',
        name === 'Artista desconocido'
          ? '♪'
          : name
              .split(/\s+/)
              .slice(0, 2)
              .map((s) => s[0])
              .join(''),
      ),
    );
}
async function loadArtistProfiles(names) {
  if (!api) return;
  const pending = names
    .filter((n) => !artistRequests.has(n) && n !== 'Artista desconocido')
    .slice(0, 50);
  if (!pending.length) return;
  pending.forEach((n) => artistRequests.add(n));
  try {
    Object.assign(artistProfiles, await api.artistProfiles(pending));
    if (view === 'artists' && !artistFilter) renderCollections();
    if (selected()) sides();
  } catch (e) {
    status('Fotos de artistas no disponibles por el momento');
  }
}
$('#homeCollection').onclick = () => {
  view = 'library';
  artistFilter = '';
  albumFilter = '';
  albumGroup = null;
  playlistId = null;
  genreFilter = '';
  folderFilter = '';
  trackPage = 0;
  filterCache = null;
  settings.libraryVisible = true;
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.remove('active'));
  appearance();
  render();
  saveAppearance();
};

function albumKey(t) {
  return t.collectionKey || t.album.normalize('NFKC').trim().toLocaleLowerCase();
}
function updateCrossfadeLabel() {
  const seconds = Number($('#crossfadeSetting').value);
  $('#crossfadeValue').textContent = seconds ? seconds + ' s' : 'Desactivado';
}
$('#crossfadeSetting').oninput = updateCrossfadeLabel;
function cancelFade() {
  clearTimeout(fadeTimer);
  fadeTimer = 0;
  if (!fade) return;
  const job = fade;
  fade = null;
  if (job.swapped) {
    job.outgoing.pause();
    job.outgoing.removeAttribute('src');
    job.outgoing.load();
  } else {
    job.incoming.pause();
    job.incoming.removeAttribute('src');
    job.incoming.load();
  }
  for (const element of [audio, spareAudio]) {
    const gain = audioNodes.get(element)?.gain;
    if (gain) {
      gain.gain.cancelScheduledValues(context.currentTime);
      gain.gain.setValueAtTime(element === audio ? 1 : 0, context.currentTime);
    }
  }
}
async function maybeCrossfade() {
  const seconds = settings.crossfadeSeconds || 0;
  if (
    !seconds ||
    fade ||
    repeat ||
    audio.paused ||
    !Number.isFinite(audio.duration) ||
    audio.duration - audio.currentTime > seconds ||
    audio.duration - audio.currentTime < 0.15
  )
    return;
  const list = filtered().filter((t) => !t.missing),
    index = list.findIndex((t) => t.id === currentId);
  if (list.length < 2 || index < 0 || (!shuffle && index === list.length - 1)) return;
  let next = shuffle
    ? list.filter((t) => t.id !== currentId)[Math.floor(Math.random() * (list.length - 1))]
    : list[index + 1];
  const outgoing = audio,
    incoming = spareAudio,
    job = { outgoing, incoming, swapped: false, id: currentId };
  fade = job;
  incoming.crossOrigin = 'anonymous';
  incoming.volume = outgoing.volume;
  incoming.src = next.url;
  const inGain = connectAudio(incoming),
    outGain = connectAudio(outgoing);
  inGain.gain.cancelScheduledValues(context.currentTime);
  inGain.gain.setValueAtTime(0, context.currentTime);
  try {
    await incoming.play();
    if (fade !== job || audio !== outgoing || currentId !== job.id) {
      return;
    }
    const duration = Math.max(
        0.1,
        Math.min(
          seconds,
          outgoing.duration - outgoing.currentTime,
          (incoming.duration || seconds) / 2,
        ),
      ),
      now = context.currentTime;
    for (const name of [
      'ontimeupdate',
      'onloadedmetadata',
      'onplay',
      'onpause',
      'onerror',
      'onended',
    ]) {
      incoming[name] = outgoing[name];
      outgoing[name] = null;
    }
    audio = incoming;
    spareAudio = outgoing;
    job.swapped = true;
    currentId = selectedId = next.id;
    waveAbort?.abort();
    waveformToken++;
    peaks = [];
    outGain.gain.cancelScheduledValues(now);
    outGain.gain.setValueAtTime(1, now);
    outGain.gain.linearRampToValueAtTime(0, now + duration);
    inGain.gain.setValueAtTime(0, now);
    inGain.gain.linearRampToValueAtTime(1, now + duration);
    render();
    updateSpectrum();
    status('Crossfade · ' + next.title);
    fetchInfo(next.id);
    waveform(next, waveformToken);
    fadeTimer = setTimeout(
      () => {
        if (fade === job) cancelFade();
      },
      duration * 1000 + 60,
    );
  } catch {
    if (fade === job) cancelFade();
  }
}
function navigateTrack(t, target) {
  if (!t) return;
  view = target === 'artist' ? 'artists' : 'albums';
  artistFilter = target === 'artist' ? t.artist : '';
  albumGroup = target === 'album' ? albumKey(t) : null;
  albumFilter = '';
  genreFilter = '';
  folderFilter = '';
  playlistId = null;
  $('#search').value = '';
  trackPage = 0;
  filterCache = null;
  document
    .querySelectorAll('[data-view]')
    .forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  appearance();
  render();
  closeTrackMenu();
}
function albumCell(t) {
  const cell = node('td'),
    link = node('button', t.album, 'album-link');
  link.title = 'Ir a ' + t.album;
  link.onclick = (e) => {
    e.stopPropagation();
    navigateTrack(t, 'album');
  };
  cell.append(link);
  return cell;
}
let contextTrack = null;
function closeTrackMenu() {
  $('#trackContextMenu').hidden = true;
  contextTrack = null;
}
function showTrackMenu(t, x, y) {
  contextTrack = t;
  const menu = $('#trackContextMenu');
  menu.hidden = false;
  menu.style.left = Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8)) + 'px';
  $('#contextArtist').focus();
}
$('#contextArtist').onclick = () => navigateTrack(contextTrack, 'artist');
$('#contextAlbum').onclick = () => navigateTrack(contextTrack, 'album');
$('#albumTitle').onclick = () => navigateTrack(current() || selected(), 'album');
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#trackContextMenu')) closeTrackMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeTrackMenu();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!$('#trackContextMenu').hidden) {
      e.preventDefault();
      const buttons = [...$('#trackContextMenu').querySelectorAll('button')],
        i = buttons.indexOf(document.activeElement);
      buttons[(i + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length].focus();
    }
  }
});
$('.table-scroll').addEventListener('scroll', closeTrackMenu);
window.addEventListener('resize', closeTrackMenu);

function artistCell(t) {
  const cell = node('td'),
    link = node('button', t.artist, 'artist-link');
  link.title = 'Ir a ' + t.artist;
  link.onclick = (e) => {
    e.stopPropagation();
    navigateTrack(t, 'artist');
  };
  cell.append(link);
  return cell;
}
$('#playbackArtist').onclick = () => navigateTrack(current() || selected(), 'artist');
$('#nowArtist').onclick = () => navigateTrack(current(), 'artist');
