/** Setup.gs
 * ============================================================
 * SETUP.gs — Database Initialization
 * ============================================================
 * You can delete this file after the initial setup.
 */

function installDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Script must be bound to a Google Sheet.');

  // Validasi database already installed dihapus karena fungsi ini sudah aman 
  // dijalankan berkali-kali (hanya akan membuat sheet yang belum ada 
  // dan mengisi header jika sheet masih kosong).
  const schemas = {
    CONFIG: ['KEY', 'VALUE', 'DESCRIPTION'],
    USERS: ['ID', 'EMAIL', 'PASSWORD_HASH', 'SALT', 'NAME', 'ROLE', 'STATUS', 'CREATED_AT'],
    MASTER_ARTICLE: ['ID', 'ARTICLE_NAME', 'ARTICLE_NUMBER', 'QTY_PER_ULL', 'STATUS'],
    WO_MASTER: ['WO_ID', 'WO_NUMBER', 'ARTICLE_ID', 'ARTICLE_NAME', 'ARTICLE_NUMBER', 'QTY_PER_ULL', 'TARGET_BOX', 'TARGET_ULL', 'ACTUAL_BOX', 'ACTUAL_ULL', 'STATUS', 'CREATED_AT', 'UPDATED_AT', 'CREATED_BY', 'UPDATED_BY'],
    PRODUCTION_RUN: ['ID', 'WO_NUMBER', 'ARTICLE_NAME', 'ARTICLE_NUMBER', 'QTY_PER_ULL', 'TARGET_BOX', 'ESTIMATED_ULL', 'TOTAL_QTY_BOX', 'TOTAL_QTY_ULL', 'STOCK_ULL', 'STATUS', 'STARTED_BY', 'STARTED_AT', 'WO_ID'],
    PRODUCTION_LOG: ['ID', 'RUNNING_ID', 'WO_NUMBER', 'ARTICLE_NAME', 'ARTICLE_NUMBER', 'QTY_PER_ULL', 'QTY', 'ULL_WEEK', 'OPERATOR_ID', 'OPERATOR_NAME', 'PROCESSED_AT', 'PERIOD', 'REQUEST_ID'],
    CORRECTION_LOG: ['ID', 'RUNNING_ID', 'ORIGINAL_LOG_ID', 'WO_NUMBER', 'QTY_ULL', 'QTY_BOX', 'REASON', 'CREATED_BY', 'CREATED_AT', 'REQUEST_ID'],
    ULL_CONTROL_LOG: ['ID', 'RUNNING_ID', 'TYPE', 'QTY', 'OPERATOR_ID', 'OPERATOR_NAME', 'CREATED_AT', 'REQUEST_ID'],
    STATUS_LOG: ['ID', 'RUNNING_ID', 'WO_NUMBER', 'ARTICLE_NAME', 'ACTION', 'OPERATOR_ID', 'OPERATOR_NAME', 'CREATED_AT', 'REQUEST_ID'],
    AUDIT_LOG: ['ID', 'TIMESTAMP', 'USER_ID', 'USER_NAME', 'ROLE', 'ACTION', 'DETAILS', 'REQUEST_ID'],
    AUTH_LOG: ['ID', 'TIMESTAMP', 'USER_ID', 'USER_NAME', 'ROLE', 'ACTION', 'DETAILS', 'REQUEST_ID'],
    HISTORY_SUMMARY: ['ID', 'DATE', 'WEEK', 'WO_NUMBER', 'ARTICLE_NAME', 'ARTICLE_NUMBER', 'QTY_PER_ULL', 'TARGET_QTY_BOX', 'ACTUAL_QTY_BOX', 'TOTAL_ULL', 'VARIANCE', 'ACHIEVEMENT', 'STATUS']
  };

  for (const sheetName in schemas) {
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }

    // Set headers if empty
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, schemas[sheetName].length).setValues([schemas[sheetName]]);
      sheet.getRange(1, 1, 1, schemas[sheetName].length).setFontWeight('bold');
    }

    // Always freeze the first row (headers)
    sheet.setFrozenRows(1);
  }

  // Insert default CONFIG if empty
  const configSheet = ss.getSheetByName('CONFIG');
  if (configSheet.getLastRow() === 1) {
    configSheet.appendRow(['SESSION_TIMEOUT', '3600', 'Session timeout in seconds']);
    configSheet.appendRow(['MAX_ULL_PER_PROCESS', '99', 'Max ULL per operator process action']);
    configSheet.appendRow(['MAX_ULL_CONTROL_QTY', '999', 'Max ULL for Add/Reprocess action']);
  }

  // Insert default Admin if USERS is empty
  const usersSheet = ss.getSheetByName('USERS');
  if (usersSheet.getLastRow() === 1) {
    const salt = generateSalt();
    const hash = hashPassword('admin123', salt);
    usersSheet.appendRow([
      'U-ADMIN',
      'admin@kompl.com',
      hash,
      salt,
      'Administrator',
      'ADMIN',
      'ACTIVE',
      new Date()
    ]);

    const opSalt = generateSalt();
    const opHash = hashPassword('op123', opSalt);
    usersSheet.appendRow([
      'U-OP',
      'op@kompl.com',
      opHash,
      opSalt,
      'Operator',
      'OPERATOR',
      'ACTIVE',
      new Date()
    ]);
  }

  // Insert default Master Article if empty
  const masterSheet = ss.getSheetByName('MASTER_ARTICLE');
  if (masterSheet.getLastRow() === 1) {
    masterSheet.appendRow(['MA-1', 'Article A', 'ART-001', 42, 'ACTIVE']);
    masterSheet.appendRow(['MA-2', 'Article B', 'ART-002', 36, 'ACTIVE']);
  }

  // Remove default "Sheet1" if it exists and we have our sheets
  const sheet1 = ss.getSheetByName('Sheet1');
  if (sheet1 && ss.getSheets().length > 1) {
    ss.deleteSheet(sheet1);
  }
}
