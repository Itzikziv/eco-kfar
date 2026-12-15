/**
 * GAMES AND ROOMS ("items")
 *
 * Every team can have one game and one room. Their id is the team id (t01, t02, ...),
 * so ?game=t03 is team t03's game and ?room=t03 is its room.
 * The HTML files are kept in the teacher's Drive folder, never in the repo.
 * The Items tab holds the details; the Answers tab holds room answers + fragments.
 *
 * Who sees what (canSee_):
 *   teacher         everything, always
 *   the team itself its own game and room, always (test mode before the opening)
 *   everyone        a game after the arcade opens, a room after the escape race opens,
 *                   unless the teacher hid it. A room without an answer is never shown.
 */

const MAX_HTML = 900000;   // characters (about 1MB)

function items_() {
  return cached_('items', 300, () => readRows_('Items').filter(r => r.id).map(r => ({
    type: String(r.type), id: String(r.id), team: String(r.team),
    title: String(r.title), icon: String(r.icon || ''), description: String(r.description || ''),
    lowerIsBetter: r.lowerIsBetter === true || r.lowerIsBetter === 'TRUE',
    fileId: String(r.fileId), version: Number(r.version) || 1,
    updated: r.updated ? new Date(r.updated).toISOString() : '',
    status: String(r.status || 'live'), aiLog: String(r.aiLog || ''),
    story: String(r.story || ''), credits: String(r.credits || ''), row: r._row
  })));
}

function answers_() {
  return cached_('answers', 300, () => {
    const map = {};
    readRows_('Answers').forEach(r => {
      if (r.room) map[String(r.room)] = { answer: String(r.answer), fragment: String(r.fragment), row: r._row };
    });
    return map;
  });
}

// All items: the examples, then the teams' uploads (ordered by team id).
function allItems_(type) {
  const ex = EXAMPLES.filter(e => e.type === type).map(e => Object.assign({}, e, {
    team: '', group: 'דוגמה', example: true, status: 'live', version: 1
  }));
  const names = Object.fromEntries(teams_().map(t => [t.id, t.name]));
  const up = items_().filter(i => i.type === type)
    .map(i => Object.assign({}, i, { group: names[i.team] || i.team }))
    .sort((a, b) => a.id < b.id ? -1 : 1);
  return ex.concat(up);
}

function findItem_(type, id) {
  return allItems_(type).find(i => i.id === id) || null;
}

function answerFor_(item) {
  if (item.example) return { answer: item.answer, fragment: item.fragment };
  return answers_()[item.id] || null;
}

function canSee_(item, who, s) {
  if (who.admin) return true;
  if (item.example) return s.showExamples;
  if (who.team && who.team === item.team) return true;
  if (item.status === 'hidden') return false;
  if (item.type === 'room' && !answerFor_(item)) return false;
  return isOpen_(item.type, s);
}

// Is a play / a guess only a test? Tests are saved but never count.
//   - before the opening, everything is a test
//   - the team's own game/room, and the teacher's plays, are always tests
// Example games count on their own boards; example rooms never count in the race.
function isTest_(item, who, s) {
  if (item.example) return item.type === 'room';
  return !isOpen_(item.type, s) || !!who.admin || (!!who.team && who.team === item.team);
}

// The HTML of a game or room.
function itemContent_(item) {
  if (item.example) return HtmlService.createHtmlOutputFromFile(item.file).getContent();
  const key = 'f:' + item.fileId + ':' + item.version;
  let html = cacheBigGet_(key);
  if (html === null) {
    html = DriveApp.getFileById(item.fileId).getBlob().getDataAsString('UTF-8');
    cacheBigPut_(key, html, 21600);
  }
  return html;
}

// ---------- the team page ----------

function teamLogin(code) {
  return teamView_(requireTeam_(code));
}

// The team area has two actions for a game or a room:
//   uploadItem       the HTML file. The first time, together with the details (meta).
//                    After that, only the file: the details stay as they are.
//   saveItemDetails  the details only (name, description, story, answer...), no file.
// meta: { title, description, lowerIsBetter, story, credits, aiLog, answer }

function uploadItem(code, type, meta, html) {
  const team = requireTeam_(code);
  checkCanUpload_(type);
  html = String(html || '');
  checkHtml_(type, html);
  const id = team.id;

  withLock_(() => {
    addMissingHeaders_(sheet_('Items'), SHEET_HEADERS.Items);   // sheets made by an older version
    const row = readRows_('Items').find(r => String(r.id) === id && String(r.type) === type);
    if (row) {                                                  // a new version: only the file changes
      DriveApp.getFileById(String(row.fileId)).setContent(html);
      setCell_('Items', row._row, 'version', (Number(row.version) || 1) + 1);
      setCell_('Items', row._row, 'updated', new Date());
      if (meta) writeDetails_(type, id, row._row, meta);       // (older pages send the details too)
    } else {                                                    // the first upload: file + details
      const values = detailValues_(type, meta || {});
      if (type === 'room') saveAnswer_(id, (meta || {}).answer, true);
      const file = DriveApp.getFolderById(secret_('FOLDER_ID')).createFile(type + '-' + id + '.html', html, MimeType.HTML);
      const all = Object.assign(values, { id, type, team: id, fileId: file.getId(), version: 1, status: 'live',
                                          updated: new Date(), icon: type === 'game' ? '🎮' : '🚪' });
      sheet_('Items').appendRow(SHEET_HEADERS.Items.map(h => all[h] === undefined ? '' : all[h]));
    }
  });
  uncache_('items', 'answers', 'arcade', 'escape');
  return teamView_(team);
}

function saveItemDetails(code, type, meta) {
  const team = requireTeam_(code);
  checkCanUpload_(type);
  withLock_(() => {
    addMissingHeaders_(sheet_('Items'), SHEET_HEADERS.Items);
    const row = readRows_('Items').find(r => String(r.id) === team.id && String(r.type) === type);
    if (!row) throw new Error('קודם מעלים את הקובץ');
    writeDetails_(type, team.id, row._row, meta || {});
    setCell_('Items', row._row, 'updated', new Date());
  });
  uncache_('items', 'answers', 'arcade', 'escape');
  return teamView_(team);
}

function checkCanUpload_(type) {
  const s = settings_();
  if (type !== 'game' && type !== 'room') throw new Error('סוג לא מוכר: ' + type);
  if (type === 'game' && s.freezeGames) throw new Error('ההעלאה והעריכה של משחקים נסגרו');
  if (type === 'room' && s.freezeRooms) throw new Error('ההעלאה והעריכה של חדרים נסגרו');
}

function checkHtml_(type, html) {
  if (html.length > MAX_HTML) throw new Error('הקובץ גדול מדי (עד 1MB). אולי יש בו תמונות? השתמשו באימוג\'י או ב-SVG קטן.');
  if (!/<html|<body|<script|<div/i.test(html)) throw new Error('זה לא נראה כמו קובץ HTML');
  if (type === 'game' && !/gameOver\s*\(/.test(html)) {
    throw new Error('במשחק אין קריאה ל-gameOver(score). התחילו מהתבנית של המשחק.');
  }
  if (type === 'room' && !/PLATFORM\.checkAnswer/.test(html)) {
    throw new Error('החדר לא שולח תשובה דרך PLATFORM.checkAnswer. התחילו מהתבנית של החדר.');
  }
}

// The details, cleaned, as sheet values. Throws if the name is missing.
function detailValues_(type, meta) {
  const title = String(meta.title || '').trim().slice(0, 40);
  if (!title) throw new Error('חסר שם');
  const v = { title: cellText_(title), aiLog: cellText_(String(meta.aiLog || '').slice(0, 4000)) };
  if (type === 'game') {
    v.description = cellText_(String(meta.description || '').trim().slice(0, 140));
    v.lowerIsBetter = !!meta.lowerIsBetter;
    v.story = cellText_(String(meta.story || '').trim().slice(0, 600));
    v.credits = cellText_(String(meta.credits || '').trim().slice(0, 600));
  }
  return v;
}

function writeDetails_(type, id, row, meta) {
  const v = detailValues_(type, meta);
  Object.keys(v).forEach(h => setCell_('Items', row, h, v[h]));
  if (type === 'room') saveAnswer_(id, meta.answer, false);
}

// An empty answer keeps the old one. required: the room must end up with an answer.
function saveAnswer_(id, answer, required) {
  answer = String(answer || '').trim().slice(0, 60);
  const answers = readRows_('Answers');
  const mine = answers.find(r => String(r.room) === id);
  if (!answer) {
    if (required && !mine) throw new Error('חסרה התשובה של החדר');
    return;
  }
  if (mine) {
    setCell_('Answers', mine._row, 'answer', cellText_(answer));
  } else {
    const used = answers.map(r => String(r.fragment));
    const free = CODE_CHARS.split('').filter(c => !used.includes(c));
    const fragment = free[Math.floor(Math.random() * free.length)] || randomCode_(2);
    sheet_('Answers').appendRow([id, cellText_(answer), fragment]);
  }
}

function teamView_(team) {
  const s = settings_();
  const base = baseUrl_();
  const view = type => {
    const i = items_().find(x => x.type === type && x.team === team.id);
    if (!i) return null;
    const out = {
      id: i.id, title: i.title, icon: i.icon, description: i.description, lowerIsBetter: i.lowerIsBetter,
      version: i.version, updated: i.updated, status: i.status, aiLog: i.aiLog, story: i.story, credits: i.credits,
      testUrl: base + '?' + type + '=' + i.id + '&t=' + makeToken_(team.id, type + ':' + i.id)
    };
    if (type === 'room') out.hasAnswer = !!answers_()[i.id];
    return out;
  };
  return {
    team: { id: team.id, name: team.name, members: team.members,
            logo: teamImage_(team, 'logo'), photo: teamImage_(team, 'photo') },
    settings: s,
    open: { game: isOpen_('game', s), room: isOpen_('room', s) },
    game: view('game'),
    room: view('room'),
    questions: teamQuestionsView_(team)
  };
}
