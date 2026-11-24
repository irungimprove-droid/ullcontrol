/** Correction.gs
 * ============================================================
 * CORRECTION.gs — Control Input (Correction)
 * ============================================================
 */

function correctULL(token, requestId, data) {
  const user = securityCheck(token, requestId, ['OPERATOR']);
  const qtyULLToDeduct = sanitizeNumber(data.qtyULL, 1, 99);
  const reason = 'Koreksi';

  return withLock(function () {
    const running = getActiveProduction();
    if (!running) throw new Error('Tidak ada produksi berjalan.');

    if (running.totalQtyULL < qtyULLToDeduct) {
      throw new Error('Jumlah koreksi melebihi total ULL yang tercatat. Total ULL: ' + running.totalQtyULL);
    }

    // ── 1. Cari baris terakhir milik sesi ini di PRODUCTION_LOG ──────────
    const logData = getSheetData(SHEET_NAMES.PRODUCTION_LOG);
    const LC = COLS.PRODUCTION_LOG;

    // Kumpulkan semua index baris yang matching dengan running.id (urut dari atas)
    const matchingIndices = [];
    for (let i = 0; i < logData.length; i++) {
      if (String(logData[i][LC.RUNNING_ID]) === String(running.id)) {
        matchingIndices.push(i);
      }
    }

    if (matchingIndices.length < qtyULLToDeduct) {
      throw new Error(
        'Tidak cukup baris log untuk dikoreksi. ' +
        'Log ditemukan: ' + matchingIndices.length + ', ULL yang ingin dikoreksi: ' + qtyULLToDeduct
      );
    }

    // Ambil N baris terakhir yang akan dihapus
    const indicesToDelete = matchingIndices.slice(matchingIndices.length - qtyULLToDeduct);

    // ── 2. Hitung ulang totals ────────────────────────────────────────────
    const qtyBoxToDeduct = qtyULLToDeduct * running.qtyPerULL;
    const newTotalULL = running.totalQtyULL - qtyULLToDeduct;
    const newTotalBox = running.totalQtyBox - qtyBoxToDeduct;
    const newStock = running.stockULL + qtyULLToDeduct; // ULL yang dikoreksi kembali ke stock

    if (newTotalULL < 0 || newTotalBox < 0) {
      throw new Error('Koreksi menyebabkan Total Qty negatif, tidak diizinkan.');
    }

    // ── 3. Hapus baris dari sheet (dari bawah ke atas agar index tidak bergeser) ──
    const prodLogSheet = getSheet(SHEET_NAMES.PRODUCTION_LOG);
    for (let k = indicesToDelete.length - 1; k >= 0; k--) {
      const sheetRow = indicesToDelete[k] + 2; // +1 untuk 1-based, +1 untuk header
      prodLogSheet.deleteRow(sheetRow);
    }

    const now = getNow();

    // ── 4. Catat ke CORRECTION_LOG untuk audit trail ──────────────────────
    appendRow(SHEET_NAMES.CORRECTION_LOG, [
      generateId('COR'),
      running.id,
      '',
      running.woNumber,
      qtyULLToDeduct,
      qtyBoxToDeduct,
      reason,
      user.userName,
      now,
      requestId
    ]);

    // ── 5. Update PRODUCTION_RUN ──────────────────────────────────────────
    updateRow(SHEET_NAMES.PRODUCTION_RUN, running.rowIndex, {
      [COLS.PRODUCTION_RUN.TOTAL_QTY_ULL]: newTotalULL,
      [COLS.PRODUCTION_RUN.TOTAL_QTY_BOX]: newTotalBox,
      [COLS.PRODUCTION_RUN.STOCK_ULL]: newStock
    });

    // ── 6. Update HISTORY_SUMMARY ─────────────────────────────────────────
    running.totalQtyULL = newTotalULL;
    running.totalQtyBox = newTotalBox;
    upsertHistorySummary(running, running.status, now);

    // Sync to WO_MASTER
    syncWOActuals(running.woNumber);

    markRequestProcessed(requestId);
    incrementDataVersion();
    logAction(user, 'CORRECTION',
      'Deleted ' + qtyULLToDeduct + ' rows from PRODUCTION_LOG. Reason: ' + reason,
      requestId);

    return { success: true, version: getDataVersionInternal() };
  });
}
