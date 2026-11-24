/** Menu.gs
 * ============================================================
 * MENU.gs — Custom Google Sheets UI Menu for Admin
 * ============================================================
 */

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  
  // Create Main Menu
  ui.createMenu('⚙️ ULL Settings')
    .addSubMenu(ui.createMenu('👥 Manajemen Akun')
      .addItem('➕ Buat Akun Baru (Admin/Operator/Monitor)', 'menuCreateAccount')
      .addItem('🔑 Ubah Password Akun', 'promptChangePassword')
      .addItem('🚫 Nonaktifkan (Banned) Akun', 'menuDisableAccount')
    )
    .addSeparator()
    .addSubMenu(ui.createMenu('🚀 Optimasi & Maintenance')
      .addItem('🧹 Bersihkan Cache Sistem (Force Refresh)', 'menuClearCache')
      .addItem('🔄 Migrasi Data ke WO_MASTER', 'migrateToWOMaster')
      .addItem('📦 Arsipkan Log Lama (> 30 Hari)', 'menuArchiveOldLogs')
      .addItem('🔐 Migrasi Auth Log ke AUTH_LOG', 'menuMigrateAuthLog')
    )
    .addToUi();
}

// ==========================================
// 1. MANAJEMEN AKUN
// ==========================================

function menuCreateAccount() {
  const ui = SpreadsheetApp.getUi();
  
  const emailRes = ui.prompt('Buat Akun', 'Masukkan EMAIL akun baru:', ui.ButtonSet.OK_CANCEL);
  if (emailRes.getSelectedButton() !== ui.Button.OK) return;
  const email = String(emailRes.getResponseText()).trim().toLowerCase();
  
  const nameRes = ui.prompt('Buat Akun', 'Masukkan NAMA pengguna:', ui.ButtonSet.OK_CANCEL);
  if (nameRes.getSelectedButton() !== ui.Button.OK) return;
  const name = String(nameRes.getResponseText()).trim();
  
  const roleRes = ui.prompt('Buat Akun', 'Ketik ROLE (ADMIN / OPERATOR / MONITORING):', ui.ButtonSet.OK_CANCEL);
  if (roleRes.getSelectedButton() !== ui.Button.OK) return;
  const role = String(roleRes.getResponseText()).trim().toUpperCase();
  
  if (['ADMIN', 'OPERATOR', 'MONITORING'].indexOf(role) === -1) {
    ui.alert('Error', 'Role harus salah satu dari: ADMIN, OPERATOR, atau MONITORING', ui.ButtonSet.OK);
    return;
  }
  
  const passRes = ui.prompt('Buat Akun', 'Masukkan PASSWORD untuk akun ini:', ui.ButtonSet.OK_CANCEL);
  if (passRes.getSelectedButton() !== ui.Button.OK) return;
  const password = passRes.getResponseText();
  
  if (!email || !password || !name) {
    ui.alert('Peringatan', 'Data tidak boleh kosong.', ui.ButtonSet.OK);
    return;
  }
  
  const usersSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('USERS');
  const salt = generateSalt();
  const hash = hashPassword(password, salt);
  const newId = generateId('U');
  
  usersSheet.appendRow([
    newId, email, hash, salt, name, role, 'ACTIVE', new Date()
  ]);
  
  ui.alert('Sukses', 'Akun ' + role + ' atas nama ' + name + ' berhasil dibuat!', ui.ButtonSet.OK);
}

function promptChangePassword() {
  const ui = SpreadsheetApp.getUi();
  
  const emailRes = ui.prompt('Ubah Password Akun', 'Masukkan EMAIL akun yang akan diubah (misal: admin@kompl.com):', ui.ButtonSet.OK_CANCEL);
  if (emailRes.getSelectedButton() !== ui.Button.OK) return;
  const targetEmail = String(emailRes.getResponseText()).trim().toLowerCase();
  
  if (!targetEmail) return;
  
  const passRes = ui.prompt('Ubah Password', 'Masukkan PASSWORD BARU untuk akun ' + targetEmail + ':', ui.ButtonSet.OK_CANCEL);
  if (passRes.getSelectedButton() !== ui.Button.OK) return;
  const newPassword = passRes.getResponseText();
  
  if (!newPassword) return;
  
  const usersSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('USERS');
  const data = usersSheet.getDataRange().getValues();
  let rowIndex = -1;
  
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][1]).trim().toLowerCase() === targetEmail) {
      rowIndex = i + 1;
      break;
    }
  }
  
  if (rowIndex === -1) {
    ui.alert('Gagal', 'Akun tidak ditemukan.', ui.ButtonSet.OK);
    return;
  }
  
  const newSalt = generateSalt();
  const newHash = hashPassword(newPassword, newSalt);
  
  usersSheet.getRange(rowIndex, 3).setValue(newHash);
  usersSheet.getRange(rowIndex, 4).setValue(newSalt);
  
  ui.alert('Sukses', 'Password untuk ' + targetEmail + ' berhasil diperbarui.', ui.ButtonSet.OK);
}

function menuDisableAccount() {
  const ui = SpreadsheetApp.getUi();
  const emailRes = ui.prompt('Nonaktifkan Akun', 'Masukkan EMAIL akun yang akan dinonaktifkan (Banned):', ui.ButtonSet.OK_CANCEL);
  if (emailRes.getSelectedButton() !== ui.Button.OK) return;
  
  const targetEmail = String(emailRes.getResponseText()).trim().toLowerCase();
  const usersSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('USERS');
  const data = usersSheet.getDataRange().getValues();
  let rowIndex = -1;
  
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][1]).trim().toLowerCase() === targetEmail) {
      rowIndex = i + 1;
      break;
    }
  }
  
  if (rowIndex === -1) {
    ui.alert('Gagal', 'Akun tidak ditemukan.', ui.ButtonSet.OK);
    return;
  }
  
  // Column 7 is STATUS (1-based index)
  usersSheet.getRange(rowIndex, 7).setValue('INACTIVE');
  ui.alert('Sukses', 'Akun ' + targetEmail + ' berhasil dinonaktifkan. Mereka tidak akan bisa login lagi.', ui.ButtonSet.OK);
}

// ==========================================
// 2. OPTIMASI SISTEM & MAINTENANCE
// ==========================================

function menuClearCache() {
  const cache = CacheService.getScriptCache();
  cache.remove('ULL_CONFIG');
  cache.remove('ULL_MASTER_ARTICLE');
  cache.remove('ULL_WO_MASTER');
  // Increments version so frontend forces UI reload of dashboard
  const version = Date.now();
  cache.put('ULL_DATA_VERSION', version.toString(), 21600);
  
  SpreadsheetApp.getUi().alert('Optimasi Selesai', 'Cache sistem telah dibersihkan. Semua Web App akan memuat konfigurasi dan versi terbaru.', SpreadsheetApp.getUi().ButtonSet.OK);
}

function menuArchiveOldLogs() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.alert('Arsipkan Log?', 'Fungsi ini akan memindahkan baris PRODUCTION_LOG yang berumur LEBIH DARI 30 HARI ke dalam Sheet "ARCHIVE_LOG" agar kalkulasi database kembali ringan dan cepat.\n\nLanjutkan?', ui.ButtonSet.YES_NO);
  
  if (response !== ui.Button.YES) return;
  
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const prodLogSheet = ss.getSheetByName('PRODUCTION_LOG');
    let archiveSheet = ss.getSheetByName('ARCHIVE_LOG');
    
    if (!archiveSheet) {
      archiveSheet = ss.insertSheet('ARCHIVE_LOG');
      // Copy headers from production log
      const headers = prodLogSheet.getRange(1, 1, 1, prodLogSheet.getLastColumn()).getValues();
      archiveSheet.getRange(1, 1, 1, headers[0].length).setValues(headers);
      archiveSheet.getRange(1, 1, 1, headers[0].length).setFontWeight('bold');
      archiveSheet.setFrozenRows(1);
    }
    
    const data = prodLogSheet.getDataRange().getValues();
    if (data.length <= 1) {
      ui.alert('Info', 'Tidak ada data di PRODUCTION_LOG.', ui.ButtonSet.OK);
      return;
    }
    
    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
    const now = new Date().getTime();
    
    const rowsToArchive = [];
    const rowsToDelete = [];
    
    // i=1 to skip header
    for (let i = 1; i < data.length; i++) {
      const rowDate = new Date(data[i][10]).getTime(); // PROCESSED_AT is column 10 (0-based)
      if (!isNaN(rowDate) && (now - rowDate > THIRTY_DAYS_MS)) {
        rowsToArchive.push(data[i]);
        rowsToDelete.push(i + 1); // 1-based row index
      }
    }
    
    if (rowsToArchive.length === 0) {
      ui.alert('Selesai', 'Tidak ada log yang lebih tua dari 30 hari. Sistem Anda sudah optimal.', ui.ButtonSet.OK);
      return;
    }
    
    // 1. Move to Archive
    const startRow = archiveSheet.getLastRow() + 1;
    archiveSheet.getRange(startRow, 1, rowsToArchive.length, rowsToArchive[0].length).setValues(rowsToArchive);
    
    // 2. Delete from original (Delete from bottom to top so index doesn't shift)
    for (let k = rowsToDelete.length - 1; k >= 0; k--) {
      prodLogSheet.deleteRow(rowsToDelete[k]);
    }
    
    ui.alert('Berhasil', rowsToArchive.length + ' baris histori lama berhasil dipindahkan ke ARCHIVE_LOG. Spreadsheet sekarang jauh lebih ringan.', ui.ButtonSet.OK);
  } catch (error) {
    ui.alert('Error', 'Terjadi kesalahan saat mengarsipkan log: ' + error.message, ui.ButtonSet.OK);
  }
}

/**
 * Migration: Move auth-related rows (LOGIN, LOGOUT, LOGIN_FAILED) from AUDIT_LOG to AUTH_LOG.
 * Idempotent: checks AUTH_LOG for existing IDs before copying.
 */
function menuMigrateAuthLog() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.alert(
    'Migrasi Auth Log',
    'Fungsi ini akan menyalin entri LOGIN, LOGOUT, dan LOGIN_FAILED dari AUDIT_LOG ke AUTH_LOG.\n\nProses ini AMAN dan IDEMPOTENT — tidak akan menghapus data lama dan tidak akan membuat duplikat jika dijalankan lebih dari sekali.\n\nLanjutkan?',
    ui.ButtonSet.YES_NO
  );
  if (response !== ui.Button.YES) return;

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    // Ensure AUTH_LOG sheet exists with headers
    let authSheet = ss.getSheetByName('AUTH_LOG');
    if (!authSheet) {
      authSheet = ss.insertSheet('AUTH_LOG');
      const headers = ['ID', 'TIMESTAMP', 'USER_ID', 'USER_NAME', 'ROLE', 'ACTION', 'DETAILS', 'REQUEST_ID'];
      authSheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      authSheet.setFrozenRows(1);
    }

    // Build a set of existing IDs in AUTH_LOG to prevent duplicates
    const authData = authSheet.getDataRange().getValues();
    const existingIds = {};
    for (let i = 1; i < authData.length; i++) {
      existingIds[String(authData[i][0])] = true;
    }

    const auditSheet = ss.getSheetByName('AUDIT_LOG');
    if (!auditSheet) {
      ui.alert('Info', 'Sheet AUDIT_LOG tidak ditemukan.', ui.ButtonSet.OK);
      return;
    }

    const auditData = auditSheet.getDataRange().getValues();
    const AUTH_ACTIONS = { 'LOGIN': true, 'LOGOUT': true, 'LOGIN_FAILED': true, 'SESSION_EXPIRED': true, 'SESSION_TIMEOUT': true, 'SESSION_REPLACED': true };
    const rowsToMigrate = [];

    // i=1 to skip header
    for (let i = 1; i < auditData.length; i++) {
      const action = String(auditData[i][5] || '');
      const id = String(auditData[i][0] || '');
      if (AUTH_ACTIONS[action] && !existingIds[id]) {
        rowsToMigrate.push(auditData[i]);
      }
    }

    if (rowsToMigrate.length === 0) {
      ui.alert('Selesai', 'Tidak ada data baru untuk dimigrasi. AUTH_LOG sudah up-to-date.', ui.ButtonSet.OK);
      return;
    }

    const startRow = authSheet.getLastRow() + 1;
    authSheet.getRange(startRow, 1, rowsToMigrate.length, rowsToMigrate[0].length).setValues(rowsToMigrate);

    ui.alert('Berhasil', rowsToMigrate.length + ' entri auth berhasil disalin ke AUTH_LOG. Data lama di AUDIT_LOG tidak dihapus.', ui.ButtonSet.OK);
  } catch (error) {
    ui.alert('Error', 'Terjadi kesalahan saat migrasi: ' + error.message, ui.ButtonSet.OK);
  }
}
