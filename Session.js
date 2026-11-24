/** Session.gs
 * ============================================================
 * SESSION.gs — Token Management and Validation
 * ============================================================
 */

function generateSessionToken() {
  const base = Utilities.getUuid() + Date.now().toString() + Math.random().toString();
  const rawHash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, base);
  return rawHash.map(function (b) {
    return ('0' + ((b + 256) % 256).toString(16)).slice(-2);
  }).join('');
}

/**
 * Validates a token by checking the Cache first, falling back to Users if we ever store it in DB (currently JWT-like via cache)
 * To avoid massive database reads on EVERY request, we use CacheService for active sessions.
 */
function validateSession(token) {
  if (!token) return null;
  const session = getCache('SESSION_' + token);
  if (session) {
    // Extend TTL if needed (Optional)
    // setCache('SESSION_' + token, session, getConfigValue('SESSION_TIMEOUT', 3600)); 
    return session;
  }
  return null;
}

/**
 * Fast check for polling (doesn't extend session TTL if we implement it)
 */
function checkSessionFast(token) {
  return validateSession(token);
}

function createSession(user) {
  const token = generateSessionToken();
  const sessionData = {
    token: token,
    userId: user.id,
    userName: user.name,
    role: user.role
  };

  const timeoutStr = getConfigValue('SESSION_TIMEOUT', '3600');
  const timeoutSecs = parseInt(timeoutStr, 10) || 3600;

  setCache('SESSION_' + token, sessionData, timeoutSecs);
  return sessionData;
}

function destroySession(token) {
  removeCache('SESSION_' + token);
}
