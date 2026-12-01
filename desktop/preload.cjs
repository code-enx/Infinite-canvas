/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Preload: exposes a minimal, typed bridge (see app/src/platform/index.ts `DesktopBridge`).
 * The renderer never gets Node or Electron APIs directly.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('icDesktop', {
  saveFile: (path, contents) => ipcRenderer.invoke('fs:saveFile', path, contents),
  saveFileAs: (contents, suggestedName) => ipcRenderer.invoke('fs:saveFileAs', contents, suggestedName),
  openFile: () => ipcRenderer.invoke('fs:openFile'),
  readFile: (path) => ipcRenderer.invoke('fs:readFile', path),
  writeAutosave: (contents) => ipcRenderer.invoke('autosave:write', contents),
  readAutosave: () => ipcRenderer.invoke('autosave:read'),
  clearAutosave: () => ipcRenderer.invoke('autosave:clear'),
  getPref: (key) => ipcRenderer.invoke('prefs:get', key),
  setPref: (key, value) => ipcRenderer.invoke('prefs:set', key, value),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  fetchImage: (url) => ipcRenderer.invoke('net:fetchImage', url),
  exportDataUrl: (dataUrl, suggestedName) => ipcRenderer.invoke('fs:exportDataUrl', dataUrl, suggestedName),
  listDirectory: (directory, relativeTo) => ipcRenderer.invoke('fs:listDirectory', directory, relativeTo),
  getSpecialFolders: () => ipcRenderer.invoke('fs:specialFolders'),
  createDirectory: (parentPath, name) => ipcRenderer.invoke('fs:createDirectory', parentPath, name),
  readImageFile: (filePath) => ipcRenderer.invoke('fs:readImageFile', filePath),
  writeDataUrl: (filePath, dataUrl) => ipcRenderer.invoke('fs:writeDataUrl', filePath, dataUrl),
  closeWindow: () => ipcRenderer.send('app:close-window'),
  setDirty: (dirty) => ipcRenderer.send('app:set-dirty', dirty),
  saveDone: (ok) => ipcRenderer.send('app:save-done', ok),
  closeDecision: (decision) => ipcRenderer.send('app:close-decision', decision),
});
// Main wants to close a window with unsaved changes → the renderer shows the Save/Don't save/Cancel prompt.
ipcRenderer.on('app:confirm-close', () => window.dispatchEvent(new Event('ic:confirm-close')));
ipcRenderer.on('menu:action', (_e, action) => window.dispatchEvent(new CustomEvent('ic:menu', { detail: action })));
// Main asks us to save before closing (user chose "Save" in the native dialog).
ipcRenderer.on('app:request-save', () => window.dispatchEvent(new Event('ic:request-save')));

// Let the renderer flush its autosave when the window is about to close.
ipcRenderer.on('app:before-close', () => window.dispatchEvent(new Event('pagehide')));
