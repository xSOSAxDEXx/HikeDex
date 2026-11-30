/* HikeDex — on-device storage (IndexedDB, the phone browser's built-in database).
   "Tables":
     hikes     : one row per hike (name, times, status, summary stats)
     points    : one row per GPS point, tagged with its hike id
     waypoints : saved places (name, type, notes, location, optional hike id)
     photos    : waypoint photos (shrunk full image + small thumbnail)
     areas     : downloaded offline map areas (the tiles themselves live in Cache Storage) */
window.HD = window.HD || {};

HD.db = (() => {
  'use strict';
  const DB_NAME = 'hikedex';
  const DB_VERSION = 3;          // v2 adds waypoints + photos, v3 adds offline map areas
  let dbPromise = null;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const r = indexedDB.open(DB_NAME, DB_VERSION);
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('hikes')) db.createObjectStore('hikes', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('points')) {
            db.createObjectStore('points', { autoIncrement: true }).createIndex('hikeId', 'hikeId');
          }
          if (!db.objectStoreNames.contains('waypoints')) {
            db.createObjectStore('waypoints', { keyPath: 'id' }).createIndex('hikeId', 'hikeId');
          }
          if (!db.objectStoreNames.contains('photos')) {
            db.createObjectStore('photos', { keyPath: 'id' }).createIndex('wpId', 'wpId');
          }
          if (!db.objectStoreNames.contains('areas')) db.createObjectStore('areas', { keyPath: 'id' });
        };
        r.onsuccess = () => {
          const db = r.result;
          db.onversionchange = () => db.close();   // let a newer version of the app upgrade the database
          resolve(db);
        };
        r.onerror = () => reject(r.error);
        r.onblocked = () => console.warn('Database upgrade waiting for another open HikeDex tab to close');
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

  // Run fn inside one transaction across several stores; resolves when it's committed.
  async function txn(names, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(names, 'readwrite');
      fn(t);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  // Walk every row in `storeName` whose `indexName` equals `value`
  function eachByIndex(t, storeName, indexName, value, cb) {
    const os = t.objectStore(storeName);
    const cur = os.index(indexName).openCursor(IDBKeyRange.only(value));
    cur.onsuccess = () => { const c = cur.result; if (c) { cb(c, os); c.continue(); } };
  }

  return {
    // Hikes + GPS points
    async putHike(h)    { return req((await store('hikes', 'readwrite')).put(h)); },
    async getHike(id)   { return req((await store('hikes')).get(id)); },
    async allHikes()    { return req((await store('hikes')).getAll()); },
    async addPoint(p)   { return req((await store('points', 'readwrite')).add(p)); },
    /** Add many GPS points in one go (used by GPX import). */
    addPoints(list) {
      return txn(['points'], (t) => { const os = t.objectStore('points'); for (const p of list) os.add(p); });
    },
    async pointsFor(id) { return req((await store('points')).index('hikeId').getAll(id)); },

    /** Delete a hike and its GPS points. Its waypoints are kept (they just stop being linked to the hike). */
    deleteHike(id) {
      return txn(['hikes', 'points', 'waypoints'], (t) => {
        t.objectStore('hikes').delete(id);
        eachByIndex(t, 'points', 'hikeId', id, (c) => c.delete());
        eachByIndex(t, 'waypoints', 'hikeId', id, (c) => { const w = c.value; w.hikeId = null; c.update(w); });
      });
    },

    // Waypoints
    async putWaypoint(w)       { return req((await store('waypoints', 'readwrite')).put(w)); },
    async getWaypoint(id)      { return req((await store('waypoints')).get(id)); },
    async allWaypoints()       { return req((await store('waypoints')).getAll()); },
    async waypointsFor(hikeId) { return req((await store('waypoints')).index('hikeId').getAll(hikeId)); },
    deleteWaypoint(id) {
      return txn(['waypoints', 'photos'], (t) => {
        t.objectStore('waypoints').delete(id);
        eachByIndex(t, 'photos', 'wpId', id, (c) => c.delete());
      });
    },

    // Offline map areas
    async putArea(a)     { return req((await store('areas', 'readwrite')).put(a)); },
    async getArea(id)    { return req((await store('areas')).get(id)); },
    async allAreas()     { return req((await store('areas')).getAll()); },
    async deleteArea(id) { return req((await store('areas', 'readwrite')).delete(id)); },

    // Photos
    async putPhoto(p)       { return req((await store('photos', 'readwrite')).put(p)); },
    async photosFor(wpId)   { return req((await store('photos')).index('wpId').getAll(wpId)); },
    async allPhotos()       { return req((await store('photos')).getAll()); },
    async deletePhoto(id)   { return req((await store('photos', 'readwrite')).delete(id)); },

    /** Save a waypoint plus photo additions/removals all at once. */
    saveWaypointWithPhotos(w, added, removedIds) {
      return txn(['waypoints', 'photos'], (t) => {
        t.objectStore('waypoints').put(w);
        for (const p of added) t.objectStore('photos').put(p);
        for (const id of removedIds) t.objectStore('photos').delete(id);
      });
    }
  };
})();
