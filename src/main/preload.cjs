const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("checkinAPI", {
  getInitialState: () => ipcRenderer.invoke("app:get-initial-state"),
  updateConfig: (partial) => ipcRenderer.invoke("config:update", partial),
  simulateCheckin: (plataforma) => ipcRenderer.invoke("checkin:simulate", plataforma),
  revalidateRecord: (plataforma, checkinId) =>
    ipcRenderer.invoke("checkin:revalidate", { plataforma, checkinId }),
  testTelegram: (payload) => ipcRenderer.invoke("telegram:test", payload),
  openCsvFile: () => ipcRenderer.invoke("csv:open"),
  exportFilteredCsv: (records) => ipcRenderer.invoke("csv:export-filtered", records),
  onWorkerStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("worker:status", listener);
    return () => ipcRenderer.removeListener("worker:status", listener);
  },
  onNewCheckin: (callback) => {
    const listener = (_event, record) => callback(record);
    ipcRenderer.on("checkin:new", listener);
    return () => ipcRenderer.removeListener("checkin:new", listener);
  },
});
