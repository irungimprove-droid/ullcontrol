/** Security.gs
 * ============================================================
 * SECURITY.gs — Request validation, RBAC, and Audit Logging
 * ============================================================
 */

/**
 * Validates the session and roles. Throws if invalid.
 * Returns the user object if successful.
 */
function securityCheck(token, requestId, allowedRoles) {
  if (!token) throw new Error('Unauthenticated');
  
  const user = validateSession(token);
  if (!user) throw new Error('Sesi telah berakhir. Silakan login ulang.');
  
  if (allowedRoles && allowedRoles.length > 0) {
    if (allowedRoles.indexOf(user.role) === -1) {
      logAction(user, 'UNAUTHORIZED_ACCESS', 'Access denied for role: ' + user.role, requestId);
      throw new Error('Unauthorized Access. Anda tidak memiliki izin.');
    }
  }
  
  // Basic Double-Submit Protection via Request ID caching
  if (requestId) {
    const cacheKey = 'REQ_' + requestId;
    const isProcessed = getCache(cacheKey);
    if (isProcessed) {
      throw new Error('Permintaan ini sudah diproses (Double Submit).');
    }
    setCache(cacheKey, 'PENDING', 60); // Lock early to prevent race condition
  }
  
  return user;
}

function markRequestProcessed(requestId) {
  if (requestId) {
    setCache('REQ_' + requestId, 'DONE', 600); // lock for 10 minutes
  }
}

/**
 * Append to AUDIT_LOG — for operational/system actions (START_PRODUCTION, etc.)
 */
function logAction(user, action, details, requestId) {
  try {
    const userId = user ? user.userId : 'SYSTEM';
    const userName = user ? user.userName : 'SYSTEM';
    const role = user ? user.role : 'SYSTEM';
    
    appendRow(SHEET_NAMES.AUDIT_LOG, [
      generateId('AUD'),
      getNow(),
      userId,
      userName,
      role,
      action,
      details,
      requestId || ''
    ]);
  } catch(e) {
    // Ignore logging errors so it doesn't break flow
  }
}

/**
 * Append to AUTH_LOG — for authentication/session events (LOGIN, LOGOUT, etc.)
 * Kept structurally identical to logAction for consistency.
 */
function logAuthAction(user, action, details, requestId) {
  try {
    const userId = user ? (user.userId || user.id || 'UNKNOWN') : 'SYSTEM';
    const userName = user ? (user.userName || user.name || 'SYSTEM') : 'SYSTEM';
    const role = user ? user.role : 'SYSTEM';

    appendRow(SHEET_NAMES.AUTH_LOG, [
      generateId('AUTH'),
      getNow(),
      userId,
      userName,
      role,
      action,
      details,
      requestId || ''
    ]);
  } catch(e) {
    // Ignore logging errors so it doesn't break flow
  }
}

/**
 * Password Hashing
 */
function hashPassword(password, salt) {
  let hash = salt + password + salt;
  for (let i = 0; i < 1000; i++) {
    const rawHash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, hash);
    hash = rawHash.map(function(byte) {
      return ('0' + ((byte + 256) % 256).toString(16)).slice(-2);
    }).join('');
  }
  return hash;
}

function generateSalt() {
  return Utilities.getUuid().replace(/-/g, '');
}
