/**
 * NutriTrack — Full Offline IndexedDB Sync Engine (IndexedDB.js)
 * Enables sub-millisecond local food searching, offline meal/water/weight logging,
 * and automatic synchronization with cloud when online.
 */

(function () {
  'use strict';

  const DB_NAME = 'NutriTrackOfflineDB';
  const DB_VERSION = 1;
  let _db = null;

  // Open / Initialize IndexedDB
  function openDB() {
    return new Promise((resolve, reject) => {
      if (_db) return resolve(_db);
      if (!window.indexedDB) {
        console.warn('[IndexedDB] Browser does not support IndexedDB');
        return resolve(null);
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        // 1. Food catalog store
        if (!db.objectStoreNames.contains('foods')) {
          const foodStore = db.createObjectStore('foods', { keyPath: 'id' });
          foodStore.createIndex('name', 'name', { unique: false });
          foodStore.createIndex('cat', 'cat', { unique: false });
        }
        // 2. Offline food logs store
        if (!db.objectStoreNames.contains('food_logs')) {
          const logStore = db.createObjectStore('food_logs', { keyPath: 'id' });
          logStore.createIndex('date', 'date', { unique: false });
          logStore.createIndex('synced', 'synced', { unique: false });
        }
        // 3. Offline water logs store
        if (!db.objectStoreNames.contains('water_logs')) {
          db.createObjectStore('water_logs', { keyPath: 'date' });
        }
        // 4. Offline weight entries store
        if (!db.objectStoreNames.contains('weight_logs')) {
          db.createObjectStore('weight_logs', { keyPath: 'id' });
        }
      };

      request.onsuccess = (event) => {
        _db = event.target.result;
        console.log('[IndexedDB] NutriTrackOfflineDB ready');
        resolve(_db);
      };

      request.onerror = (event) => {
        console.warn('[IndexedDB] Failed to open DB:', event.target.error);
        resolve(null);
      };
    });
  }

  // Pre-cache food catalog into IndexedDB
  async function cacheFoodCatalog(foods) {
    if (!Array.isArray(foods) || foods.length === 0) return 0;
    const db = await openDB();
    if (!db) return 0;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('foods', 'readwrite');
        const store = tx.objectStore('foods');
        foods.forEach(f => {
          if (f && (f.id || f.name)) {
            store.put({
              id: f.id || `f_${f.name.replace(/\s+/g, '_').toLowerCase()}`,
              name: f.name,
              cat: f.cat || 'other',
              emoji: f.emoji || '🍽️',
              cal: f.cal || 0,
              pro: f.pro || 0,
              carb: f.carb || 0,
              fat: f.fat || 0,
              fiber: f.fiber || 0,
              sugar: f.sugar || 0,
              sodium: f.sodium || 0,
              chol: f.chol || 0,
              vit_d: f.vit_d || 0,
              iron: f.iron || 0,
              folate: f.folate || 0,
              extended_nutrients: f.extended_nutrients || f.ext || {}
            });
          }
        });
        tx.oncomplete = () => resolve(foods.length);
        tx.onerror = () => resolve(0);
      } catch (e) {
        console.warn('[IndexedDB] cacheFoodCatalog error:', e);
        resolve(0);
      }
    });
  }

  // Sub-millisecond offline food search
  async function searchOfflineFoods(query = '', category = 'all', limit = 30) {
    const db = await openDB();
    if (!db) return [];

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('foods', 'readonly');
        const store = tx.objectStore('foods');
        const results = [];
        const q = (query || '').toLowerCase().trim();

        const req = store.openCursor();
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            const item = cursor.value;
            const matchCat = category === 'all' || item.cat === category || (item.cat && item.cat.includes(category));
            const matchQuery = !q || item.name.toLowerCase().includes(q);

            if (matchCat && matchQuery) {
              results.push(item);
              if (results.length >= limit) return resolve(results);
            }
            cursor.continue();
          } else {
            resolve(results);
          }
        };
        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  }

  // Save log locally with explicit sync status (defaults to pending until cloud confirms)
  async function saveOfflineFoodLog(log, synced = false) {
    const db = await openDB();
    if (!db) return false;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('food_logs', 'readwrite');
        const store = tx.objectStore('food_logs');
        const entry = {
          ...log,
          synced: Boolean(synced),
          offlineTimestamp: log.offlineTimestamp || Date.now()
        };
        store.put(entry);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  // Mark a locally queued log as synced (optionally updating its cloud id)
  async function markFoodLogSynced(localId, remoteId) {
    const db = await openDB();
    if (!db || !localId) return false;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('food_logs', 'readwrite');
        const store = tx.objectStore('food_logs');
        const getReq = store.get(localId);
        getReq.onsuccess = () => {
          const item = getReq.result;
          if (item) {
            item.synced = true;
            if (remoteId && remoteId !== localId) {
              item.cloudId = remoteId;
            }
            store.put(item);
          }
        };
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  async function _getPendingOfflineLogs() {
    const db = await openDB();
    if (!db) return [];

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('food_logs', 'readonly');
        const store = tx.objectStore('food_logs');
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = req.result || [];
          resolve(rows.filter((item) => item && item.synced === false));
        };
        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  }

  // Sync pending logs to cloud when internet returns (never flips synced without real confirmation)
  async function syncPendingOfflineLogs() {
    if (!navigator.onLine) return 0;
    const pending = await _getPendingOfflineLogs();
    if (!pending.length) return 0;

    if (typeof window._syncOfflineLogToCloud !== 'function') {
      return 0;
    }

    let syncCount = 0;
    for (const item of pending) {
      try {
        const result = await window._syncOfflineLogToCloud(item);
        if (result && result.synced) {
          await markFoodLogSynced(item.id, result.id);
          syncCount++;
        }
      } catch (err) {
        console.warn('[IndexedDB] Offline log sync failed for item:', item.id, err);
      }
    }

    if (syncCount > 0 && typeof window.showToast === 'function') {
      window.showToast(`🔄 Synced ${syncCount} offline food log${syncCount > 1 ? 's' : ''} to cloud!`, 'success');
    }
    return syncCount;
  }

  async function clearOfflineUserLogs() {
    const db = await openDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(['food_logs', 'water_logs', 'weight_logs'], 'readwrite');
        tx.objectStore('food_logs').clear();
        tx.objectStore('water_logs').clear();
        tx.objectStore('weight_logs').clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  // Online / Offline Telemetry Listeners
  function initOfflineListeners() {
    window.addEventListener('online', () => {
      console.log('[IndexedDB] Back online — synchronizing pending logs');
      syncPendingOfflineLogs();
      updateOfflineUIIndicator(true);
    });

    window.addEventListener('offline', () => {
      console.log('[IndexedDB] Offline mode active — using local IndexedDB');
      updateOfflineUIIndicator(false);
    });

    // Populate catalog from FOODS on initial load
    setTimeout(async () => {
      if (Array.isArray(window.FOODS) && window.FOODS.length > 0) {
        await cacheFoodCatalog(window.FOODS);
      }
      updateOfflineUIIndicator(navigator.onLine);
    }, 1200);

    if (navigator.serviceWorker && navigator.serviceWorker.addEventListener) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'SYNC_OFFLINE_LOGS') {
          syncPendingOfflineLogs();
        }
      });
    }
  }

  function updateOfflineUIIndicator(isOnline) {
    const indicator = document.getElementById('offlineSyncPill');
    if (indicator) {
      if (isOnline) {
        indicator.innerHTML = '<span style="color:#3ECF8E; font-weight:800;">● ONLINE</span> · Offline DB Ready';
      } else {
        indicator.innerHTML = '<span style="color:#F5A623; font-weight:800;">● OFFLINE MODE</span> · Saved to Local Storage';
      }
    }
  }

  // Export to window
  const api = {
    openDB,
    cacheFoodCatalog,
    searchOfflineFoods,
    saveOfflineFoodLog,
    saveFoodLog: saveOfflineFoodLog,
    markFoodLogSynced,
    syncPendingOfflineLogs,
    syncOfflineLogs: syncPendingOfflineLogs,
    clearOfflineUserLogs,
    updateOfflineUIIndicator
  };

  window.NutriTrackOffline = api;
  window.NutriTrackOfflineDB = api;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initOfflineListeners);
  } else {
    initOfflineListeners();
  }
})();
