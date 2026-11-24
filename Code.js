/** Code.gs
 * ============================================================
 * CODE.gs — Entry Point and API Router
 * ============================================================
 */

function doGet(e) {
  const t = HtmlService.createTemplateFromFile('Index');
  t.initialPage = (e && e.parameter && e.parameter.page) ? e.parameter.page : '';

  return t.evaluate()
    .setTitle('ULL Control System')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Updates the user's password (Backend only utility or Admin tool).
 * This must NOT be accessible without Admin privileges if exposed via UI.
 */
function changeUserPassword(token, targetEmail, newPassword) {
  const admin = securityCheck(token, null, ['ADMIN']);

  return withLock(function () {
    const users = getSheetData(SHEET_NAMES.USERS);
    const C = COLS.USERS;
    targetEmail = sanitize(targetEmail).toLowerCase();

    let rowIndex = -1;
    for (let i = 0; i < users.length; i++) {
      if (String(users[i][C.EMAIL]).toLowerCase() === targetEmail) {
        rowIndex = i;
        break;
      }
    }

    if (rowIndex === -1) {
      throw new Error('User tidak ditemukan.');
    }

    const newSalt = generateSalt();
    const newHash = hashPassword(newPassword, newSalt);

    updateRow(SHEET_NAMES.USERS, rowIndex, {
      [C.SALT]: newSalt,
      [C.PASSWORD_HASH]: newHash
    });

    logAction(admin, 'CHANGE_PASSWORD', 'Changed password for ' + targetEmail);
    return { success: true };
  });
}
