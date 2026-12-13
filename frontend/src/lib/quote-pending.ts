import type { QuoteFilePurpose } from "@/types/api";

/** A file that is still being sent. The phone keeps it, so closing the page loses nothing. */
export interface PendingFile {
  id: string;
  purpose: QuoteFilePurpose;
  file: Blob;
  deviceKey: string;
}

const STORE = "pending";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("homecare-quotes", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = work(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

// Private browsing may refuse storage. Sending still works, only without this safety net.
export const savePending = (item: PendingFile) =>
  withStore("readwrite", (store) => store.put(item)).catch(() => undefined);
export const dropPending = (id: string) =>
  withStore("readwrite", (store) => store.delete(id)).catch(() => undefined);
export const listPending = () =>
  withStore<PendingFile[]>("readonly", (store) => store.getAll()).catch((): PendingFile[] => []);
