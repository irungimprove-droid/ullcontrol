/** WOMaster.gs
 * ============================================================
 * WOMASTER.gs — WO Master Data Management & Registration
 * ============================================================
 */

/**
 * Gets all WO Master data. Returns array of objects.
 */
function getWOMasterData(token) {
  securityCheck(token, null, ['ADMIN', 'OPERATOR', 'MONITORING']);
  
  let woList = getCache(CACHE_KEYS.WO_MASTER);
  if (!woList) {
    woList = [];
    const data = getSheetData(SHEET_NAMES.WO_MASTER);
    const C = COLS.WO_MASTER;
    
    for (let i = 0; i < data.length; i++) {
      woList.push({
        id: data[i][C.WO_ID],
        woNumber: data[i][C.WO_NUMBER],
        articleId: data[i][C.ARTICLE_ID],
        articleName: data[i][C.ARTICLE_NAME],
        articleNumber: data[i][C.ARTICLE_NUMBER],
        qtyPerULL: toNumber(data[i][C.QTY_PER_ULL]),
        targetBox: toNumber(data[i][C.TARGET_BOX]),
        targetULL: toNumber(data[i][C.TARGET_ULL]),
        actualBox: toNumber(data[i][C.ACTUAL_BOX]),
        actualULL: toNumber(data[i][C.ACTUAL_ULL]),
        status: data[i][C.STATUS],
        createdAt: data[i][C.CREATED_AT]
      });
    }
    // Set short cache to avoid stale data
    setCache(CACHE_KEYS.WO_MASTER, woList, 60); 
  }
  return woList;
}

/**
 * Returns WO list for the registration page.
 */
function getWOList(token) {
  const woList = getWOMasterData(token);
  // Filter out internal fields
  const safeList = woList.map(function(wo) {
    return {
      id: wo.id,
      woNumber: wo.woNumber,
      articleName: wo.articleName,
      articleNumber: wo.articleNumber,
      qtyPerULL: wo.qtyPerULL,
      targetBox: wo.targetBox,
      targetULL: wo.targetULL,
      actualBox: wo.actualBox,
      actualULL: wo.actualULL,
      status: wo.status,
      createdAt: wo.createdAt
    };
  });
  
  // Sort descending by created at
  safeList.sort(function(a, b) { return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() });
  
  return { success: true, data: safeList };
}

/**
 * Returns WO list available for Drag & Drop in Dashboard
 */
function getAvailableWOList(token) {
  const woList = getWOMasterData(token);
  // Filter out internal fields
  const safeList = woList.map(function(wo) {
    return {
      id: wo.id,
      woNumber: wo.woNumber,
      articleName: wo.articleName,
      articleNumber: wo.articleNumber,
      qtyPerULL: wo.qtyPerULL,
      targetBox: wo.targetBox,
      targetULL: wo.targetULL,
      actualBox: wo.actualBox,
      actualULL: wo.actualULL,
      status: wo.status,
      createdAt: wo.createdAt
    };
  });
  // Only return READY or PAUSED WOs
  const available = safeList.filter(function(wo) { return wo.status === 'READY' || wo.status === 'PAUSED' });
  available.sort(function(a, b) { return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() });
  return { success: true, data: available };
}

/**
 * Register a new WO
 */
function registerWO(token, requestId, input) {
  const user = securityCheck(token, requestId, ['ADMIN']);
  
  const woNumber = sanitize(input.woNumber);
  const articleName = sanitize(input.articleName);
  const targetBox = sanitizeNumber(input.targetBox, 1, 9999999);
  
  if (!woNumber) throw new Error('WO Number wajib diisi.');
  if (!articleName) throw new Error('Article Name wajib dipilih.');
  
  const articles = getMasterArticles();
  const selectedArticle = articles.find(a => a.ArticleName === articleName);
  if (!selectedArticle) throw new Error('Article tidak ditemukan di Master.');
  
  return withLock(function() {
    // Check duplicate WO
    const existing = getSheetData(SHEET_NAMES.WO_MASTER);
    const C = COLS.WO_MASTER;
    for (let i = 0; i < existing.length; i++) {
      if (String(existing[i][C.WO_NUMBER]).trim() === woNumber) {
        throw new Error('WO Number ' + woNumber + ' sudah terdaftar.');
      }
    }
    
    const qtyPerULL = selectedArticle.QtyPerULL;
    const targetULL = ceilDiv(targetBox, qtyPerULL);
    const now = getNow();
    const woId = generateId('WO');
    
    appendRow(SHEET_NAMES.WO_MASTER, [
      woId,
      woNumber,
      selectedArticle.ArticleNumber, // Use ArticleNumber as Article ID for now since we don't strictly use internal IDs
      selectedArticle.ArticleName,
      selectedArticle.ArticleNumber,
      qtyPerULL,
      targetBox,
      targetULL,
      0, // Actual Box
      0, // Actual ULL
      'READY',
      now, // Created At
      now, // Updated At
      user.userName, // Created By
      user.userName  // Updated By
    ]);
    
    markRequestProcessed(requestId);
    removeCache(CACHE_KEYS.WO_MASTER);
    incrementDataVersion();
    logAction(user, 'REGISTER_WO', 'Registered WO: ' + woNumber, requestId);
    
    return { success: true, version: getDataVersionInternal() };
  });
}

/**
 * Edit an existing WO
 */
function updateWO(token, requestId, woId, input) {
  const user = securityCheck(token, requestId, ['ADMIN']);
  
  const woNumber = sanitize(input.woNumber);
  const articleName = sanitize(input.articleName);
  const targetBox = sanitizeNumber(input.targetBox, 1, 9999999);
  
  if (!woNumber) throw new Error('WO Number wajib diisi.');
  
  const articles = getMasterArticles();
  const selectedArticle = articles.find(a => a.ArticleName === articleName);
  if (!selectedArticle) throw new Error('Article tidak ditemukan di Master.');
  
  return withLock(function() {
    const data = getSheetData(SHEET_NAMES.WO_MASTER);
    const C = COLS.WO_MASTER;
    
    let rowIndex = -1;
    let oldWoNumber = '';
    
    // Find WO and check duplicates
    for (let i = 0; i < data.length; i++) {
      if (data[i][C.WO_ID] === woId) {
        rowIndex = i;
        oldWoNumber = data[i][C.WO_NUMBER];
      } else if (String(data[i][C.WO_NUMBER]).trim() === woNumber) {
        throw new Error('WO Number ' + woNumber + ' sudah digunakan oleh WO lain.');
      }
    }
    
    if (rowIndex === -1) throw new Error('Data WO tidak ditemukan.');
    
    // Check if WO has production log
    const prodLogs = getSheetData(SHEET_NAMES.PRODUCTION_LOG);
    const hasProduction = prodLogs.some(log => log[COLS.PRODUCTION_LOG.WO_NUMBER] === oldWoNumber);
    
    // If it has production, we shouldn't allow changing the article to avoid breaking ULL calculations, 
    // but target box can be changed. Let's strictly prevent article change if it has production.
    if (hasProduction && articleName !== data[rowIndex][C.ARTICLE_NAME]) {
      throw new Error('Tidak dapat mengubah Article karena WO ini sudah memiliki data produksi berjalan.');
    }
    
    // If WO number changed, we technically need to update PRODUCTION_RUN, PRODUCTION_LOG, etc.
    // To keep it safe, if hasProduction is true, WO Number shouldn't change either.
    if (hasProduction && oldWoNumber !== woNumber) {
      throw new Error('Tidak dapat mengubah WO Number karena WO ini sudah memiliki data produksi.');
    }
    
    const qtyPerULL = selectedArticle.QtyPerULL;
    const targetULL = ceilDiv(targetBox, qtyPerULL);
    
    updateRow(SHEET_NAMES.WO_MASTER, rowIndex, {
      [C.WO_NUMBER]: woNumber,
      [C.ARTICLE_ID]: selectedArticle.ArticleNumber,
      [C.ARTICLE_NAME]: selectedArticle.ArticleName,
      [C.ARTICLE_NUMBER]: selectedArticle.ArticleNumber,
      [C.QTY_PER_ULL]: qtyPerULL,
      [C.TARGET_BOX]: targetBox,
      [C.TARGET_ULL]: targetULL,
      [C.UPDATED_AT]: getNow(),
      [C.UPDATED_BY]: user.userName
    });
    
    markRequestProcessed(requestId);
    removeCache(CACHE_KEYS.WO_MASTER);
    incrementDataVersion();
    logAction(user, 'UPDATE_WO', 'Updated WO: ' + woNumber, requestId);
    
    return { success: true, version: getDataVersionInternal() };
  });
}

/**
 * Delete a WO (Soft block if has production)
 */
function deleteWO(token, requestId, woId) {
  const user = securityCheck(token, requestId, ['ADMIN']);
  
  return withLock(function() {
    const data = getSheetData(SHEET_NAMES.WO_MASTER);
    const C = COLS.WO_MASTER;
    
    let rowIndex = -1;
    let woNumber = '';
    for (let i = 0; i < data.length; i++) {
      if (data[i][C.WO_ID] === woId) {
        rowIndex = i;
        woNumber = data[i][C.WO_NUMBER];
        break;
      }
    }
    
    if (rowIndex === -1) throw new Error('Data WO tidak ditemukan.');
    
    // Protect if has production
    const prodLogs = getSheetData(SHEET_NAMES.PRODUCTION_LOG);
    const hasProduction = prodLogs.some(log => log[COLS.PRODUCTION_LOG.WO_NUMBER] === woNumber);
    
    if (hasProduction) {
      throw new Error('WO tidak dapat dihapus karena sudah memiliki data produksi.');
    }
    
    const sheet = getSheet(SHEET_NAMES.WO_MASTER);
    // Delete row (rowIndex is 0-based data array index. Data starts at row 2 in sheet)
    sheet.deleteRow(rowIndex + 2);
    
    markRequestProcessed(requestId);
    removeCache(CACHE_KEYS.WO_MASTER);
    incrementDataVersion();
    logAction(user, 'DELETE_WO', 'Deleted WO: ' + woNumber, requestId);
    
    return { success: true, version: getDataVersionInternal() };
  });
}

/**
 * Search WO for Dashboard Admin
 */
function searchWO(token, woNumber) {
  securityCheck(token, null, ['ADMIN']);
  const woList = getWOMasterData(token);
  const wo = woList.find(w => w.woNumber.toUpperCase() === woNumber.toUpperCase());
  
  if (!wo) {
    return { success: false, message: 'WO belum terdaftar di sistem. Silakan registrasikan WO terlebih dahulu.' };
  }
  
  return { success: true, data: wo };
}

/**
 * Migration Script: Extracts unique WOs from PRODUCTION_RUN to WO_MASTER
 */
function migrateToWOMaster() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.alert('Migrasi Data ke WO_MASTER', 
    'Fungsi ini akan memindahkan WO existing dari PRODUCTION_RUN ke WO_MASTER dan mengaitkannya.\n\nLanjutkan?', 
    ui.ButtonSet.YES_NO);
    
  if (response !== ui.Button.YES) return;
  
  const runs = getSheetData(SHEET_NAMES.PRODUCTION_RUN);
  const RC = COLS.PRODUCTION_RUN;
  
  const woMasterMap = {}; // Key: WO_NUMBER
  const woMasterRows = [];
  const now = getNow();
  
  // 1. Identifikasi unik WO
  for (let i = 0; i < runs.length; i++) {
    const woNum = String(runs[i][RC.WO_NUMBER]).trim();
    if (!woNum) continue;
    
    if (!woMasterMap[woNum]) {
      const targetBox = toNumber(runs[i][RC.TARGET_BOX]);
      const qtyPerULL = toNumber(runs[i][RC.QTY_PER_ULL]);
      const targetULL = toNumber(runs[i][RC.ESTIMATED_ULL]); // Use existing estimated
      const startedAt = runs[i][RC.STARTED_AT] || now;
      const startedBy = runs[i][RC.STARTED_BY] || 'System';
      
      const woId = generateId('WO');
      woMasterMap[woNum] = {
        id: woId,
        woNumber: woNum,
        articleName: runs[i][RC.ARTICLE_NAME],
        articleNumber: runs[i][RC.ARTICLE_NUMBER],
        qtyPerULL: qtyPerULL,
        targetBox: targetBox,
        targetULL: targetULL,
        actualBox: 0,
        actualULL: 0,
        status: runs[i][RC.STATUS] === 'RUNNING' ? 'RUNNING' : 'READY',
        createdAt: startedAt,
        createdBy: startedBy
      };
    } else {
      // If there's a RUNNING instance, prioritize RUNNING status
      if (runs[i][RC.STATUS] === 'RUNNING') {
        woMasterMap[woNum].status = 'RUNNING';
      }
    }
  }
  
  // 2. Hitung Actuals
  const logs = getSheetData(SHEET_NAMES.PRODUCTION_LOG);
  const LC = COLS.PRODUCTION_LOG;
  for (let j = 0; j < logs.length; j++) {
    const woNum = String(logs[j][LC.WO_NUMBER]).trim();
    if (woMasterMap[woNum]) {
      woMasterMap[woNum].actualBox += toNumber(logs[j][LC.QTY]);
      woMasterMap[woNum].actualULL += 1;
    }
  }
  
  // (Removed CORRECTION_LOG subtraction because rows in PRODUCTION_LOG are already deleted during correction)
  
  // 3. Build insert array for WO_MASTER
  for (const key in woMasterMap) {
    const w = woMasterMap[key];
    // Jika bukan RUNNING tapi actual sudah terisi, anggap COMPLETED atau PAUSED
    if (w.status !== 'RUNNING') {
      if (w.actualBox >= w.targetBox && w.targetBox > 0) {
        w.status = 'COMPLETED';
      } else if (w.actualBox > 0) {
        w.status = 'PAUSED';
      }
    }
    
    woMasterRows.push([
      w.id,
      w.woNumber,
      w.articleNumber, // Using ArticleNumber as ID
      w.articleName,
      w.articleNumber,
      w.qtyPerULL,
      w.targetBox,
      w.targetULL,
      w.actualBox,
      w.actualULL,
      w.status,
      w.createdAt,
      now,
      w.createdBy,
      'System Migration'
    ]);
  }
  
  // 4. Insert into WO_MASTER
  if (woMasterRows.length > 0) {
    appendRows(SHEET_NAMES.WO_MASTER, woMasterRows);
  }
  
  // 5. Update PRODUCTION_RUN with WO_ID
  const prodSheet = getSheet(SHEET_NAMES.PRODUCTION_RUN);
  // Column WO_ID is index 13 -> Column 14 (N)
  for (let i = 0; i < runs.length; i++) {
    const woNum = String(runs[i][RC.WO_NUMBER]).trim();
    if (woMasterMap[woNum]) {
      // Row is i + 2
      prodSheet.getRange(i + 2, 14).setValue(woMasterMap[woNum].id);
    }
  }
  
  removeCache(CACHE_KEYS.WO_MASTER);
  ui.alert('Sukses', `Berhasil memigrasi ${woMasterRows.length} WO ke WO_MASTER.`, ui.ButtonSet.OK);
}

/**
 * Internal function to recalculate and sync WO actuals
 * Called by completeWO or endShift to keep WO_MASTER updated
 */
function syncWOActuals(woNumber, forceEvaluateStatus = false) {
  const data = getSheetData(SHEET_NAMES.WO_MASTER);
  const C = COLS.WO_MASTER;
  
  let rowIndex = -1;
  let targetBox = 0;
  for (let i = 0; i < data.length; i++) {
    if (String(data[i][C.WO_NUMBER]).trim() === woNumber) {
      rowIndex = i;
      targetBox = toNumber(data[i][C.TARGET_BOX]);
      break;
    }
  }
  
  if (rowIndex === -1) return;
  
  // Calculate
  let actualBox = 0;
  let actualULL = 0;
  
  const logs = getSheetData(SHEET_NAMES.PRODUCTION_LOG);
  const LC = COLS.PRODUCTION_LOG;
  for (let j = 0; j < logs.length; j++) {
    if (String(logs[j][LC.WO_NUMBER]).trim() === woNumber) {
      actualBox += toNumber(logs[j][LC.QTY]);
      actualULL += 1;
    }
  }
  
  try {
    const archiveLogs = getSheetData('ARCHIVE_LOG');
    for (let k = 0; k < archiveLogs.length; k++) {
      if (String(archiveLogs[k][LC.WO_NUMBER]).trim() === woNumber) {
        actualBox += toNumber(archiveLogs[k][LC.QTY]);
        actualULL += 1;
      }
    }
  } catch (e) {
    // ARCHIVE_LOG might not exist yet
  }
  
  // (Removed CORRECTION_LOG subtraction because rows in PRODUCTION_LOG are already deleted during correction)
  
  // Check completion
  let newStatus = data[rowIndex][C.STATUS];
  if (forceEvaluateStatus || (newStatus !== 'RUNNING' && newStatus !== 'READY')) {
    if (actualBox >= targetBox && targetBox > 0) {
      newStatus = 'COMPLETED';
    } else if (actualBox > 0) {
      newStatus = 'PAUSED';
    } else {
      newStatus = 'READY';
    }
  }
  
  updateRow(SHEET_NAMES.WO_MASTER, rowIndex, {
    [C.ACTUAL_BOX]: actualBox,
    [C.ACTUAL_ULL]: actualULL,
    [C.STATUS]: newStatus,
    [C.UPDATED_AT]: getNow(),
    [C.UPDATED_BY]: 'System Sync'
  });
  
  removeCache(CACHE_KEYS.WO_MASTER);
}
