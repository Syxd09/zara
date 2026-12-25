const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("pilot", {
  level: (fn) => ipcRenderer.on("jiwa:level", (_, level) => fn(level)),
  transcript: (fn) => ipcRenderer.on("jiwa:transcript", (_, text) => fn(text)),
  send: (op, data) => ipcRenderer.invoke("jiwa:action", op, data),
  watch: (fn) => ipcRenderer.on("jiwa:event", (_, data) => fn(data)),
});
