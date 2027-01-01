const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('moDesktop', {
  onCommand: (handler) => {
    ipcRenderer.on('workbench:command', (_event, action) => handler(action));
  },
  save: (name, bytes) => ipcRenderer.invoke('workbench:save', name, bytes),
  projects: {
    open: (id) => ipcRenderer.invoke('project:open', id),
    save: (name, bytes, id, as) => ipcRenderer.invoke('project:save', name, bytes, id, as),
    list: () => ipcRenderer.invoke('project:list'),
    remember: (id) => ipcRenderer.invoke('project:remember', id),
    release: (id) => ipcRenderer.invoke('project:release', id),
  },
  items: {
    read: () => ipcRenderer.invoke('items:read'),
    write: (text) => ipcRenderer.invoke('items:write', text),
  },
  readTerrain: () => ipcRenderer.invoke('terrain:read'),
});
