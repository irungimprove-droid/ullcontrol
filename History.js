/** History.gs
 * ============================================================
 * HISTORY.gs — Lazy loaded and paginated history
 * ============================================================
 */

function getDailyHistory(token, dateStr = null, search = '') {
  securityCheck(token, null, ['ADMIN', 'OPERATOR', 'MONITORING']);
  
  const logs = getSheetData(SHEET_NAMES.PRODUCTION_LOG);
  const C = COLS.PRODUCTION_LOG;
  const rawDate = sanitize(dateStr || '').substring(0, 10);
  const targetDate = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? new Date(rawDate) : getNow();
  const targetDateStr = formatDateForSheet(targetDate);
  
  let filtered = [];
  for (let i = 0; i < logs.length; i++) {
    const rowDateStr = formatDateForSheet(logs[i][C.PROCESSED_AT]);
    if (rowDateStr === targetDateStr) {
      filtered.push(logs[i]);
    }
  }

  const sanitizedSearch = sanitize(search || '').substring(0, 100);
  if (sanitizedSearch && sanitizedSearch.trim() !== '') {
    const s = sanitizedSearch.toLowerCase();
    const filtered2 = [];
    for (let j = 0; j < filtered.length; j++) {
      const row = filtered[j];
      if (String(row[C.WO_NUMBER] || '').toLowerCase().indexOf(s) >= 0 ||
          String(row[C.ARTICLE_NAME] || '').toLowerCase().indexOf(s) >= 0 ||
          String(row[C.ARTICLE_NUMBER] || '').toLowerCase().indexOf(s) >= 0) {
        filtered2.push(row);
      }
    }
    filtered = filtered2;
  }
  
  // Sort by time ascending
  filtered.sort((a, b) => {
    return new Date(a[C.PROCESSED_AT]).getTime() - new Date(b[C.PROCESSED_AT]).getTime();
  });

  const resultData = [];
  let currentGroup = null;

  for (let k = 0; k < filtered.length; k++) {
    const row2 = filtered[k];
    const period = row2[C.PERIOD];
    const woNumber = String(row2[C.WO_NUMBER] || '').trim();

    if (!currentGroup || currentGroup.Period !== period || currentGroup.WO !== woNumber) {
      currentGroup = {
        Period: period,
        WO: woNumber,
        items: [],
        totalULL: 0,
        totalQtyBox: 0
      };
      resultData.push(currentGroup);
    }

    currentGroup.items.push({
      Time: formatTimeShort(row2[C.PROCESSED_AT]),
      WONumber: row2[C.WO_NUMBER],
      ArticleNumber: row2[C.ARTICLE_NUMBER],
      ArticleName: row2[C.ARTICLE_NAME],
      QtyBox: toNumber(row2[C.QTY])
    });
    currentGroup.totalULL += 1;
    currentGroup.totalQtyBox += toNumber(row2[C.QTY]);
  }
  
  const running = getActiveProduction();
  let formattedRunning = null;
  if (running) {
    formattedRunning = {
      TargetBox: running.targetBox,
      TotalQtyBox: running.totalQtyBox,
      ArticleName: running.articleName,
      ArticleNumber: running.articleNumber,
      WONumber: running.woNumber,
      Status: running.status
    };
  }
  
  return { success: true, data: resultData, production: formattedRunning };
}

// ============================================================
// WO Progress History: WO_MASTER data limited to WOs that were started.
// ============================================================
function getWOHistory(token, page = 1, limit = 50, search = '') {
  securityCheck(token, null, ['ADMIN', 'OPERATOR', 'MONITORING']);
  
  // WO_MASTER is the source of the current WO totals and status.
  const woList = getWOMasterData(token);
  // PRODUCTION_RUN is the activity source: a row is created only after a
  // successful Start Production. It is therefore the indicator that a WO has
  // entered production, even if its current actual quantity is still zero.
  const runs = getSheetData(SHEET_NAMES.PRODUCTION_RUN);
  const RC = COLS.PRODUCTION_RUN;
  const startedWOIds = {};
  const startedWONumbers = {};

  for (let i = 0; i < runs.length; i++) {
    const woId = String(runs[i][RC.WO_ID] || '').trim();
    const woNumber = String(runs[i][RC.WO_NUMBER] || '').trim();
    if (woId) startedWOIds[woId] = true;
    if (woNumber) startedWONumbers[woNumber] = true;
  }

  let filtered = woList.filter(function(wo) {
    const woId = String(wo.id || '').trim();
    const woNumber = String(wo.woNumber || '').trim();
    return Boolean(startedWOIds[woId] || startedWONumbers[woNumber]);
  });
  
  const s = search ? search.trim().toLowerCase() : '';
  
  if (s) {
    filtered = filtered.filter(wo => {
      return (wo.woNumber && wo.woNumber.toLowerCase().includes(s)) ||
             (wo.articleName && wo.articleName.toLowerCase().includes(s)) ||
             (wo.articleNumber && wo.articleNumber.toLowerCase().includes(s));
    });
  }
  
  // Urutkan descending berdasarkan createdAt (terbaru di atas)
  filtered.sort((a, b) => {
    const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return dateB - dateA;
  });
  
  const total = filtered.length;
  const start = (page - 1) * limit;
  const paginated = filtered.slice(start, start + limit);
  
  // Format data agar sesuai dengan yang diharapkan frontend (WOProgressHistory.html)
  const data = paginated.map(wo => {
    // Konversi status agar sesuai dengan badge di frontend
    let statusDisplay = wo.status || 'READY';
    if (statusDisplay === 'COMPLETED') statusDisplay = 'COMPLETE';
    else if (statusDisplay === 'PAUSED') statusDisplay = 'END_SHIFT';
    // RUNNING dan READY tetap
    
    return {
      woNumber: wo.woNumber || '',
      articleName: wo.articleName || '',
      articleNumber: wo.articleNumber || '',
      targetBox: wo.targetBox || 0,
      targetULL: wo.targetULL || 0,
      actualBox: wo.actualBox || 0,
      totalULL: wo.actualULL || 0,
      status: statusDisplay,
      createdAt: wo.createdAt || null
    };
  });
  
  return { success: true, data: data, total: total, page: page, limit: limit };
}

function getControlInputHistory(token, page = 1, limit = 50) {
  securityCheck(token, null, ['OPERATOR', 'ADMIN']);
  
  const corrections = getSheetData(SHEET_NAMES.CORRECTION_LOG);
  const C = COLS.CORRECTION_LOG;
  
  const filtered = [];
  for (let i = corrections.length - 1; i >= 0; i--) {
    filtered.push({
      id: corrections[i][C.ID],
      originalLogId: corrections[i][C.ORIGINAL_LOG_ID],
      woNumber: corrections[i][C.WO_NUMBER],
      qtyULL: toNumber(corrections[i][C.QTY_ULL]),
      qtyBox: toNumber(corrections[i][C.QTY_BOX]),
      reason: corrections[i][C.REASON],
      createdBy: corrections[i][C.CREATED_BY],
      createdAt: formatDateTime(corrections[i][C.CREATED_AT])
    });
  }
  
  const total = filtered.length;
  const start = (page - 1) * limit;
  const paginated = filtered.slice(start, start + limit);
  
  return { success: true, data: paginated, total: total, page: page, limit: limit };
}

function getOverallHistory(token, startDate = '', endDate = '', search = '') {
  securityCheck(token, null, ['ADMIN', 'OPERATOR', 'MONITORING']);
  
  let data = getSheetData(SHEET_NAMES.HISTORY_SUMMARY);
  const C = COLS.HISTORY_SUMMARY;
  
  // Filter range tanggal (opsional)
  if (startDate || endDate) {
    const sDate = startDate ? new Date(startDate).getTime() : 0;
    // Set endDate to end of day if provided, otherwise infinity
    let eDate = Infinity;
    if (endDate) {
      const eObj = new Date(endDate);
      eObj.setHours(23, 59, 59, 999);
      eDate = eObj.getTime();
    }
    
    const filtered = [];
    for (let i = 0; i < data.length; i++) {
      const rowDate = new Date(formatDateForSheet(data[i][C.DATE])).getTime();
      if (!isNaN(rowDate) && rowDate >= sDate && rowDate <= eDate) {
        filtered.push(data[i]);
      }
    }
    data = filtered;
  }

  if (search) {
    const s = search.toLowerCase();
    const filtered2 = [];
    for (let j = 0; j < data.length; j++) {
      const row = data[j];
      if (String(row[C.WO_NUMBER] || '').toLowerCase().indexOf(s) >= 0 ||
        String(row[C.ARTICLE_NAME] || '').toLowerCase().indexOf(s) >= 0 ||
        String(row[C.ARTICLE_NUMBER] || '').toLowerCase().indexOf(s) >= 0) {
        filtered2.push(row);
      }
    }
    data = filtered2;
  }

  // Sort descending by date
  data.sort((a, b) => {
    return new Date(b[C.DATE]).getTime() - new Date(a[C.DATE]).getTime();
  });

  const summary = {
    running: 0,
    complete: 0,
    endShift: 0,
    changeModel: 0,
    totalQty: 0,
    off: 0
  };

  const formattedData = [];
  for (let k = 0; k < data.length; k++) {
    const row2 = data[k];
    const target = toNumber(row2[C.TARGET_QTY_BOX]);
    const actual = toNumber(row2[C.ACTUAL_QTY_BOX]);
    const ull = toNumber(row2[C.TOTAL_ULL]);
    const qtyPerUll = toNumber(row2[C.QTY_PER_ULL]);
    const variance = toNumber(row2[C.VARIANCE]);
    const achievement = toNumber(row2[C.ACHIEVEMENT]);

    const targetULL = qtyPerUll > 0 ? Math.ceil(target / qtyPerUll) : 0;

    summary.totalQty += actual;

    const statusLabel = String(row2[C.STATUS] || '');
    if (statusLabel === 'Running') summary.running++;
    else if (statusLabel === 'Completed WO' || statusLabel === 'Close WO') summary.complete++;
    else if (statusLabel === 'End Shift') summary.endShift++;
    else if (statusLabel === 'Change Model') summary.changeModel++;
    else summary.off++;

    formattedData.push({
      no: k + 1,
      Date: formatDate(row2[C.DATE]),
      Week: row2[C.WEEK],
      WONumber: row2[C.WO_NUMBER],
      ArticleName: row2[C.ARTICLE_NAME],
      ArticleNumber: row2[C.ARTICLE_NUMBER],
      QtyPerULL: qtyPerUll,
      TargetBox: target,
      TargetULL: targetULL,
      ActualBox: actual,
      TotalULL: ull,
      Variance: variance,
      Achievement: achievement,
      Status: statusLabel === 'Completed WO' || statusLabel === 'Close WO'
        ? 'COMPLETE'
        : (statusLabel === 'End Shift' ? 'END_SHIFT' :
          (statusLabel === 'Running' ? 'RUNNING' :
            (statusLabel === 'Change Model' ? 'CHANGE_MODEL' : 'OFF')))
    });
  }

  return {
    success: true,
    data: formattedData,
    summary: summary
  };
}

/**
 * getChartData — Aggregates production log data for chart display.
 * @param {string} token - Auth token
 * @param {string} mode - 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly'
 * @param {Object} filters - Filter parameters (date, startDate, endDate, etc)
 * @returns {Object} { success, labels[], values[], unit }
 */
function getChartData(token, mode, filters) {
  securityCheck(token, null, ['ADMIN', 'OPERATOR', 'MONITORING']);
  
  const logs = getSheetData(SHEET_NAMES.PRODUCTION_LOG);
  const C = COLS.PRODUCTION_LOG;
  const now = getNow();
  
  // ── HOURLY MODE: Production Day Cycle 07:00 – 06:59 next day ──────────────
  if (mode === 'hourly') {
    // Resolve the selected calendar date from filter (default: today in WIB)
    let selectedDateStr;
    if (filters && filters.date && /^\d{4}-\d{2}-\d{2}$/.test(filters.date)) {
      selectedDateStr = filters.date;
    } else {
      selectedDateStr = formatTz(now, 'yyyy-MM-dd');
    }

    // Production day window: selectedDate 07:00 WIB  →  (selectedDate+1) 06:59:59 WIB
    // We construct the boundaries as plain local strings so GAS interprets them
    // relative to the script timezone (Asia/Jakarta).
    const pdStart = new Date(selectedDateStr + 'T07:00:00'); // 07:00 WIB
    const nextDateObj = new Date(selectedDateStr + 'T07:00:00');
    nextDateObj.setDate(nextDateObj.getDate() + 1);
    nextDateObj.setHours(6, 59, 59, 999);                    // 06:59:59 WIB next day
    const pdEnd = nextDateObj;

    // Production hour order: 7,8,...,23,0,1,2,3,4,5,6  (24 slots)
    const PROD_HOURS = [];
    for (let h = 7; h <= 23; h++) PROD_HOURS.push(h);
    for (let h = 0; h <= 6;  h++) PROD_HOURS.push(h);

    // Pre-fill ordered buckets
    const buckets = {};
    PROD_HOURS.forEach(function(h, idx) {
      const key = (h < 10 ? '0' : '') + h + ':00';
      buckets[key] = { qty: 0, sortKey: idx };
    });

    // Populate: each log entry is grouped by its WIB hour
    for (let i = 0; i < logs.length; i++) {
      const row = logs[i];
      const d = new Date(row[C.PROCESSED_AT]);
      if (isNaN(d.getTime())) continue;
      if (d.getTime() < pdStart.getTime() || d.getTime() > pdEnd.getTime()) continue;

      const qty = toNumber(row[C.QTY]);
      const h = parseInt(formatTz(d, 'HH'), 10);
      const key = (h < 10 ? '0' : '') + h + ':00';
      if (buckets[key]) buckets[key].qty += qty;
    }

    // Serialize in production-day order
    const labels = [];
    const values = [];
    PROD_HOURS.forEach(function(h) {
      const key = (h < 10 ? '0' : '') + h + ':00';
      labels.push(key);
      values.push(buckets[key].qty);
    });

    return { success: true, labels: labels, values: values, unit: 'Box' };
  }

  // ── OTHER MODES ──────────────────────────────────────────────────────────
  let startObj = null;
  let endObj = null;

  if (filters) {
    if (mode === 'daily') {
      if (filters.startDate) startObj = new Date(filters.startDate + 'T00:00:00');
      if (filters.endDate) endObj = new Date(filters.endDate + 'T23:59:59');
    } else if (mode === 'weekly') {
      if (filters.startWeek) startObj = getDateFromWeek(filters.startWeek);
      if (filters.endWeek) {
         endObj = getDateFromWeek(filters.endWeek);
         endObj.setDate(endObj.getDate() + 6);
         endObj.setHours(23, 59, 59);
      }
    } else if (mode === 'monthly') {
      if (filters.startMonth) startObj = new Date(filters.startMonth + '-01T00:00:00');
      if (filters.endMonth) {
        endObj = new Date(filters.endMonth + '-01T00:00:00');
        endObj.setMonth(endObj.getMonth() + 1);
        endObj.setDate(0);
        endObj.setHours(23, 59, 59);
      }
    } else if (mode === 'yearly') {
      if (filters.startYear) startObj = new Date(filters.startYear + '-01-01T00:00:00');
      if (filters.endYear) endObj = new Date(filters.endYear + '-12-31T23:59:59');
    }
  }

  // Set defaults if missing
  if (!startObj || isNaN(startObj.getTime())) {
    startObj = new Date(now.getTime());
    if (mode === 'daily') {
       startObj.setDate(startObj.getDate() - 14);
       startObj.setHours(0,0,0,0);
    } else if (mode === 'weekly') {
       startObj.setDate(startObj.getDate() - 84);
       startObj.setHours(0,0,0,0);
    } else if (mode === 'monthly') { 
       startObj.setMonth(startObj.getMonth() - 11); 
       startObj.setDate(1); 
       startObj.setHours(0,0,0,0);
    } else {
       startObj.setFullYear(startObj.getFullYear() - 4);
       startObj.setMonth(0);
       startObj.setDate(1);
       startObj.setHours(0,0,0,0);
    }
  }
  
  if (!endObj || isNaN(endObj.getTime())) {
    endObj = new Date(now.getTime());
    endObj.setHours(23, 59, 59);
  }

  const buckets = {};
  
  // 1. Pre-fill buckets
  if (mode === 'daily') {
    let curr = new Date(startObj.getTime());
    while (curr <= endObj) {
      const key = formatTz(curr, 'dd/MM/yyyy');
      buckets[key] = { qty: 0, sortKey: curr.getTime() };
      curr.setDate(curr.getDate() + 1);
    }
  } else if (mode === 'weekly') {
    let curr = new Date(startObj.getTime());
    while (curr <= endObj) {
      const wk = getWeekNumber(curr);
      // Format: W{WW}{YY} e.g. W3526 for week 35 of 2026
      const yr2 = formatTz(curr, 'yyyy').substring(2); // last 2 digits of year
      const wkPadded = wk < 10 ? '0' + wk : '' + wk;
      const key = 'W' + wkPadded + yr2;
      if (!buckets[key]) buckets[key] = { qty: 0, sortKey: curr.getTime() };
      curr.setDate(curr.getDate() + 7);
    }
  } else if (mode === 'monthly') {
    let curr = new Date(startObj.getTime());
    curr.setDate(1);
    while (curr <= endObj) {
      const key = formatTz(curr, 'MMM yyyy');
      if (!buckets[key]) buckets[key] = { qty: 0, sortKey: curr.getTime() };
      curr.setMonth(curr.getMonth() + 1);
    }
  } else if (mode === 'yearly') {
    let curr = new Date(startObj.getTime());
    while (curr <= endObj) {
      const key = formatTz(curr, 'yyyy');
      if (!buckets[key]) buckets[key] = { qty: 0, sortKey: curr.getTime() };
      curr.setFullYear(curr.getFullYear() + 1);
    }
  }

  // 2. Populate buckets
  for (let i = 0; i < logs.length; i++) {
    const row = logs[i];
    const d = new Date(row[C.PROCESSED_AT]);
    if (isNaN(d.getTime())) continue;
    
    // Filter by exact range
    if (d.getTime() < startObj.getTime() || d.getTime() > endObj.getTime()) continue;
    
    const qty = toNumber(row[C.QTY]);
    let key = '';
    
    if (mode === 'daily') {
      key = formatTz(d, 'dd/MM/yyyy');
    } else if (mode === 'weekly') {
      const wk = getWeekNumber(d);
      const yr2 = formatTz(d, 'yyyy').substring(2);
      const wkPadded = wk < 10 ? '0' + wk : '' + wk;
      key = 'W' + wkPadded + yr2;
    } else if (mode === 'monthly') {
      key = formatTz(d, 'MMM yyyy');
    } else if (mode === 'yearly') {
      key = formatTz(d, 'yyyy');
    }
    
    if (buckets[key]) {
      buckets[key].qty += qty;
    }
  }
  
  // 3. Extract and Sort
  const entries = [];
  for (var k in buckets) {
    entries.push({ label: k, qty: buckets[k].qty, sortKey: buckets[k].sortKey });
  }
  entries.sort(function(a, b) { return a.sortKey - b.sortKey; });
  
  const labels = [];
  const values = [];
  for (var e = 0; e < entries.length; e++) {
    labels.push(entries[e].label);
    values.push(entries[e].qty);
  }
  
  return { success: true, labels: labels, values: values, unit: 'Box' };
}

/**
 * Helper to get date object from "YYYY-Www" format (e.g. 2026-W34)
 */
function getDateFromWeek(weekStr) {
  const parts = String(weekStr).split('-W');
  if (parts.length !== 2) return new Date();
  const y = parseInt(parts[0], 10);
  const w = parseInt(parts[1], 10);
  const d = new Date(y, 0, 1 + (w - 1) * 7);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); 
  return new Date(d.setDate(diff));
}
