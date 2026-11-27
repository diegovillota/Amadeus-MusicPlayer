const { contextBridge, ipcRenderer } = require('electron');
const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld('amadeus', {
  artistProfiles: (names) => invoke('artist-profiles', names),
  playlist: (action, input) => invoke('playlist', action, input),
  fullscreen: (enabled) => invoke('fullscreen', enabled),
  snapshot: () => invoke('snapshot'),
  chooseFolder: () => invoke('choose-folder'),
  importFiles: () => invoke('import-files'),
  rescan: () => invoke('rescan'),
  favorite: (id) => invoke('favorite', id),
  enrich: (id, refresh = false) => invoke('enrich', id, refresh),
  saveSettings: (data) => invoke('settings', data),
  planOrganization: () => invoke('organization-plan'),
  copyOrganization: (token) => invoke('organization-copy', token),
  showFolder: (which) => invoke('show-folder', which),
  openSource: (url) => invoke('open-source', url),
  onChange: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('library-changed', listener);
    return () => ipcRenderer.removeListener('library-changed', listener);
  },
});
