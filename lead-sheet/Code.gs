/**
 * Receives leads from the WebWorks "Get Started" form and appends them to the
 * Google Sheet this script is attached to. See README.md for setup.
 */
const SHEET_NAME = 'Leads';
const HEADERS = ['Timestamp', 'Name', 'Email', 'Phone', 'Business', 'Message', 'Page'];
const MAX_LENGTH = 5000;

function doPost(e) {
  const p = (e && e.parameter) || {};

  // Hidden honeypot: real visitors leave it empty. Pretend success to bots.
  if (p.website) return respond({ ok: true });

  const name = clean(p.name, 200);
  const email = clean(p.email, 254);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return respond({ ok: false, error: 'Name and a valid email are required.' });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet();
    sheet.appendRow([
      new Date(),
      name,
      email,
      clean(p.phone, 50),
      clean(p.business, 200),
      clean(p.message, MAX_LENGTH),
      clean(p.source, 200)
    ]);
  } finally {
    lock.releaseLock();
  }
  return respond({ ok: true });
}

function getSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// Trims, caps length, and neutralises spreadsheet formulas (=, +, -, @).
function clean(value, max) {
  let text = String(value || '').trim().slice(0, max);
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return text;
}

function respond(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
