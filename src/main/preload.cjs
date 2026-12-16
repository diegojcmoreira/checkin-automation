const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("checkinAPI", {
  getInitialState: () => ipcRenderer.invoke("app:get-initial-state"),
  updateConfig: (partial) => ipcRenderer.invoke("config:update", partial),
  simulateCheckin: (plataforma) => ipcRenderer.invoke("webhook:simulate", plataforma),
  revalidateRecord: (plataforma, checkinId) =>
    ipcRenderer.invoke("checkin:revalidate", { plataforma, checkinId }),
  testTelegram: (payload) => ipcRenderer.invoke("telegram:test", payload),
  openCsvFile: () => ipcRenderer.invoke("csv:open"),
  exportFilteredCsv: (records) => ipcRenderer.invoke("csv:export-filtered", records),
  onNewCheckin: (callback) => {
    const listener = (_event, record) => callback(record);
    ipcRenderer.on("checkin:new", listener);
    return () => ipcRenderer.removeListener("checkin:new", listener);
  },
});
