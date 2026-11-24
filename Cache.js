/** Cache.gs
 * ============================================================
 * CACHE.gs — Caching Layer
 * ============================================================
 */

const CACHE_KEYS = {
  CONFIG: 'ULL_CONFIG',
  MASTER_ARTICLE: 'ULL_MASTER_ARTICLE',
  WO_MASTER: 'ULL_WO_MASTER',
  DATA_VERSION: 'ULL_DATA_VERSION'
};

const CACHE_TTL = {
  CONFIG: 21600, // 6 hours
  MASTER_ARTICLE: 21600,
  WO_MASTER: 21600,
  DATA_VERSION: 21600
};

/**
 * Wrapper to get from cache.
 */
function getCache(key) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(key);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (e) {
      return cached;
    }
  }
  return null;
}

/**
 * Wrapper to set in cache.
 */
function setCache(key, value, expirationInSeconds) {
  const cache = CacheService.getScriptCache();
  if (value === null || value === undefined) {
    cache.remove(key);
  } else {
    cache.put(key, typeof value === 'string' ? value : JSON.stringify(value), expirationInSeconds);
  }
}

/**
 * Remove from cache.
 */
function removeCache(key) {
  const cache = CacheService.getScriptCache();
  cache.remove(key);
}

// ── Data Versioning (Realtime Sync) ─────────────────────────

function getDataVersionInternal() {
  let version = getCache(CACHE_KEYS.DATA_VERSION);
  if (version === null) {
    version = Date.now();
    setCache(CACHE_KEYS.DATA_VERSION, version, CACHE_TTL.DATA_VERSION);
  }
  return parseInt(version, 10);
}

function incrementDataVersion() {
  const version = Date.now();
  setCache(CACHE_KEYS.DATA_VERSION, version, CACHE_TTL.DATA_VERSION);
  return version;
}

// Exposed to client for polling
function checkDataVersion(token) {
  // Ultra lightweight, session checked but no activity update
  const user = checkSessionFast(token);
  if (!user) return { version: -1 };
  return { version: getDataVersionInternal() };
}
