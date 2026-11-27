const { app, BrowserWindow, ipcMain, dialog, protocol, shell, Tray, Menu } = require('electron');
const fs = require('node:fs/promises'),
  nativeFs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { organize: organizeCatalog } = require('./catalog.cjs');
const lib = require('./library.cjs'),
  providers = require('./providers.cjs'),
  { serveAudio } = require('./audio.cjs');
const ArtistProfiles = require('./artists.cjs');
let artistProfiles;
const Theme = require('../ui/theme.js');
const Storage = require('./storage.cjs');
const iconPath = path.join(
  app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked') : app.getAppPath(),
  'tools/amadeus-v6.ico',
);
let storage;
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'amadeus',
    privileges: {
      standard: true,
      secure: true,
      stream: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);
app.setName('Amadeus');
app.setAppUserModelId('local.amadeus.player');
if (!process.env.AMADEUS_TEST_INSTANCE) {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
  } else
    app.on('second-instance', () => {
      if (win) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    });
}
if (process.env.AMADEUS_DATA_DIR)
  app.setPath('userData', path.resolve(process.env.AMADEUS_DATA_DIR));
let tray,
  quitting = false;
let importQueue = Promise.resolve();
let win,
  db,
  watcher,
  watchTimer,
  scanTask,
  state = {
    tracks: [],
    settings: {
      folder: '',
      destination: '',
      online: true,
      crossfadeSeconds: 0,
      minimizeOnClose: false,
      watch: true,
      leftVisible: true,
      rightVisible: true,
      leftWidth: 235,
      rightWidth: 305,
      spectrum: true,
      libraryVisible: true,
      browserExpanded: true,
      theme: 'dark',
      customTheme: { ...Theme.defaults },
    },
  },
  writes = Promise.resolve(),
  copyPlan = null;
function publicTrack(t) {
  const { file, ...rest } = t;
  return {
    ...rest,
    fileName: path.basename(file),
    relative:
      state.settings.folder && lib.inside(state.settings.folder, file)
        ? path.relative(state.settings.folder, file)
        : path.basename(file),
    url: 'amadeus://audio/' + t.id,
  };
}
function settings() {
  return { ...state.settings };
}
function snapshot() {
  return {
    tracks: state.tracks.map(publicTrack),
    playlists: state.playlists || [],
    settings: settings(),
  };
}
function notify() {
  win?.webContents.send('library-changed');
}
function save() {
  return storage.saveLibrary(state);
}
function savePreferences() {
  return storage.saveSettings(state.settings);
}
function find(id) {
  const t = state.tracks.find((t) => t.id === id);
  if (!t) throw Error('Canción desconocida');
  return t;
}
function importPaths(paths) {
  const task = importQueue.catch(() => {}).then(() => importPathsInner(paths));
  importQueue = task;
  return task;
}
async function importPathsInner(paths) {
  const { parseFile } = await import('music-metadata');
  const errors = [];
  const positions = new Map(state.tracks.map((t, i) => [t.file, i]));
  let added = 0;
  for (const file of paths) {
    try {
      const stat = await fs.stat(file);
      const old = state.tracks[positions.get(file)];
      if (old?.metadataVersion === 3 && old.size === stat.size && old.mtime === stat.mtimeMs) {
        old.missing = false;
        continue;
      }
      const t = await storage.artwork(await lib.readTrack(file, parseFile, state.settings.folder));
      if (old) {
        t.favorite = old.favorite;
        if (t.title === old.title && t.artist === old.artist) t.online = old.online;
        state.tracks[positions.get(file)] = t;
      } else {
        positions.set(file, state.tracks.length);
        state.tracks.push(t);
        added++;
      }
    } catch (e) {
      errors.push({ file: path.basename(file), message: 'No se pudo leer el archivo' });
    }
  }
  organizeCatalog(state.tracks);
  state.tracks.sort(
    (a, b) =>
      a.artist.localeCompare(b.artist) ||
      a.album.localeCompare(b.album) ||
      a.disc - b.disc ||
      a.number - b.number ||
      a.title.localeCompare(b.title),
  );
  await save();
  notify();
  return { added, errors, ...snapshot() };
}
function rescan() {
  if (scanTask) return scanTask;
  scanTask = (async () => {
    if (!state.settings.folder) return { ...snapshot(), added: 0, errors: [] };
    const files = await lib.walk(
      state.settings.folder,
      state.settings.destination ? [state.settings.destination] : [],
    );
    const known = new Set(files);
    for (const t of state.tracks)
      if (lib.inside(state.settings.folder, t.file)) t.missing = !known.has(t.file);
    return importPaths(files);
  })().finally(() => (scanTask = null));
  return scanTask;
}
function startWatcher() {
  watcher?.close();
  watcher = null;
  clearTimeout(watchTimer);
  if (!state.settings.watch || !state.settings.folder) return;
  try {
    watcher = nativeFs.watch(state.settings.folder, { recursive: true }, () => {
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => rescan().catch(() => notify()), 1200);
    });
    watcher.on('error', () => {
      watcher?.close();
      watcher = null;
    });
  } catch {}
}
const active = new Map();
function single(key, fn) {
  if (!active.has(key))
    active.set(
      key,
      fn().finally(() => active.delete(key)),
    );
  return active.get(key);
}
app.whenReady().then(async () => {
  storage = new Storage(app.getPath('userData'));
  db = storage.db;
  state = await storage.load(state.settings);
  for (const key of ['encryptedKey', 'autoIdentify', 'fpcalc']) delete state.settings[key];
  state.settings.libraryVisible = true;
  organizeCatalog(state.tracks);
  artistProfiles = new ArtistProfiles(storage.root);
  await savePreferences();
  protocol.handle('amadeus', async (request) => {
    const u = new URL(request.url);
    if (u.host === 'cover') {
      const name = u.pathname.slice(1);
      if (!/^[a-f0-9]{64}\.(jpg|png|webp)$/.test(name)) return new Response('', { status: 404 });
      try {
        const data = await fs.readFile(path.join(storage.root, 'covers', name));
        return new Response(data, {
          headers: {
            'Content-Type': name.endsWith('.png')
              ? 'image/png'
              : name.endsWith('.webp')
                ? 'image/webp'
                : 'image/jpeg',
            'Cache-Control': 'public, max-age=31536000',
          },
        });
      } catch {
        return new Response('', { status: 404 });
      }
    }
    const t = state.tracks.find((t) => t.id === u.pathname.slice(1));
    if (u.host !== 'audio' || !t) return new Response('Not found', { status: 404 });
    return serveAudio(request, t.file);
  });
  ipcMain.handle('snapshot', () => snapshot());
  ipcMain.handle('artist-profiles', (_, names) => {
    if (!Array.isArray(names)) throw Error('Artistas inválidos');
    const known = new Set(state.tracks.map((t) => t.albumArtist || t.artist));
    return artistProfiles.get(
      names.filter((n) => known.has(n)),
      state.settings.online,
    );
  });
  ipcMain.handle('fullscreen', (_, enabled) => {
    win.setFullScreen(!!enabled);
    return win.isFullScreen();
  });
  ipcMain.handle('playlist', async (_, action, input = {}) => {
    state.playlists ??= [];
    if (action === 'create') {
      const name = String(input.name || '')
        .trim()
        .slice(0, 100);
      if (!name) throw Error('Escribe un nombre');
      state.playlists.push({ id: crypto.randomUUID(), name, trackIds: [] });
    } else {
      const list = state.playlists.find((p) => p.id === input.id);
      if (!list) throw Error('Playlist desconocida');
      if (action === 'delete') state.playlists = state.playlists.filter((p) => p !== list);
      else if (action === 'add') {
        const ids = new Set(state.tracks.map((t) => t.id));
        list.trackIds = [
          ...new Set([...list.trackIds, ...(input.trackIds || []).filter((id) => ids.has(id))]),
        ];
      } else if (action === 'remove')
        list.trackIds = list.trackIds.filter((id) => id !== input.trackId);
      else if (action === 'rename') {
        const name = String(input.name || '')
          .trim()
          .slice(0, 100);
        if (!name) throw Error('Escribe un nombre');
        list.name = name;
      } else throw Error('Acción inválida');
    }
    await save();
    notify();
    return snapshot();
  });
  ipcMain.handle('import-files', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Audio', extensions: [...lib.extensions].map((x) => x.slice(1)) }],
    });
    return r.canceled ? { ...snapshot(), added: 0, errors: [] } : importPaths(r.filePaths);
  });
  ipcMain.handle('choose-folder', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Elegir carpeta de música',
      properties: ['openDirectory'],
    });
    if (r.canceled) return { ...snapshot(), added: 0, errors: [] };
    if (scanTask) await scanTask;
    state.settings.folder = r.filePaths[0];
    await savePreferences();
    startWatcher();
    return rescan();
  });
  ipcMain.handle('rescan', () => rescan());
  ipcMain.handle('favorite', async (_, id) => {
    const t = find(id);
    t.favorite = !t.favorite;
    await save();
    notify();
    return snapshot();
  });
  ipcMain.handle('settings', async (_, input) => {
    if (!input || typeof input !== 'object') throw Error('Ajustes inválidos');
    if (Number.isFinite(input.crossfadeSeconds))
      state.settings.crossfadeSeconds = Math.max(
        0,
        Math.min(12, Math.round(input.crossfadeSeconds)),
      );
    const watchBefore = state.settings.watch;
    state.settings.libraryVisible = true;
    for (const k of [
      'online',
      'minimizeOnClose',
      'watch',
      'leftVisible',
      'rightVisible',
      'spectrum',
      'browserExpanded',
    ])
      if (typeof input[k] === 'boolean') state.settings[k] = input[k];
    for (const k of ['leftWidth', 'rightWidth'])
      if (Number.isFinite(input[k]))
        state.settings[k] = Math.max(170, Math.min(480, Math.round(input[k])));
    if ('theme' in input || 'customTheme' in input)
      Object.assign(state.settings, Theme.normalize({ ...state.settings, ...input }));
    await savePreferences();
    if (watchBefore !== state.settings.watch) startWatcher();
    return settings();
  });
  ipcMain.handle('enrich', (_, id, refresh) =>
    single('enrich:' + id, async () => {
      const t = find(id);
      if (!state.settings.online) return publicTrack(t);
      if (refresh || !t.online || Date.now() - Date.parse(t.online.checkedAt) > 7 * 86400000) {
        t.online = await providers.enrich(t);
        await save();
        notify();
      }
      return publicTrack(t);
    }),
  );
  ipcMain.handle('organization-plan', async () => {
    if (!state.tracks.length) throw Error('Primero añade música');
    const r = await dialog.showOpenDialog(win, {
      title: 'Destino para la copia organizada',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled) return null;
    const root = r.filePaths[0];
    if (
      state.settings.folder &&
      (path.resolve(root) === path.resolve(state.settings.folder) ||
        lib.inside(root, state.settings.folder))
    )
      throw Error('Elige una carpeta distinta que no contenga la carpeta de origen');
    if (state.tracks.some((t) => lib.inside(root, t.file)))
      throw Error('La carpeta elegida ya contiene archivos de la biblioteca');
    copyPlan = {
      token: crypto.randomUUID(),
      root,
      items: lib.planOrganization(state.tracks, root),
    };
    return {
      token: copyPlan.token,
      root,
      items: copyPlan.items.map((x) => ({ relative: x.relative })),
      total: copyPlan.items.length,
    };
  });
  ipcMain.handle('organization-copy', async (_, token) => {
    if (!copyPlan || copyPlan.token !== token) throw Error('Vuelve a revisar el destino');
    const plan = copyPlan;
    copyPlan = null;
    state.settings.destination = plan.root;
    await savePreferences();
    const result = await lib.copyOrganized(plan.items, plan.root);
    return result;
  });
  ipcMain.handle('show-folder', async (_, which) => {
    if (which === 'destination' && state.settings.destination)
      return shell.openPath(state.settings.destination);
    if (which === 'source' && state.settings.folder) return shell.openPath(state.settings.folder);
    const t = state.tracks.find((t) => t.id === which);
    if (t) shell.showItemInFolder(t.file);
  });
  ipcMain.handle('open-source', async (_, value) => {
    const u = new URL(value);
    if (
      u.protocol !== 'https:' ||
      ![
        'musicbrainz.org',
        'lrclib.net',
        'es.wikipedia.org',
        'en.wikipedia.org',
        'github.com',
      ].includes(u.hostname)
    )
      throw Error('Enlace no permitido');
    return shell.openExternal(u.href);
  });
  function create() {
    win = new BrowserWindow({
      title: 'Amadeus',
      width: 1480,
      height: 900,
      minWidth: 920,
      minHeight: 600,
      backgroundColor: Theme.palette(state.settings).bg,
      icon: iconPath,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    win.webContents.on('render-process-gone', (_, details) => {
      fs.appendFile(
        path.join(storage.root, 'diagnostics.log'),
        new Date().toISOString() + ' ' + JSON.stringify(details) + '\n',
      ).catch(() => {});
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.on('close', (event) => {
      if (!quitting && state.settings.minimizeOnClose) {
        ensureTray();
        event.preventDefault();
        win.hide();
      }
    });
    win.on('closed', () => {
      win = null;
    });
    win.loadFile(path.join(__dirname, '../ui/index.html'));
  }
  if (!process.env.AMADEUS_TEST_INSTANCE && !app.hasSingleInstanceLock()) return;
  create();
  startWatcher();
  if (state.settings.folder) rescan().catch((e) => console.error(e.message));
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) create();
  });
});
app.on('before-quit', () => {
  quitting = true;
  tray?.destroy();
  watcher?.close();
  clearTimeout(watchTimer);
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

function ensureTray() {
  if (tray) return;
  tray = new Tray(iconPath);
  tray.setToolTip('Amadeus');
  const show = () => {
    if (win) {
      win.show();
      win.restore();
      win.focus();
    }
  };
  tray.on('double-click', show);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir Amadeus', click: show },
      { type: 'separator' },
      {
        label: 'Salir',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}
