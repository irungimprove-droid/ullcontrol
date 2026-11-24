/** ULLControl.gs
 * ============================================================
 * ULLCONTROL.gs â€” Process, Add, Reprocess ULL
 * ============================================================
 */

/**
 * Returns the active production and its ULL control history for the Operator UI.
 */
function getULLControlData(token) {
  securityCheck(token, null, ['OPERATOR']);

  const running = getActiveProduction();
  if (!running) {
    return { success: true, production: null, history: [] };
  }

  const logs = getSheetData(SHEET_NAMES.ULL_CONTROL_LOG);
  const C = COLS.ULL_CONTROL_LOG;
  const history = [];

  for (let i = 0; i < logs.length; i++) {
    if (String(logs[i][C.RUNNING_ID]) === String(running.id)) {
      history.push({
        Type: logs[i][C.TYPE],
        Qty: toNumber(logs[i][C.QTY]),
        CreatedAt: String(logs[i][C.CREATED_AT])
      });
    }
  }

  history.sort(function (a, b) {
    return new Date(b.CreatedAt).getTime() - new Date(a.CreatedAt).getTime();
  });

  return {
    success: true,
    production: {
      WONumber: running.woNumber,
      ArticleName: running.articleName,
      ArticleNumber: running.articleNumber,
      TargetBox: running.targetBox,
      TotalQtyBox: running.totalQtyBox,
      TotalQtyULL: running.totalQtyULL,
      EstimatedULL: running.estimatedULL,
      StockULL: running.stockULL,
      Status: running.status,
      Week: getWeekNumber(getNow())
    },
    history: history
  };
}

function processULL(token, requestId, data) {
  const user = securityCheck(token, requestId, ['OPERATOR']);
  const qtyULL = sanitizeNumber(data.qty, 1, parseInt(getConfigValue('MAX_ULL_PER_PROCESS', 99), 10));

  return withLock(function () {
    const running = getActiveProduction();
    if (!running) throw new Error('Tidak ada produksi yang sedang berjalan (RUNNING).');

    if (running.stockULL < qtyULL) {
      throw new Error('Stock ULL tidak mencukupi. Stock: ' + running.stockULL + ', Diminta: ' + qtyULL);
    }

    const now = getNow();
    const week = getWeekNumber(now);
    const period = getHourPeriod(now);

    const newRows = [];
    for (let i = 0; i < qtyULL; i++) {
      newRows.push([
        generateId('PL'),
        running.id,
        running.woNumber,
        running.articleName,
        running.articleNumber,
        running.qtyPerULL,
        running.qtyPerULL, // 1 ULL = QtyPerULL Box
        week,
        user.userId,
        user.userName,
        now,
        period,
        requestId
      ]);
    }

    appendRows(SHEET_NAMES.PRODUCTION_LOG, newRows);

    const addedBox = qtyULL * running.qtyPerULL;
    const newTotalULL = running.totalQtyULL + qtyULL;
    const newTotalBox = running.totalQtyBox + addedBox;
    const newStock = running.stockULL - qtyULL;

    updateRow(SHEET_NAMES.PRODUCTION_RUN, running.rowIndex, {
      [COLS.PRODUCTION_RUN.TOTAL_QTY_ULL]: newTotalULL,
      [COLS.PRODUCTION_RUN.TOTAL_QTY_BOX]: newTotalBox,
      [COLS.PRODUCTION_RUN.STOCK_ULL]: newStock
    });

    // Update summary
    running.totalQtyULL = newTotalULL;
    running.totalQtyBox = newTotalBox;
    upsertHistorySummary(running, running.status, now);

    // Sync to WO_MASTER
    syncWOActuals(running.woNumber);

    markRequestProcessed(requestId);
    incrementDataVersion();
    logAction(user, 'PROCESS_ULL', 'Processed ' + qtyULL + ' ULL (' + addedBox + ' Box)', requestId);

    return { success: true, version: getDataVersionInternal() };
  });
}

function addULL(token, requestId, data) {
  const user = securityCheck(token, requestId, ['OPERATOR']);
  const qtyULL = sanitizeNumber(data.qty, 1, parseInt(getConfigValue('MAX_ULL_CONTROL_QTY', 999), 10));

  return withLock(function () {
    const running = getActiveProduction();
    if (!running) throw new Error('Tidak ada produksi yang sedang berjalan.');

    const now = getNow();
    const newStock = running.stockULL + qtyULL;

    appendRow(SHEET_NAMES.ULL_CONTROL_LOG, [
      generateId('UCL'),
      running.id,
      'ADD',
      qtyULL,
      user.userId,
      user.userName,
      now,
      requestId
    ]);

    updateRow(SHEET_NAMES.PRODUCTION_RUN, running.rowIndex, {
      [COLS.PRODUCTION_RUN.STOCK_ULL]: newStock
    });

    markRequestProcessed(requestId);
    incrementDataVersion();
    logAction(user, 'ADD_ULL', '+' + qtyULL, requestId);

    return { success: true, version: getDataVersionInternal() };
  });
}

function reprocessULL(token, requestId, data) {
  const user = securityCheck(token, requestId, ['OPERATOR']);
  const qtyULL = sanitizeNumber(data.qty, 1, parseInt(getConfigValue('MAX_ULL_CONTROL_QTY', 999), 10));

  return withLock(function () {
    const running = getActiveProduction();
    if (!running) throw new Error('Tidak ada produksi yang sedang berjalan.');

    if (running.stockULL < qtyULL) {
      throw new Error('Stock ULL tidak mencukupi untuk direprocess.');
    }

    const now = getNow();
    const newStock = running.stockULL - qtyULL;

    appendRow(SHEET_NAMES.ULL_CONTROL_LOG, [
      generateId('UCL'),
      running.id,
      'REPROCESS',
      qtyULL,
      user.userId,
      user.userName,
      now,
      requestId
    ]);

    updateRow(SHEET_NAMES.PRODUCTION_RUN, running.rowIndex, {
      [COLS.PRODUCTION_RUN.STOCK_ULL]: newStock
    });

    markRequestProcessed(requestId);
    incrementDataVersion();
    logAction(user, 'REPROCESS_ULL', '-' + qtyULL, requestId);

    return { success: true, version: getDataVersionInternal() };
  });
}

function debugULLControlLog() {
  const sheet = getSpreadsheet().getSheetByName('ULL_CONTROL_LOG');
  if (!sheet) return 'NO SHEET';
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return 'EMPTY SHEET';
  return JSON.stringify(data[data.length - 1]);
}


