import type { GuestReport } from "./report-export";

export interface SavedReport { task_id: string; report: GuestReport; server_pending: boolean }
const terminal = (report: GuestReport) => ["completed", "partially_completed", "failed"].includes(report.status);
let connection: Promise<IDBDatabase> | undefined;
function database() {
  if (!connection) connection = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("hr-guest-reports", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("reports", { keyPath: "task_id" });
    request.onerror = () => { connection = undefined; reject(request.error); };
    request.onblocked = () => { connection = undefined; reject(new Error("Закройте другие вкладки приложения и повторите попытку.")); };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
  });
  return connection;
}
async function transaction<T>(action: (store: IDBObjectStore, result: (value: T) => void) => void): Promise<T> {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction("reports", "readwrite", { durability: "strict" });
    let value: T;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(tx.error || new Error("Не удалось сохранить отчёт в браузере."));
    tx.onerror = () => { /* onabort supplies the transaction error */ };
    try { action(tx.objectStore("reports"), result => { value = result; }); }
    catch (error) { tx.abort(); reject(error); }
  });
}
export async function saveGuestReport(report: GuestReport): Promise<void> {
  if (!terminal(report) || !Number.isFinite(Date.parse(report.expires_at)) || Date.parse(report.expires_at) <= Date.now())
    throw new Error("Срок доступа к данным завершён.");
  await transaction<void>((store, result) => {
    const old = store.get(report.task_id);
    old.onsuccess = () => {
      const previous = old.result as SavedReport | undefined;
      // Re-reading a report never extends its original lifetime or revokes ACK.
      const expires_at = previous ? new Date(Math.min(Date.parse(previous.report.expires_at), Date.parse(report.expires_at))).toISOString() : report.expires_at;
      store.put({ task_id: report.task_id, report: { ...report, expires_at }, server_pending: previous?.server_pending ?? true } satisfies SavedReport);
      result(undefined);
    };
  });
}
export async function savedGuestReports(): Promise<SavedReport[]> {
  return transaction<SavedReport[]>((store, result) => {
    const request = store.getAll();
    request.onsuccess = () => {
      const reports: SavedReport[] = [];
      for (const entry of request.result as SavedReport[]) {
        if (!terminal(entry.report) || !Number.isFinite(Date.parse(entry.report.expires_at)) || Date.parse(entry.report.expires_at) <= Date.now()) store.delete(entry.task_id);
        else reports.push(entry);
      }
      result(reports.sort((a, b) => Date.parse(b.report.expires_at) - Date.parse(a.report.expires_at)));
    };
  });
}
export async function savedGuestReport(id: string) { return (await savedGuestReports()).find(entry => entry.task_id === id); }
export async function markGuestReportReceived(id: string): Promise<void> {
  await transaction<void>((store, result) => {
    const request = store.get(id);
    request.onsuccess = () => { if (request.result) store.put({ ...request.result, server_pending: false }); result(undefined); };
  });
}
export async function deleteGuestReport(id: string): Promise<void> {
  await transaction<void>((store, result) => { store.delete(id); result(undefined); });
}
