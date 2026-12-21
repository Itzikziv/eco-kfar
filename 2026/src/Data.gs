/**
 * SETUP, SETTINGS, SPREADSHEET AND CACHE
 *
 * Run setup() ONCE from the Apps Script editor. It creates:
 *   - the spreadsheet (all the data of the day)
 *   - a Drive folder for the uploaded games and rooms
 *   - the teacher code and a secret for signing links
 * and prints the links and the teacher code in the log.
 * Running it again is safe: it only adds what is missing.
 *
 * Tabs:
 *   Teams     id, name, code, members, logo, photo (codes are secret; logo/photo = Drive file ids)
 *   Items     the uploaded games and rooms
 *   Answers   room answers + fragments           (TEACHER ONLY)
 *   Scores    arcade scores
 *   Attempts  every escape-room guess
 *   Escapes   teams that opened the final door
 *   Questions the escape-race questions the teams write (with answers: TEACHER ONLY)
 *   Rooms     each team's room in the race: 4 question ids
 *   RaceLog   every answer and every hint in the race
 *   Students  the students for the live team draw: level and tag (TEACHER ONLY), pot, drawn slot
 *
 * SPEED: Apps Script runs at most 30 requests at the same time for the
 * account that deploys it. So pages and lobbies never read the sheet
 * directly: they read from CacheService, which is refreshed every few seconds.
 */

const SHEET_HEADERS = {
  Teams:    ['id', 'name', 'code', 'members', 'logo', 'photo', 'buckets'],
  Questions: ['id', 'team', 'bucket', 'level', 'title', 'text', 'code', 'image', 'answer', 'alsoAccept',
              'hint1', 'hint2', 'hint3', 'solution', 'status', 'updated', 'answerType', 'numbers'],
  Rooms:    ['team', 'q1', 'q2', 'q3', 'q4', 'built'],
  RaceLog:  ['time', 'team', 'question', 'kind', 'value', 'correct', 'code'],
  Students: ['id', 'name', 'grade', 'class', 'gender', 'level', 'tag', 'pot', 'slot', 'drawOrder', 'plan', 'round'],
  Items:    ['id', 'type', 'team', 'title', 'icon', 'description', 'lowerIsBetter',
             'fileId', 'version', 'updated', 'status', 'aiLog', 'story', 'credits'],
  Answers:  ['room', 'answer', 'fragment'],
  Scores:   ['time', 'game', 'player', 'score', 'test', 'hidden'],
  Attempts: ['time', 'team', 'room', 'guess', 'correct', 'test'],
  Escapes:  ['time', 'team', 'minutes']
};

function setup() {
  const props = PropertiesService.getScriptProperties();
  let ss;
  if (props.getProperty('SHEET_ID')) {
    ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
  } else {
    ss = SpreadsheetApp.create('CS Day - data');
    props.setProperty('SHEET_ID', ss.getId());
  }
  Object.keys(SHEET_HEADERS).forEach(name => ensureSheet_(ss, name, SHEET_HEADERS[name]));
  const first = ss.getSheets()[0];
  if (first.getName() === 'Sheet1' || first.getName() === 'גיליון1') ss.deleteSheet(first);

  if (!props.getProperty('FOLDER_ID')) {
    props.setProperty('FOLDER_ID', DriveApp.createFolder('CS Day - uploads').getId());
  }
  if (!props.getProperty('TOKEN_SECRET')) props.setProperty('TOKEN_SECRET', Utilities.getUuid());
  if (!props.getProperty('ADMIN_CODE')) props.setProperty('ADMIN_CODE', randomCode_(8));
  if (props.getProperty('SHOW_EXAMPLES') === null) props.setProperty('SHOW_EXAMPLES', '1');
  clearAllCache_();

  console.log('Spreadsheet:  ' + ss.getUrl());
  console.log('Uploads:      ' + DriveApp.getFolderById(props.getProperty('FOLDER_ID')).getUrl());
  console.log('Teacher code: ' + props.getProperty('ADMIN_CODE'));
}

// ---------- settings (Script Properties, cached) ----------
// Never contains secrets: settings_() is safe to send to any page.
function settings_() {
  return cached_('settings', 60, () => {
    const p = PropertiesService.getScriptProperties().getProperties();
    return {
      arcadeOpen: p.ARCADE_OPEN || '',          // ISO time, '' = not set (closed)
      escapeOpen: p.ESCAPE_OPEN || '',
      escapeEnd: p.ESCAPE_END || '',           // the race ends: no more answers
      freezeGames: p.FREEZE_GAMES === '1',      // no more game uploads
      freezeRooms: p.FREEZE_ROOMS === '1',
      showExamples: p.SHOW_EXAMPLES !== '0',    // example games/rooms in the lobbies
      shortLink: p.SHORT_LINK || '',            // optional short link to the team area, printed on the code cards
      maxQuestions: Number(p.MAX_QUESTIONS) || 0 // race questions per team; 0 = no limit
    };
  });
}

// kind: 'game' (the arcade) or 'room' (the escape race)
function isOpen_(kind, s) {
  const t = kind === 'game' ? s.arcadeOpen : s.escapeOpen;
  return !!t && Date.now() >= new Date(t).getTime();
}

function secret_(name) {
  const v = PropertiesService.getScriptProperties().getProperty(name);
  if (!v) throw new Error('המערכת עוד לא הוגדרה: המורה צריך להריץ את setup()');
  return v;
}

// ---------- spreadsheet ----------
function sheet_(name) {
  return SpreadsheetApp.openById(secret_('SHEET_ID')).getSheetByName(name);
}

function appendRow_(name, row) {
  withLock_(() => sheet_(name).appendRow(row));
}

function readRows_(name) {
  const values = sheet_(name).getDataRange().getValues();
  const headers = values.shift();
  return values.map((r, i) => {
    const o = Object.fromEntries(headers.map((h, j) => [h, r[j]]));
    o._row = i + 2;                     // the row number in the sheet
    return o;
  });
}

// Sets one cell: the column is found by its header name.
function setCell_(name, row, header, value) {
  const sh = sheet_(name);
  const col = SHEET_HEADERS[name].indexOf(header) + 1;
  if (col < 1) throw new Error('no column ' + header + ' in ' + name);
  sh.getRange(row, col).setValue(value);
}

// Deletes rows safely. Sheets refuses to delete EVERY row under the frozen header
// ("Sorry, it is not possible to delete all non-frozen rows"), so in that case add one empty row first.
function deleteRows_(sh, start, count) {
  if (count < 1) return;
  if (start <= sh.getFrozenRows() + 1 && start + count - 1 >= sh.getMaxRows()) sh.insertRowAfter(sh.getMaxRows());
  sh.deleteRows(start, count);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function ensureSheet_(ss, name, headers) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) sh.appendRow(headers);
  addMissingHeaders_(sh, headers);
  sh.setFrozenRows(1);
  // Codes and answers stay text: otherwise "0110" becomes the number 110.
  if (name === 'Teams' || name === 'Answers') sh.getRange('A:D').setNumberFormat('@');
  return sh;
}

// A newer version of the platform can add columns: write their headers into row 1.
function addMissingHeaders_(sh, headers) {
  const row = sh.getDataRange().getValues()[0];
  headers.forEach((h, i) => { if (!row[i]) sh.getRange(1, i + 1).setValue(h); });
}

// Text typed by students goes into the sheet as text, never as a formula ("=..." or "+...").
function cellText_(s) {
  s = String(s === undefined || s === null ? '' : s);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// ---------- cache ----------
// cached_(key, seconds, compute): returns the cached value, or computes and stores it.
function cached_(key, seconds, compute) {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(key);
  if (hit !== null) return JSON.parse(hit);
  const value = compute();
  try { cache.put(key, JSON.stringify(value), seconds); } catch (e) { /* too big: just don't cache */ }
  return value;
}

function uncache_(...keys) {
  CacheService.getScriptCache().removeAll(keys);
}

function clearAllCache_() {
  uncache_('settings', 'teams', 'items', 'answers', 'arcade', 'escape', 'questions', 'race', 'students');
}

// Big texts (uploaded HTML files) are cached in pieces: one cache value is limited to 100KB.
const PIECE = 40000;   // characters; Hebrew is 2 bytes per character in UTF-8

function cacheBigPut_(key, text, seconds) {
  const n = Math.ceil(text.length / PIECE) || 1;
  const pieces = { [key + ':n']: String(n) };
  for (let i = 0; i < n; i++) pieces[key + ':' + i] = text.slice(i * PIECE, (i + 1) * PIECE);
  try { CacheService.getScriptCache().putAll(pieces, seconds); } catch (e) { /* skip */ }
}

function cacheBigGet_(key) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(key + ':n'));
  if (!n) return null;
  const keys = [];
  for (let i = 0; i < n; i++) keys.push(key + ':' + i);
  const got = cache.getAll(keys);
  if (keys.some(k => got[k] === undefined)) return null;
  return keys.map(k => got[k]).join('');
}

// ---------- small helpers ----------
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no O/0, I/1: easy to read aloud

function randomCode_(len) {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

// Case and spaces don't matter: "b6d 12f" == "B6D12F"
function normalize_(s) {
  return String(s === undefined || s === null ? '' : s).toUpperCase().replace(/\s+/g, '');
}

function baseUrl_() {
  return ScriptApp.getService().getUrl();
}

// Called from the pages to build links.
function getBaseUrl() {
  return baseUrl_();
}
