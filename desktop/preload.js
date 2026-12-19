"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mysocialOverlay", {
  onResult(callback) {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("overlay:result", handler);
    return () => ipcRenderer.removeListener("overlay:result", handler);
  },
  copy(text) {
    return ipcRenderer.invoke("overlay:copy", text);
  },
  close() {
    return ipcRenderer.invoke("overlay:close");
  },
  openApp() {
    return ipcRenderer.invoke("overlay:open-app");
  }
});