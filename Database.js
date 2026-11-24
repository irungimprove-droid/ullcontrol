/** Database.gs
 * ============================================================
 * DATABASE.gs — Data Access Layer & Config Management
 * ============================================================
 */

const SPREADSHEET_ID = ''; // Set by Setup.gs or manually

const SHEET_NAMES = {
  CONFIG: 'CONFIG',
  USERS: 'USERS',
  MASTER_ARTICLE: 'MASTER_ARTICLE',
  PRODUCTION_RUN: 'PRODUCTION_RUN',
  PRODUCTION_LOG: 'PRODUCTION_LOG',
  CORRECTION_LOG: 'CORRECTION_LOG',
  ULL_CONTROL_LOG: 'ULL_CONTROL_LOG',
  STATUS_LOG: 'STATUS_LOG',
  AUDIT_LOG: 'AUDIT_LOG',
  AUTH_LOG: 'AUTH_LOG',
  HISTORY_SUMMARY: 'HISTORY_SUMMARY',
  WO_MASTER: 'WO_MASTER'
};

// Column indices (0-based) for consistency
const COLS = {
  CONFIG: { KEY: 0, VALUE: 1, DESCRIPTION: 2 },
  USERS: { ID: 0, EMAIL: 1, PASSWORD_HASH: 2, SALT: 3, NAME: 4, ROLE: 5, STATUS: 6, CREATED_AT: 7 },
  MASTER_ARTICLE: { ID: 0, ARTICLE_NAME: 1, ARTICLE_NUMBER: 2, QTY_PER_ULL: 3, STATUS: 4 },
  WO_MASTER: { WO_ID: 0, WO_NUMBER: 1, ARTICLE_ID: 2, ARTICLE_NAME: 3, ARTICLE_NUMBER: 4, QTY_PER_ULL: 5, TARGET_BOX: 6, TARGET_ULL: 7, ACTUAL_BOX: 8, ACTUAL_ULL: 9, STATUS: 10, CREATED_AT: 11, UPDATED_AT: 12, CREATED_BY: 13, UPDATED_BY: 14 },
  PRODUCTION_RUN: { ID: 0, WO_NUMBER: 1, ARTICLE_NAME: 2, ARTICLE_NUMBER: 3, QTY_PER_ULL: 4, TARGET_BOX: 5, ESTIMATED_ULL: 6, TOTAL_QTY_BOX: 7, TOTAL_QTY_ULL: 8, STOCK_ULL: 9, STATUS: 10, STARTED_BY: 11, STARTED_AT: 12, WO_ID: 13 },
  PRODUCTION_LOG: { ID: 0, RUNNING_ID: 1, WO_NUMBER: 2, ARTICLE_NAME: 3, ARTICLE_NUMBER: 4, QTY_PER_ULL: 5, QTY: 6, ULL_WEEK: 7, OPERATOR_ID: 8, OPERATOR_NAME: 9, PROCESSED_AT: 10, PERIOD: 11, REQUEST_ID: 12 },
  CORRECTION_LOG: { ID: 0, RUNNING_ID: 1, ORIGINAL_LOG_ID: 2, WO_NUMBER: 3, QTY_ULL: 4, QTY_BOX: 5, REASON: 6, CREATED_BY: 7, CREATED_AT: 8, REQUEST_ID: 9 },
  ULL_CONTROL_LOG: { ID: 0, RUNNING_ID: 1, TYPE: 2, QTY: 3, OPERATOR_ID: 4, OPERATOR_NAME: 5, CREATED_AT: 6, REQUEST_ID: 7 },
  STATUS_LOG: { ID: 0, RUNNING_ID: 1, WO_NUMBER: 2, ARTICLE_NAME: 3, ACTION: 4, OPERATOR_ID: 5, OPERATOR_NAME: 6, CREATED_AT: 7, REQUEST_ID: 8 },
  AUDIT_LOG: { ID: 0, TIMESTAMP: 1, USER_ID: 2, USER_NAME: 3, ROLE: 4, ACTION: 5, DETAILS: 6, REQUEST_ID: 7 },
  AUTH_LOG:  { ID: 0, TIMESTAMP: 1, USER_ID: 2, USER_NAME: 3, ROLE: 4, ACTION: 5, DETAILS: 6, REQUEST_ID: 7 },
  HISTORY_SUMMARY: { ID: 0, DATE: 1, WEEK: 2, WO_NUMBER: 3, ARTICLE_NAME: 4, ARTICLE_NUMBER: 5, QTY_PER_ULL: 6, TARGET_QTY_BOX: 7, ACTUAL_QTY_BOX: 8, TOTAL_ULL: 9, VARIANCE: 10, ACHIEVEMENT: 11, STATUS: 12 }
};

// ── Spreadsheet Helpers ─────────────────────────────────────

function getSpreadsheet() {
  // If SPREADSHEET_ID is empty, try to get active spreadsheet (if bounded)
  if (SPREADSHEET_ID) {
    return SpreadsheetApp.openById(SPREADSHEET_ID);
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

function getSheet(sheetName) {
  const ss = getSpreadsheet();
  return ss.getSheetByName(sheetName);
}

function getSheetData(sheetName) {
  const sheet = getSheet(sheetName);
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) return []; // Empty or only headers
  
  // Return values excluding header
  return sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
}

function appendRow(sheetName, rowData) {
  const sheet = getSheet(sheetName);
  if (sheet) {
    sheet.appendRow(rowData);
    SpreadsheetApp.flush();
  }
}

function appendRows(sheetName, rowsData) {
  if (!rowsData || rowsData.length === 0) return;
  const sheet = getSheet(sheetName);
  if (sheet) {
    const startRow = sheet.getLastRow() + 1;
    sheet.getRange(startRow, 1, rowsData.length, rowsData[0].length).setValues(rowsData);
    SpreadsheetApp.flush();
  }
}

function updateRow(sheetName, rowIndexZeroBased, updatesMap) {
  const sheet = getSheet(sheetName);
  if (!sheet) return;
  
  const lastRow = sheet.getLastRow();
  const actualRow = rowIndexZeroBased + 2; // +1 for 1-based, +1 for header
  if (actualRow < 2 || (lastRow > 0 && actualRow > lastRow + 1)) {
    throw new Error('updateRow: Row out of bounds [' + actualRow + ']. Sheet: ' + sheetName);
  }
  
  const keys = Object.keys(updatesMap);
  
  for (let i = 0; i < keys.length; i++) {
    const colIndex = parseInt(keys[i], 10);
    sheet.getRange(actualRow, colIndex + 1).setValue(updatesMap[keys[i]]);
  }
  SpreadsheetApp.flush();
}

// ── Config Management ───────────────────────────────────────

/**
 * Gets all config from cache or DB
 */
function getConfig() {
  let config = getCache(CACHE_KEYS.CONFIG);
  if (!config) {
    config = {};
    const data = getSheetData(SHEET_NAMES.CONFIG);
    for (let i = 0; i < data.length; i++) {
      if (data[i][0]) {
        config[String(data[i][0])] = data[i][1];
      }
    }
    setCache(CACHE_KEYS.CONFIG, config, CACHE_TTL.CONFIG);
  }
  return config;
}

function getConfigValue(key, defaultValue) {
  const config = getConfig();
  if (config.hasOwnProperty(key)) {
    return config[key];
  }
  return defaultValue;
}

// ── Master Article ──────────────────────────────────────────

function getMasterArticles() {
  let articles = getCache(CACHE_KEYS.MASTER_ARTICLE);
  if (!articles) {
    articles = [];
    const data = getSheetData(SHEET_NAMES.MASTER_ARTICLE);
    const C = COLS.MASTER_ARTICLE;
    for (let i = 0; i < data.length; i++) {
      if (String(data[i][C.STATUS]).toUpperCase() === 'ACTIVE') {
        articles.push({
          ArticleName: data[i][C.ARTICLE_NAME],
          ArticleNumber: data[i][C.ARTICLE_NUMBER],
          QtyPerULL: toNumber(data[i][C.QTY_PER_ULL])
        });
      }
    }
    setCache(CACHE_KEYS.MASTER_ARTICLE, articles, CACHE_TTL.MASTER_ARTICLE);
  }
  return articles;
}

// ── Locking ─────────────────────────────────────────────────

function withLock(callback) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000); // 30 seconds wait
  } catch (e) {
    throw new Error('Sistem sedang sibuk memproses antrean lain. Silakan coba lagi.');
  }
  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}
