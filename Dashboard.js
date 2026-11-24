/** Dashboard.gs
 * ============================================================
 * DASHBOARD.gs — Lightweight Current State fetching
 * ============================================================
 */

function getDashboardData(token) {
  // Ultra fast dashboard data fetcher. No heavy history/log reading.
  const user = securityCheck(token, null, ['ADMIN', 'OPERATOR', 'MONITORING']);
  const running = getActiveProduction();
  const now = getNow();

  const result = {
    date: formatDate(now),
    time: formatTimeShort(now),
    week: getWeekNumber(now),
    production: null,
    kpi: {
      TotalTargetBox: 0,
      EstimasiTargetULL: 0,
      TotalQtyBox: 0,
      TotalQtyULL: 0,
      Status: 'OFF'
    },
    version: getDataVersionInternal()
  };

  if (running) {
    let globalActualBox = running.totalQtyBox;
    let globalActualULL = running.totalQtyULL;
    let globalTargetBox = running.targetBox;
    let globalTargetULL = running.estimatedULL;

    const woMasterData = getSheetData(SHEET_NAMES.WO_MASTER);
    const WC = COLS.WO_MASTER;
    for (let i = 0; i < woMasterData.length; i++) {
      if (String(woMasterData[i][WC.WO_NUMBER]).trim() === running.woNumber) {
        globalActualBox = toNumber(woMasterData[i][WC.ACTUAL_BOX]);
        globalActualULL = toNumber(woMasterData[i][WC.ACTUAL_ULL]);
        globalTargetBox = toNumber(woMasterData[i][WC.TARGET_BOX]);
        globalTargetULL = toNumber(woMasterData[i][WC.TARGET_ULL]);
        break;
      }
    }

    result.production = {
      WONumber: running.woNumber,
      ArticleName: running.articleName,
      ArticleNumber: running.articleNumber,
      QtyPerULL: running.qtyPerULL,
      TargetBox: globalTargetBox,
      TotalQtyBox: globalActualBox,
      TotalQtyULL: globalActualULL,
      EstimatedULL: globalTargetULL,
      StockULL: running.stockULL,
      Status: running.status,
      IsLanjutan: running.isLanjutan,
      // Session-specific values: hanya produksi yang dilakukan pada run saat ini.
      // TotalQtyBox pada PRODUCTION_RUN dimulai dari 0 setiap Start Production.
      // Digunakan progress bar agar tidak membawa akumulasi sesi sebelumnya.
      SessionTargetBox: running.targetBox,
      SessionEstimatedULL: running.estimatedULL,
      SessionTotalQtyBox: running.totalQtyBox,
      SessionTotalQtyULL: running.totalQtyULL
    };

    result.kpi = {
      TotalTargetBox: running.targetBox,      // Session target (sisa target sesi ini)
      EstimasiTargetULL: running.estimatedULL, // Session estimated ULL
      TotalQtyBox: running.totalQtyBox,        // Session actual (dimulai dari 0)
      TotalQtyULL: running.totalQtyULL,        // Session actual ULL
      Status: running.status
    };
  }

  return { success: true, data: result };
}

function getOperatorDashboard(token) {
  // Similar to getDashboardData but specifically tailored if Operator needs extra small details
  return getDashboardData(token);
}

/**
 * Returns data specifically for the Operator Dashboard.
 * Includes production info + hourly/daily stats needed by DashboardOperator.html
 */
function getRegularProcessData(token) {
  const user = securityCheck(token, null, ['OPERATOR']);
  const running = getActiveProduction();
  const now = getNow();

  const result = {
    production: null,
    doneProcessHour: 0,
    todayQtyBox: 0,
    qtyHour: 0
  };

  if (running) {
    let globalActualBox = running.totalQtyBox;
    let globalActualULL = running.totalQtyULL;
    let globalTargetBox = running.targetBox;
    let globalTargetULL = running.estimatedULL;

    const woMasterData = getSheetData(SHEET_NAMES.WO_MASTER);
    const WC = COLS.WO_MASTER;
    for (let i = 0; i < woMasterData.length; i++) {
      if (String(woMasterData[i][WC.WO_NUMBER]).trim() === running.woNumber) {
        globalActualBox = toNumber(woMasterData[i][WC.ACTUAL_BOX]);
        globalActualULL = toNumber(woMasterData[i][WC.ACTUAL_ULL]);
        globalTargetBox = toNumber(woMasterData[i][WC.TARGET_BOX]);
        globalTargetULL = toNumber(woMasterData[i][WC.TARGET_ULL]);
        break;
      }
    }

    result.production = {
      WONumber: running.woNumber,
      ArticleName: running.articleName,
      ArticleNumber: running.articleNumber,
      QtyPerULL: running.qtyPerULL,
      TargetBox: globalTargetBox,
      TotalQtyBox: globalActualBox,
      TotalQtyULL: globalActualULL,
      EstimatedULL: globalTargetULL,
      StockULL: running.stockULL,
      Status: running.status,
      IsLanjutan: running.isLanjutan,
      // Session-specific data (dari PRODUCTION_RUN row yang sedang RUNNING):
      // Digunakan Operator agar counter sesi baru selalu dimulai dari 0,
      // terpisah dari data historis kumulatif WO_MASTER (globalActualBox)
      SessionTargetBox: running.targetBox,
      SessionEstimatedULL: running.estimatedULL,
      SessionTotalQtyBox: running.totalQtyBox,
      SessionTotalQtyULL: running.totalQtyULL
    };

    // Calculate hourly and daily stats from PRODUCTION_LOG
    const logs = getSheetData(SHEET_NAMES.PRODUCTION_LOG);
    const C = COLS.PRODUCTION_LOG;
    const todayStr = formatDateForSheet(now);
    const currentPeriod = getHourPeriod(now);

    let doneProcessHour = 0;
    let todayQtyBox = 0;

    for (let i = 0; i < logs.length; i++) {
      // Only count logs for the current production run
      if (logs[i][C.RUNNING_ID] !== running.id) continue;

      const logDateStr = formatDateForSheet(logs[i][C.PROCESSED_AT]);

      if (logDateStr === todayStr) {
        todayQtyBox += toNumber(logs[i][C.QTY]);

        if (logs[i][C.PERIOD] === currentPeriod) {
          doneProcessHour++;
        }
      }
    }

    // (Removed CORRECTION_LOG subtraction because rows in PRODUCTION_LOG are already deleted during correction)

    if (todayQtyBox < 0) todayQtyBox = 0;
    if (doneProcessHour < 0) doneProcessHour = 0;

    result.doneProcessHour = doneProcessHour;
    result.todayQtyBox = todayQtyBox;
    result.qtyHour = doneProcessHour * running.qtyPerULL;
  }

  return result;
}
