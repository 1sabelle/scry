// A small promise wrapper around IndexedDB: one database with a few key-value stores.

export function openDatabase(name, storeNames, version = 1) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => {
      for (const storeName of storeNames) {
        if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error(`IndexedDB "${name}" is blocked by another open tab.`));
  });
}

export function idbGet(db, storeName, key) {
  return run(db, storeName, 'readonly', (store) => store.get(key));
}

export function idbPut(db, storeName, key, value) {
  return run(db, storeName, 'readwrite', (store) => store.put(value, key));
}

export function idbDelete(db, storeName, key) {
  return run(db, storeName, 'readwrite', (store) => store.delete(key));
}

// Resolves once the transaction has committed, so a successful write is really on disk.
function run(db, storeName, mode, makeRequest) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = makeRequest(transaction.objectStore(storeName));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted.'));
  });
}
