// IndexedDB: podaci samo na uređaju.
const DB_NAME = 'my-training';
const DB_VERSION = 2;
// Podaci treninga (idu u obični backup)
const STORES = {
  sessions: 'id',
  measurements: 'id',
  body: 'id',
  progress: 'key',
  settings: 'key',
};
// Šifrovane slike i zaključan ključ (poseban backup, obični uvoz ih ne dira)
const PHOTO_STORES = {
  photos: 'id',
  vault: 'key',
};

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // Samo dodajemo što nedostaje, nikad ne brišemo postojeće podatke.
      for (const [name, keyPath] of Object.entries({ ...STORES, ...PHOTO_STORES })) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath });
      }
    };
    req.onsuccess = () => {
      const d = req.result;
      // Ako nova verzija aplikacije treba nadograditi bazu, pusti je.
      d.onversionchange = () => { d.close(); dbPromise = null; };
      resolve(d);
    };
    req.onerror = () => reject(req.error);
  });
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

function reqP(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const db = {
  all(store) { return tx(store, 'readonly', (s) => reqP(s.getAll())); },
  get(store, key) { return tx(store, 'readonly', (s) => reqP(s.get(key))); },
  put(store, value) { return tx(store, 'readwrite', (s) => { s.put(value); }); },
  del(store, key) { return tx(store, 'readwrite', (s) => { s.delete(key); }); },
  async getSetting(key, fallback) {
    const r = await this.get('settings', key);
    return r ? r.value : fallback;
  },
  setSetting(key, value) { return this.put('settings', { key, value }); },
  async exportAll() {
    const out = {};
    for (const name of Object.keys(STORES)) out[name] = await this.all(name);
    return out;
  },
  // Zamjenjuje sve podatke u jednoj transakciji.
  async replaceAll(data) {
    const d = await open();
    const names = Object.keys(STORES);
    await new Promise((resolve, reject) => {
      const t = d.transaction(names, 'readwrite');
      for (const name of names) {
        const s = t.objectStore(name);
        s.clear();
        for (const item of data[name] || []) s.put(item);
      }
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  },
};

// Zamjenjuje sve slike i ključ u jednoj transakciji. Ako nema mjesta, ništa se ne mijenja.
export async function replacePhotos(vaultRecord, photos) {
  const d = await open();
  await new Promise((resolve, reject) => {
    const t = d.transaction(['photos', 'vault'], 'readwrite');
    const ps = t.objectStore('photos');
    const vs = t.objectStore('vault');
    ps.clear();
    vs.clear();
    if (vaultRecord) vs.put(vaultRecord);
    for (const p of photos) ps.put(p);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
