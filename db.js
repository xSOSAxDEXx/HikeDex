/* HikeDex — on-device storage (IndexedDB, the phone browser's built-in database).
   Two "tables":
     hikes  : one row per hike (name, times, status, summary stats)
     points : one row per GPS point, tagged with its hike id                */
window.HD = window.HD || {};

HD.db = (() => {
  'use strict';
  const DB_NAME = 'hikedex';
  const DB_VERSION = 1;
  let dbPromise = null;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const r = indexedDB.open(DB_NAME, DB_VERSION);
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('hikes')) db.createObjectStore('hikes', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('points')) {
            const ps = db.createObjectStore('points', { autoIncrement: true });
            ps.createIndex('hikeId', 'hikeId');
          }
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    return dbPromise;
  }

  const req = (r) => new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

  async function store(name, mode = 'readonly') {
    const db = await open();
    return db.transaction(name, mode).objectStore(name);
  }

  return {
    async putHike(h)       { return req((await store('hikes', 'readwrite')).put(h)); },
    async getHike(id)      { return req((await store('hikes')).get(id)); },
    async allHikes()       { return req((await store('hikes')).getAll()); },
    async addPoint(p)      { return req((await store('points', 'readwrite')).add(p)); },
    async pointsFor(id)    { return req((await store('points')).index('hikeId').getAll(id)); },

    async deleteHike(id) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const t = db.transaction(['hikes', 'points'], 'readwrite');
        t.objectStore('hikes').delete(id);
        const cur = t.objectStore('points').index('hikeId').openKeyCursor(IDBKeyRange.only(id));
        cur.onsuccess = () => {
          const c = cur.result;
          if (c) { t.objectStore('points').delete(c.primaryKey); c.continue(); }
        };
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error);
      });
    }
  };
})();
