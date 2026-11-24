/** Production.gs
 * ============================================================
 * PRODUCTION.gs — Start Production & Current State
 * ============================================================
 */

/**
 * Gets the currently RUNNING production (if any).
 * Reads strictly from PRODUCTION_RUN, returns null if none is running.
 */
function getActiveProduction() {
  const data = getSheetData(SHEET_NAMES.PRODUCTION_RUN);
  const C = COLS.PRODUCTION_RUN;

  // Search backward to get latest if duplicates exist, though shouldn't
  for (let i = data.length - 1; i >= 0; i--) {
    if (data[i][C.STATUS] === 'RUNNING') {

      // Determine if it's Lanjutan
      const currentWoNumber = data[i][C.WO_NUMBER];
      let isLanjutan = false;
      for (let j = 0; j < i; j++) {
        if (data[j][C.WO_NUMBER] === currentWoNumber) {
          isLanjutan = true;
          break;
        }
      }

      return {
        rowIndex: i,
        id: data[i][C.ID],
        woNumber: currentWoNumber,
        articleName: data[i][C.ARTICLE_NAME],
        articleNumber: data[i][C.ARTICLE_NUMBER],
        qtyPerULL: toNumber(data[i][C.QTY_PER_ULL]),
        targetBox: toNumber(data[i][C.TARGET_BOX]),
        estimatedULL: toNumber(data[i][C.ESTIMATED_ULL]),
        totalQtyBox: toNumber(data[i][C.TOTAL_QTY_BOX]),
        totalQtyULL: toNumber(data[i][C.TOTAL_QTY_ULL]),
        stockULL: toNumber(data[i][C.STOCK_ULL]),
        status: data[i][C.STATUS],
        startedBy: data[i][C.STARTED_BY],
        startedAt: data[i][C.STARTED_AT],
        isLanjutan: isLanjutan
      };
    }
  }
  return null;
}

/**
 * Admin Starts a new Production from an existing WO
 */
function startProduction(token, requestId, input) {
  const user = securityCheck(token, requestId, ['ADMIN']);

  const woId = String((input && input.woId) || '').trim();
  if (!woId) throw new Error('WO ID tidak valid.');

  return withLock(function () {
    // 1. Reconcile ALL existing ghost RUNNING before starting a new one
    reconcileGhostProductions(requestId, woId);

    const existing = getActiveProduction();
    if (existing) {
      throw new Error('Masih ada produksi yang sedang berjalan (WO: ' + existing.woNumber + '). Selesaikan terlebih dahulu.');
    }

    const woMasterData = getSheetData(SHEET_NAMES.WO_MASTER);
    const WC = COLS.WO_MASTER;
    let woIndex = -1;
    let selectedWO = null;

    for (let i = 0; i < woMasterData.length; i++) {
      if (String(woMasterData[i][WC.WO_ID]) === woId) {
        woIndex = i;
        selectedWO = {
          woNumber: woMasterData[i][WC.WO_NUMBER],
          articleName: woMasterData[i][WC.ARTICLE_NAME],
          articleNumber: woMasterData[i][WC.ARTICLE_NUMBER],
          qtyPerULL: toNumber(woMasterData[i][WC.QTY_PER_ULL]),
          targetBox: toNumber(woMasterData[i][WC.TARGET_BOX]),
          actualBox: toNumber(woMasterData[i][WC.ACTUAL_BOX]),  // For Lanjutan calculation
          targetULL: toNumber(woMasterData[i][WC.TARGET_ULL]),
          status: String(woMasterData[i][WC.STATUS] || '').trim().toUpperCase()
        };
        break;
      }
    }

    if (!selectedWO) throw new Error('WO tidak ditemukan di sistem.');
    if (selectedWO.status !== 'READY' && selectedWO.status !== 'PAUSED') {
      throw new Error('WO belum siap untuk dimulai. Status saat ini: ' + selectedWO.status + '.');
    }

    const now = getNow();
    const id = generateId('RUN');

    // Update WO_MASTER status to RUNNING
    updateRow(SHEET_NAMES.WO_MASTER, woIndex, {
      [WC.STATUS]: 'RUNNING',
      [WC.UPDATED_AT]: now,
      [WC.UPDATED_BY]: user.userName
    });

    // Calculate remaining targets for Lanjutan WO
    // If WO was previously run (actualBox > 0), start from remaining target
    let remainingBox = selectedWO.targetBox - selectedWO.actualBox;
    if (remainingBox < 0) remainingBox = 0;

    let remainingULL = 0;
    if (selectedWO.qtyPerULL > 0) {
      remainingULL = Math.ceil(remainingBox / selectedWO.qtyPerULL);
    }

    // Create new RUN (target for this session = remaining target)
    appendRow(SHEET_NAMES.PRODUCTION_RUN, [
      id,
      selectedWO.woNumber,
      selectedWO.articleName,
      selectedWO.articleNumber,
      selectedWO.qtyPerULL,
      remainingBox,  // TargetBox for this session = sisa target
      remainingULL,  // EstimatedULL for this session = sisa ULL
      0, // TotalQtyBox (starts at 0 for this session)
      0, // TotalQtyULL
      0, // StockULL
      'RUNNING',
      user.userName,
      now,
      woId
    ]);

    // Also push a placeholder to HISTORY_SUMMARY so it shows on Dashboards
    upsertHistorySummary({
      id: id, woNumber: selectedWO.woNumber, articleName: selectedWO.articleName,
      articleNumber: selectedWO.articleNumber, qtyPerULL: selectedWO.qtyPerULL,
      targetBox: remainingBox, totalQtyULL: 0, totalQtyBox: 0, status: 'RUNNING'
    }, 'RUNNING', now);

    markRequestProcessed(requestId);
    removeCache(CACHE_KEYS.WO_MASTER);
    incrementDataVersion();
    logAction(user, 'START_PRODUCTION', 'WO: ' + selectedWO.woNumber, requestId);

    return { success: true, version: getDataVersionInternal() };
  });
}

function getArticlesList(token) {
  securityCheck(token, null, ['ADMIN']);
  return { success: true, data: getMasterArticles() };
}

/**
 * Ensures there is only ONE active RUNNING production.
 * Closes ghost RUNNING productions across the system safely.
 * If newWoId is provided, it acts as a gatekeeper for startProduction and closes ALL runs, 
 * UNLESS the new WO is already running, which will throw an error to prevent duplicate starts.
 */
function reconcileGhostProductions(requestId, newWoId = null) {
  const data = getSheetData(SHEET_NAMES.PRODUCTION_RUN);
  const C = COLS.PRODUCTION_RUN;
  let runningIndexes = [];

  for (let i = 0; i < data.length; i++) {
    if (data[i][C.STATUS] === 'RUNNING') {
      runningIndexes.push(i);
    }
  }

  if (runningIndexes.length === 0) return;

  let keepIndex = -1;
  if (!newWoId) {
    // End shift context: keep the LATEST run as the active one, kill all older ones
    keepIndex = runningIndexes[runningIndexes.length - 1];
  } else {
    // Start production context: kill ALL runs to make way for the new one.
    // BUT check if the exact same WO is already running. If so, throw error to prevent duplicate starts.
    for (let i = 0; i < runningIndexes.length; i++) {
      if (String(data[runningIndexes[i]][C.WO_ID]) === String(newWoId)) {
        throw new Error('WO ' + data[runningIndexes[i]][C.WO_NUMBER] + ' sudah berstatus RUNNING!');
      }
    }
  }

  const now = getNow();
  for (let i = 0; i < runningIndexes.length; i++) {
    const idx = runningIndexes[i];
    if (idx === keepIndex) continue;

    const oldWoNumber = data[idx][C.WO_NUMBER];

    // Auto end shift ghost
    updateRow(SHEET_NAMES.PRODUCTION_RUN, idx, {
      [C.STATUS]: 'AUTO_END_SHIFT'
    });

    const oldStartedAt = new Date(data[idx][C.STARTED_AT]);
    const oldRunObj = {
      woNumber: oldWoNumber,
      articleName: data[idx][C.ARTICLE_NAME],
      articleNumber: data[idx][C.ARTICLE_NUMBER],
      qtyPerULL: toNumber(data[idx][C.QTY_PER_ULL]),
      targetBox: toNumber(data[idx][C.TARGET_BOX]),
      totalQtyBox: toNumber(data[idx][C.TOTAL_QTY_BOX]),
      totalQtyULL: toNumber(data[idx][C.TOTAL_QTY_ULL])
    };

    upsertHistorySummary(oldRunObj, 'AUTO_END_SHIFT', oldStartedAt);
    syncWOActuals(oldWoNumber, true);

    appendRow(SHEET_NAMES.AUDIT_LOG, [
      generateId('AL'), now, 'SYSTEM', 'SYSTEM', 'SYSTEM', 'AUTO_RECONCILE',
      'Menutup otomatis WO: ' + oldWoNumber + ' (Ghost RUNNING)', requestId || 'AUTO'
    ]);
  }
}
