/** Auth.gs
 * ============================================================
 * AUTH.gs — Login logic
 * ============================================================
 */

function doLogin(email, password, requiredRole) {
  // Sanitize
  email = sanitize(email).toLowerCase();
  password = String(password || '');
  
  if (!email || !password) {
    throw new Error('Email dan password wajib diisi.');
  }
  
  // Rate Limiting Check
  const failKey = 'LOGIN_FAIL_' + email.replace(/[^a-z0-9]/gi, '_');
  const failCount = parseInt(getCache(failKey) || '0', 10);
  if (failCount >= 5) {
    throw new Error('Akun sementara dikunci karena terlalu banyak percobaan gagal. Silakan coba lagi setelah 15 menit.');
  }
  
  // Find User
  const users = getSheetData(SHEET_NAMES.USERS);
  const C = COLS.USERS;
  let matchedUser = null;
  
  for (let i = 0; i < users.length; i++) {
    if (String(users[i][C.EMAIL]).toLowerCase() === email) {
      matchedUser = {
        id: users[i][C.ID],
        email: users[i][C.EMAIL],
        hash: users[i][C.PASSWORD_HASH],
        salt: users[i][C.SALT],
        name: users[i][C.NAME],
        role: String(users[i][C.ROLE]).toUpperCase(),
        status: String(users[i][C.STATUS]).toUpperCase()
      };
      break;
    }
  }
  
  if (!matchedUser) {
    logAuthAction(null, 'LOGIN_FAILED', 'Email tidak ditemukan: ' + email);
    throw new Error('Email atau password salah.');
  }
  
  if (matchedUser.status !== 'ACTIVE') {
    logAuthAction(matchedUser, 'LOGIN_FAILED', 'User inactive');
    throw new Error('Akun Anda tidak aktif.');
  }
  
  if (requiredRole && matchedUser.role !== requiredRole.toUpperCase()) {
    logAuthAction(matchedUser, 'LOGIN_FAILED', 'Role mismatch. Expected ' + requiredRole + ' but got ' + matchedUser.role);
    throw new Error('Akses ditolak. Anda login di halaman yang salah untuk peran Anda.');
  }
  
  // Verify Password
  const inputHash = hashPassword(password, matchedUser.salt);
  if (inputHash !== matchedUser.hash) {
    // Increment Fail Count
    setCache(failKey, String(failCount + 1), 900); // 15 minutes lockout
    logAuthAction(matchedUser, 'LOGIN_FAILED', 'Password salah');
    throw new Error('Email atau password salah.');
  }
  
  // Reset Fail Count on success
  removeCache(failKey);
  
  // Create Session
  const session = createSession(matchedUser);
  logAuthAction(matchedUser, 'LOGIN', 'Berhasil login');
  
  return {
    success: true,
    user: session
  };
}

function doLogout(token) {
  if (token) {
    const user = validateSession(token);
    if (user) logAuthAction(user, 'LOGOUT', 'User logged out');
    destroySession(token);
  }
  return { success: true };
}
