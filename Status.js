/** Status.gs
 * ============================================================
 * STATUS.gs — End Shift, Complete WO, Change Model
 * ============================================================
 */

function endShift(token, requestId) {
  return changeProductionStatus(token, requestId, 'END_SHIFT');
}

function completeWO(token, requestId) {
  return changeProductionStatus(token, requestId, 'COMPLETE_WO');
}

function changeModel(token, requestId) {
  return changeProductionStatus(token, requestId, 'CHANGE_MODEL');
}

function changeProductionStatus(token, requestId, newStatus) {
  const user = securityCheck(token, requestId, ['OPERATOR']);

  return withLock(function () {
    // 1. Reconcile any ghost RUNNING before evaluating active production
    reconcileGhostProductions(requestId);

    const running = getActiveProduction();
    if (!running) throw new Error('Tidak ada produksi yang sedang berjalan.');

    const now = getNow();

    updateRow(SHEET_NAMES.PRODUCTION_RUN, running.rowIndex, {
      [COLS.PRODUCTION_RUN.STATUS]: newStatus
    });

    appendRow(SHEET_NAMES.STATUS_LOG, [
      generateId('SL'),
      running.id,
      running.woNumber,
      running.articleName,
      newStatus,
      user.userId,
      user.userName,
      now,
      requestId
    ]);

    upsertHistorySummary(running, newStatus, now);

    // Sync WO actuals and evaluate new status (e.g., from RUNNING to PAUSED/COMPLETED)
    syncWOActuals(running.woNumber, true);

    markRequestProcessed(requestId);
    incrementDataVersion();
    logAction(user, newStatus, 'WO: ' + running.woNumber, requestId);

    return { success: true, version: getDataVersionInternal() };
  });
}

function upsertHistorySummary(running, newStatus, dateObj) {
  const data = getSheetData(SHEET_NAMES.HISTORY_SUMMARY);
  const C = COLS.HISTORY_SUMMARY;
  const targetDateStr = formatDateForSheet(dateObj);
  const week = getWeekNumber(dateObj);

  let existingIndex = -1;
  for (let i = 0; i < data.length; i++) {
    if (data[i][C.WO_NUMBER] === running.woNumber && formatDateForSheet(data[i][C.DATE]) === targetDateStr) {
      existingIndex = i;
      break;
    }
  }

  const statusLabel = newStatus === 'RUNNING' ? 'Running' :
    newStatus === 'COMPLETE_WO' ? 'Completed WO' :
      newStatus === 'END_SHIFT' ? 'End Shift' :
        newStatus === 'CHANGE_MODEL' ? 'Change Model' : newStatus;

  const variance = running.totalQtyBox - running.targetBox;
  const achievement = running.targetBox > 0 ? Math.round((running.totalQtyBox / running.targetBox) * 1000) / 10 : 0;

  if (existingIndex >= 0) {
    updateRow(SHEET_NAMES.HISTORY_SUMMARY, existingIndex, {
      [C.ACTUAL_QTY_BOX]: running.totalQtyBox,
      [C.TOTAL_ULL]: running.totalQtyULL,
      [C.VARIANCE]: variance,
      [C.ACHIEVEMENT]: achievement,
      [C.STATUS]: statusLabel
    });
  } else {
    appendRow(SHEET_NAMES.HISTORY_SUMMARY, [
      generateId('HS'),
      dateObj,
      week,
      running.woNumber,
      running.articleName,
      running.articleNumber,
      running.qtyPerULL,
      running.targetBox,
      running.totalQtyBox,
      running.totalQtyULL,
      variance,
      achievement,
      statusLabel
    ]);
  }

  // Perbaikan: Jika status akhir (bukan RUNNING), pastikan semua baris history 
  // untuk WO ini (misalnya dari hari-hari sebelumnya jika over-midnight) ikut ditutup.
  if (newStatus !== 'RUNNING') {
    finalizeHistorySummaryStatus(running.woNumber, newStatus);
  }
}

/**
 * Mencari semua row di HISTORY_SUMMARY untuk woNumber tertentu yang masih 'Running',
 * lalu mengubahnya menjadi status akhir. Mencegah bug ghost RUNNING.
 */
function finalizeHistorySummaryStatus(woNumber, finalStatus) {
  const data = getSheetData(SHEET_NAMES.HISTORY_SUMMARY);
  const C = COLS.HISTORY_SUMMARY;

  const statusLabel = finalStatus === 'COMPLETE_WO' ? 'Completed WO' :
    finalStatus === 'END_SHIFT' ? 'End Shift' :
      finalStatus === 'AUTO_END_SHIFT' ? 'Auto End Shift' :
        finalStatus === 'CHANGE_MODEL' ? 'Change Model' : finalStatus;

  for (let i = 0; i < data.length; i++) {
    if (data[i][C.WO_NUMBER] === woNumber && data[i][C.STATUS] === 'Running') {
      updateRow(SHEET_NAMES.HISTORY_SUMMARY, i, {
        [C.STATUS]: statusLabel
      });
    }
  }
}
