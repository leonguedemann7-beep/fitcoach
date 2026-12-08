// Lokale Datenbank (IndexedDB). Alle Daten bleiben auf dem Gerät.
const DB = (() => {
  const NAME = 'fitcoach';
  const VERSION = 3;
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('food')) {
          const s = db.createObjectStore('food', { keyPath: 'id', autoIncrement: true });
          s.createIndex('date', 'date');
        }
        if (!db.objectStoreNames.contains('weight')) db.createObjectStore('weight', { keyPath: 'date' });
        if (!db.objectStoreNames.contains('photos')) {
          const s = db.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
          s.createIndex('date', 'date');
        }
        if (!db.objectStoreNames.contains('activity')) {
          const s = db.createObjectStore('activity', { keyPath: 'id', autoIncrement: true });
          s.createIndex('date', 'date');
        }
        if (!db.objectStoreNames.contains('workouts')) {
          const s = db.createObjectStore('workouts', { keyPath: 'id', autoIncrement: true });
          s.createIndex('date', 'date');
        }
        if (!db.objectStoreNames.contains('chat')) db.createObjectStore('chat', { keyPath: 'id', autoIncrement: true });
        if (!db.objectStoreNames.contains('recent')) db.createObjectStore('recent', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }

  function wrap(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function store(name, mode = 'readonly') {
    const db = await open();
    return db.transaction(name, mode).objectStore(name);
  }

  return {
    async get(name, key) { return wrap((await store(name)).get(key)); },
    async put(name, value, key) {
      const s = await store(name, 'readwrite');
      return wrap(key === undefined ? s.put(value) : s.put(value, key));
    },
    async del(name, key) { return wrap((await store(name, 'readwrite')).delete(key)); },
    async all(name) { return wrap((await store(name)).getAll()); },
    async byDate(name, date) {
      return wrap((await store(name)).index('date').getAll(IDBKeyRange.only(date)));
    },
    async clear(name) { return wrap((await store(name, 'readwrite')).clear()); },
    async keys(name) { return wrap((await store(name)).getAllKeys()); },
  };
})();
