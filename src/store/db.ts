// Thin IndexedDB wrapper: key-value stores, nothing leaves the device.
import { dbName } from './profile';

const STORES = ['keys', 'mappings', 'rosters', 'meetings', 'bonuses', 'analyses', 'plans', 'files', 'opened'] as const;
type Store = (typeof STORES)[number];

let db: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName(), 5);
    req.onupgradeneeded = () => {
      for (const name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
    };
    req.onblocked = () => reject(new Error("Close the app's other tabs and reload"));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return db;
}

async function run<T>(store: Store, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await open()).transaction(store, mode);
  const req = op(tx.objectStore(store));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const put = (store: Store, key: string, value: unknown) => run(store, 'readwrite', (s) => s.put(value, key));
export const get = <T>(store: Store, key: string) => run<T | undefined>(store, 'readonly', (s) => s.get(key));
export const del = (store: Store, key: string) => run(store, 'readwrite', (s) => s.delete(key));
export const getAll = <T>(store: Store) => run<T[]>(store, 'readonly', (s) => s.getAll());
export const getAllKeys = (store: Store) => run<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys());
