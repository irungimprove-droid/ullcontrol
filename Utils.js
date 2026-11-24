/** Utils.gs
 * ============================================================
 * UTILS.gs — Centralized Utilities and Timezone Enforcement
 * ============================================================
 */

// ── Timezone Enforcement ────────────────────────────────────
const TIMEZONE = 'Asia/Jakarta';

/**
 * Returns a new Date object representing the current time.
 * In Google Apps Script, if the script timezone is set to Asia/Jakarta,
 * new Date() will reflect that. We enforce formatting via Utilities.formatDate.
 */
function getNow() {
  return new Date();
}

/**
 * Formats a date using the enforced timezone.
 * @param {Date} dateObj
 * @param {string} format e.g., 'yyyy-MM-dd HH:mm:ss'
 * @returns {string}
 */
function formatTz(dateObj, format) {
  if (!dateObj) return '';
  try {
    return Utilities.formatDate(new Date(dateObj), TIMEZONE, format);
  } catch (e) {
    return '';
  }
}

/**
 * Formats to standard string: DD-MM-YYYY HH:mm:ss
 */
function formatDateTime(dateObj) {
  return formatTz(dateObj, 'dd-MM-yyyy HH:mm:ss');
}

/**
 * Formats to standard date string: DD-MM-YYYY
 */
function formatDate(dateObj) {
  return formatTz(dateObj, 'dd-MM-yyyy');
}

/**
 * Formats to standard time string: HH:mm
 */
function formatTimeShort(dateObj) {
  return formatTz(dateObj, 'HH:mm');
}

/**
 * Formats date for sheet saving (yyyy-MM-dd)
 */
function formatDateForSheet(dateObj) {
  return formatTz(dateObj, 'yyyy-MM-dd');
}

/**
 * Determines if two dates are the same day in Asia/Jakarta
 */
function isSameDay(date1, date2) {
  return formatDateForSheet(date1) === formatDateForSheet(date2);
}

/**
 * Calculate ISO Week Number based on Asia/Jakarta time.
 */
function getWeekNumber(dateObj) {
  const d = new Date(formatTz(dateObj, "yyyy-MM-dd'T'HH:mm:ss"));
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
  const week1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7);
}

/**
 * Generates an hourly period string (e.g., "08.00 - 09.00") based on Asia/Jakarta time.
 */
function getHourPeriod(dateObj) {
  const hourStr = formatTz(dateObj, 'HH');
  const hour = parseInt(hourStr, 10);
  const nextHour = (hour + 1) % 24;
  const h1 = (hour < 10 ? '0' : '') + hour + '.00';
  const h2 = (nextHour < 10 ? '0' : '') + nextHour + '.00';
  return h1 + ' - ' + h2;
}

// ── Data Sanitization & Helpers ─────────────────────────────

function sanitize(str) {
  if (str === null || str === undefined) return '';
  return String(str).trim();
}

function sanitizeNumber(val, min, max) {
  let num = parseInt(val, 10);
  if (isNaN(num)) num = 0;
  if (min !== undefined && num < min) num = min;
  if (max !== undefined && num > max) num = max;
  return num;
}

function toNumber(val) {
  const num = parseInt(val, 10);
  return isNaN(num) ? 0 : num;
}

function ceilDiv(a, b) {
  if (b === 0) return 0;
  return Math.ceil(a / b);
}

function generateId(prefix) {
  const ts = formatTz(new Date(), 'yyMMddHHmmss');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return (prefix ? prefix + '-' : '') + ts + '-' + rand;
}
