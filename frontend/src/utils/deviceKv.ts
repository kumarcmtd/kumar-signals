// A small key-value store on this device (IndexedDB), for AI-BEST data too big for localStorage. localStorage is
// shared by the whole app (about 5 MB per site) and the app's saved settings and trade history live there: filling
// it would make their saves fail. IndexedDB has its own, much larger allowance, and keeps values as exact copies
// (structured clone: no conversion to text). Every call fails soft: without IndexedDB (private mode, blocked or full
// storage, an old browser) reads give nothing and writes report false -- the caller then works from page memory as
// before. Nothing here is sent anywhere.

export interface DeviceKv {
  get<T>(key: string): Promise<T | undefined>;
  /** Entries with lo <= key <= hi, in key order. */
  range<T>(lo: string, hi: string): Promise<{ key: string; value: T }[]>;
  keys(lo: string, hi: string): Promise<string[]>;
  /** True when every entry was written. */
  put(entries: { key: string; value: unknown }[]): Promise<boolean>;
  /** Deletes the keys lo <= key <= hi. */
  remove(lo: string, hi: string): Promise<void>;
}

const DB = "ai-best-device";
const STORE = "kv";

/** Opening the store gives up after this long (a blocked or very slow open): the page then runs from memory. */
const OPEN_WAIT_MS = 3_000;

function idbKv(idb: IDBFactory): DeviceKv {
  let opening: Promise<IDBDatabase | null> | null = null;
  const open = () =>
    (opening ??= new Promise<IDBDatabase | null>((resolve) => {
      let settled = false;
      const done = (db: IDBDatabase | null) => {
        if (settled) return void db?.close();
        settled = true;
        clearTimeout(timer);
        resolve(db);
      };
      const timer = setTimeout(() => done(null), OPEN_WAIT_MS);
      try {
        const req = idb.open(DB, 1);
        req.onupgradeneeded = () => void req.result.createObjectStore(STORE);
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            opening = null;
          };
          done(db);
        };
        req.onerror = () => done(null);
      } catch {
        done(null);
      }
    }));
  /** One transaction; resolves with what `fn` collected once it commits, `fail` if anything goes wrong. */
  const tx = <T>(mode: IDBTransactionMode, fail: T, fn: (s: IDBObjectStore, done: (v: T) => void) => void): Promise<T> =>
    open().then(
      (db) =>
        new Promise<T>((resolve) => {
          if (!db) return resolve(fail);
          try {
            const t = db.transaction(STORE, mode);
            let out = fail;
            t.oncomplete = () => resolve(out);
            t.onerror = () => resolve(fail);
            t.onabort = () => resolve(fail);
            fn(t.objectStore(STORE), (v) => (out = v));
          } catch {
            resolve(fail);
          }
        }),
    );
  return {
    get: <T,>(key: string) =>
      tx<T | undefined>("readonly", undefined, (s, done) => {
        const r = s.get(key);
        r.onsuccess = () => done(r.result as T | undefined);
      }),
    range: <T,>(lo: string, hi: string) =>
      tx<{ key: string; value: T }[]>("readonly", [], (s, done) => {
        const range = IDBKeyRange.bound(lo, hi);
        const k = s.getAllKeys(range);
        const v = s.getAll(range);
        v.onsuccess = () => done((k.result as string[]).map((key, i) => ({ key, value: v.result[i] as T })));
      }),
    keys: (lo, hi) =>
      tx<string[]>("readonly", [], (s, done) => {
        const k = s.getAllKeys(IDBKeyRange.bound(lo, hi));
        k.onsuccess = () => done(k.result as string[]);
      }),
    put: (entries) =>
      entries.length === 0
        ? Promise.resolve(true)
        : tx("readwrite", false, (s, done) => {
            for (const e of entries) s.put(e.value, e.key);
            done(true);
          }),
    remove: (lo, hi) => tx("readwrite", undefined, (s) => void s.delete(IDBKeyRange.bound(lo, hi))),
  };
}

/** This device's store, or null where IndexedDB does not exist (server, tests, very old browsers). */
export function deviceKv(): DeviceKv | null {
  try {
    return typeof indexedDB !== "undefined" && indexedDB ? idbKv(indexedDB) : null;
  } catch {
    return null;
  }
}

/** The same behaviour in memory (exact copies in and out, key order) -- for tests. */
export function memoryKv(): DeviceKv & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  const inRange = (lo: string, hi: string) => [...data.keys()].filter((k) => k >= lo && k <= hi).sort();
  return {
    data,
    get: async <T,>(key: string) => (data.has(key) ? (structuredClone(data.get(key)) as T) : undefined),
    range: async <T,>(lo: string, hi: string) => inRange(lo, hi).map((key) => ({ key, value: structuredClone(data.get(key)) as T })),
    keys: async (lo, hi) => inRange(lo, hi),
    put: async (entries) => {
      for (const e of entries) data.set(e.key, structuredClone(e.value));
      return true;
    },
    remove: async (lo, hi) => {
      for (const k of inRange(lo, hi)) data.delete(k);
    },
  };
}
