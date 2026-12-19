import { contextBridge, ipcRenderer } from "electron";

/** API exposée au renderer (voir src/persist.ts pour le typage côté jeu). */
contextBridge.exposeInMainWorld("stagevoice", {
  isDesktop: true,
  loadScores: () => ipcRenderer.invoke("scores:load"),
  saveScores: (data: unknown) => ipcRenderer.invoke("scores:save", data),
  loadLibrary: () => ipcRenderer.invoke("library:load"),
  saveLibrary: (data: unknown) => ipcRenderer.invoke("library:save", data),
  writeAudio: (name: string, bytes: Uint8Array) => ipcRenderer.invoke("audio:write", name, bytes),
  readAudio: (name: string) => ipcRenderer.invoke("audio:read", name),
  deleteAudio: (name: string) => ipcRenderer.invoke("audio:delete", name),
});
