// Stockage local (IndexedDB) : tout reste sur le téléphone.
const DB_NAME = 'enregistreur-salon';
const DB_VERSION = 1;
let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('stands')) db.createObjectStore('stands', { keyPath: 'id' });
        // Morceaux audio écrits pendant l'enregistrement (récupération en cas de plantage)
        if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks', { keyPath: ['standId', 'seq'] });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const reqP = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

export const db = {
  saveStand: (stand) => tx('stands', 'readwrite', (s) => { s.put(stand); }),
  getStand: (id) => tx('stands', 'readonly', (s) => reqP(s.get(id))),
  allStands: () => tx('stands', 'readonly', (s) => reqP(s.getAll())),
  deleteStand: async (id) => {
    await tx('stands', 'readwrite', (s) => { s.delete(id); });
    await db.deleteChunks(id);
  },
  addChunk: (standId, seq, blob) => tx('chunks', 'readwrite', (s) => { s.put({ standId, seq, blob }); }),
  getChunks: (standId) => tx('chunks', 'readonly', (s) =>
    reqP(s.getAll(IDBKeyRange.bound([standId, 0], [standId, Number.MAX_SAFE_INTEGER])))),
  deleteChunks: (standId) => tx('chunks', 'readwrite', (s) => {
    s.delete(IDBKeyRange.bound([standId, 0], [standId, Number.MAX_SAFE_INTEGER]));
  }),
};
