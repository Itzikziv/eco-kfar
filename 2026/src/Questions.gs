/**
 * ESCAPE-RACE QUESTIONS
 *
 * Each team writes 1–3 questions on the day, in a form in the team area (no HTML, no AI).
 * At race time every team gets a room of 4 questions, one from each bucket,
 * written by other teams. (See cs_day_2027/ESCAPE_DESIGN.md.)
 *
 * The Questions tab holds the answers: only the server and the teacher see it.
 * A team sees its own questions with their answers; nobody else ever gets an answer.
 */

const BUCKETS = [
  { id: 'codes', icon: '🔐', name: 'קודים וצפנים',   hint: 'צופן קיסר, בינארי, ASCII, מורס' },
  { id: 'read',  icon: '💻', name: 'קריאת קוד',      hint: 'מה התוכנית מדפיסה? איפה הבאג?' },
  { id: 'logic', icon: '🧠', name: 'היגיון ומספרים', hint: 'סדרות, חידות מספרים, הסקה' },
  { id: 'solve', icon: '⌨️', name: 'פותרים עם קוד',  hint: 'ארוך מדי בראש: כותבים תוכנית קצרה' }
];
const MAX_QUESTIONS = 3;
const QUESTION_IMAGE_MAX = 400000;   // characters of data URL

function questions_() {
  return cached_('questions', 300, () => {
    const sh = SpreadsheetApp.openById(secret_('SHEET_ID')).getSheetByName('Questions');
    if (!sh) return [];                          // made by an older version: the first save adds the tab
    return readRows_('Questions').filter(q => q.id).map(q => ({
      id: String(q.id), team: String(q.team), bucket: String(q.bucket), level: Number(q.level) || 1,
      title: String(q.title || ''), text: String(q.text || ''), code: String(q.code || ''),
      image: String(q.image || ''), answer: String(q.answer || ''), alsoAccept: String(q.alsoAccept || ''),
      hints: [q.hint1, q.hint2, q.hint3].map(h => String(h || '')).filter(Boolean),
      solution: String(q.solution || ''), status: String(q.status || 'live'),
      updated: q.updated ? new Date(q.updated).toISOString() : '', row: q._row
    }));
  });
}

function questionSheet_() {
  const ss = SpreadsheetApp.openById(secret_('SHEET_ID'));
  return ensureSheet_(ss, 'Questions', SHEET_HEADERS.Questions);
}

// The buckets a team may write for: the ones the teacher assigned, or all of them.
function teamBuckets_(team) {
  const ids = BUCKETS.map(b => b.id);
  const mine = (team.buckets || []).filter(b => ids.includes(b));
  return mine.length ? mine : ids;
}

// A question as its authors see it (everything, with the image).
function questionForTeam_(q) {
  return {
    id: q.id, bucket: q.bucket, level: q.level, title: q.title, text: q.text, code: q.code,
    image: q.image ? questionImage_(q) : '', answer: q.answer, alsoAccept: q.alsoAccept,
    hints: q.hints, solution: q.solution, status: q.status, updated: q.updated
  };
}

function questionImage_(q) {
  if (!q.image) return '';
  const key = 'qimg:' + q.image;
  let img = cacheBigGet_(key);
  if (img === null) {
    img = DriveApp.getFileById(q.image).getBlob().getDataAsString();
    cacheBigPut_(key, img, 21600);
  }
  return img;
}

// Is this guess right? Case and spaces don't matter; "also accept" is a comma-separated list.
function isRightAnswer_(q, guess) {
  const g = normalize_(guess);
  if (!g) return false;
  return [q.answer].concat(q.alsoAccept.split(',')).some(a => normalize_(a) !== '' && normalize_(a) === g);
}

// ---------- the team area ----------

// q: { id (empty = new), bucket, level, title, text, code, image ('keep' | '' | data URL),
//      answer, alsoAccept, hints: [..], solution }
function saveQuestion(code, q) {
  const team = requireTeam_(code);
  if (settings_().freezeRooms) throw new Error('כתיבת השאלות נסגרה');
  q = q || {};
  const clean = (v, max) => String(v === undefined || v === null ? '' : v).trim().slice(0, max);
  const v = {
    bucket: clean(q.bucket, 10),
    level: Number(q.level),
    title: clean(q.title, 60),
    text: clean(q.text, 1500),
    code: String(q.code || '').replace(/\s+$/, '').slice(0, 3000),
    answer: clean(q.answer, 60),
    alsoAccept: clean(q.alsoAccept, 120),
    hints: (q.hints || []).map(h => clean(h, 300)).filter(Boolean).slice(0, 3),
    solution: String(q.solution || '').replace(/\s+$/, '').slice(0, 5000)
  };
  const existing = q.id ? questions_().find(x => x.id === String(q.id) && x.team === team.id) : null;
  if (!teamBuckets_(team).includes(v.bucket) && !(existing && existing.bucket === v.bucket)) {
    throw new Error('בחרו קטגוריה מהרשימה');     // (a question keeps its bucket even if the teacher changed the team's buckets)
  }
  if (![1, 2, 3].includes(v.level)) throw new Error('בחרו רמה: 1, 2 או 3');
  if (!v.title) throw new Error('חסרה כותרת');
  if (!v.text) throw new Error('חסר נוסח השאלה');
  if (!v.answer) throw new Error('חסרה התשובה');
  if (v.answer.length > 40 || /\s.*\s.*\s/.test(v.answer)) throw new Error('התשובה צריכה להיות קצרה: מילה, מספר או מספר שורה');
  if (!v.hints.length) throw new Error('צריך לפחות רמז אחד');
  if (v.bucket === 'codes' && !v.code.trim()) throw new Error('חסרה ההודעה המוצפנת');
  if (v.bucket === 'read' && !v.code.trim()) throw new Error('חסר הקוד');
  if (v.bucket === 'logic') v.code = '';
  if (v.bucket === 'solve' && !v.solution) throw new Error('בשאלת "פותרים עם קוד" מצרפים גם את התוכנית שחישבה את התשובה');
  const image = String(q.image === undefined ? 'keep' : q.image);
  if (image !== 'keep' && image !== '') {
    if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(image)) throw new Error('התמונה לא תקינה');
    if (image.length > QUESTION_IMAGE_MAX) throw new Error('התמונה גדולה מדי');
  }

  withLock_(() => {
    const sh = questionSheet_();
    const mine = readRows_('Questions').filter(r => String(r.team) === team.id);
    let row = q.id ? mine.find(r => String(r.id) === String(q.id)) : null;
    if (q.id && !row) throw new Error('השאלה לא נמצאה');
    if (!row && mine.length >= MAX_QUESTIONS) throw new Error('אפשר לכתוב עד ' + MAX_QUESTIONS + ' שאלות');

    let id = row ? String(row.id) : '';
    if (!id) {
      const used = mine.map(r => String(r.id));
      for (let n = 1; !id; n++) if (!used.includes(team.id + '-' + n)) id = team.id + '-' + n;
    }

    let imageId = row ? String(row.image || '') : '';
    if (image === '') {
      imageId = '';
    } else if (image !== 'keep') {
      if (imageId) {
        DriveApp.getFileById(imageId).setContent(image);
        CacheService.getScriptCache().remove('qimg:' + imageId + ':n');
      } else {
        imageId = DriveApp.getFolderById(secret_('FOLDER_ID'))
          .createFile('question-' + id + '.txt', image, MimeType.PLAIN_TEXT).getId();
      }
    }

    const values = {
      id, team: team.id, bucket: v.bucket, level: v.level, title: cellText_(v.title), text: cellText_(v.text),
      code: cellText_(v.code), image: imageId, answer: cellText_(v.answer), alsoAccept: cellText_(v.alsoAccept),
      hint1: cellText_(v.hints[0] || ''), hint2: cellText_(v.hints[1] || ''), hint3: cellText_(v.hints[2] || ''),
      solution: cellText_(v.solution), status: row ? String(row.status || 'live') : 'live', updated: new Date()
    };
    if (row) {
      Object.keys(values).forEach(h => setCell_('Questions', row._row, h, values[h]));
    } else {
      sh.appendRow(SHEET_HEADERS.Questions.map(h => values[h] === undefined ? '' : values[h]));
    }
  });
  uncache_('questions');
  return teamView_(team);
}

function deleteQuestion(code, id) {
  const team = requireTeam_(code);
  if (settings_().freezeRooms) throw new Error('כתיבת השאלות נסגרה');
  withLock_(() => {
    const row = readRows_('Questions').find(r => String(r.id) === String(id) && String(r.team) === team.id);
    if (!row) throw new Error('השאלה לא נמצאה');
    questionSheet_().deleteRow(row._row);
  });
  uncache_('questions');
  return teamView_(team);
}

// For teamView_: the team's questions, its buckets, and the limits.
function teamQuestionsView_(team) {
  return {
    buckets: BUCKETS.filter(b => teamBuckets_(team).includes(b.id)),
    allBuckets: BUCKETS,
    max: MAX_QUESTIONS,
    list: questions_().filter(q => q.team === team.id).map(questionForTeam_)
  };
}

// ---------- the teacher page ----------

function adminQuestionsData_() {
  const names = Object.fromEntries(teams_().map(t => [t.id, t.name]));
  return questions_().map(q => Object.assign({}, q, { teamName: names[q.team] || q.team, hasImage: !!q.image, image: undefined }));
}

function adminGetQuestionImage(code, id) {
  requireAdmin_(code);
  const q = questions_().find(x => x.id === id);
  return q ? questionImage_(q) : '';
}

// status: 'live' or 'hidden' (a hidden question never goes into a room)
function adminSetQuestionStatus(code, id, status) {
  requireAdmin_(code);
  const q = questions_().find(x => x.id === id);
  if (!q) throw new Error('השאלה לא נמצאה');
  setCell_('Questions', q.row, 'status', status === 'hidden' ? 'hidden' : 'live');
  uncache_('questions');
  return adminGetData(code);
}

// buckets: an array of bucket ids ([] = the team may write for every bucket)
function adminSetTeamBuckets(code, teamId, buckets) {
  requireAdmin_(code);
  const t = teamById_(teamId);
  if (!t) throw new Error('אין צוות ' + teamId);
  const ids = BUCKETS.map(b => b.id);
  addMissingHeaders_(sheet_('Teams'), SHEET_HEADERS.Teams);
  setCell_('Teams', t.row, 'buckets', (buckets || []).filter(b => ids.includes(b)).join(','));
  uncache_('teams');
  return adminGetData(code);
}

// Every team gets 2 buckets, in turn: so each bucket gets about the same number of questions.
function adminAutoBuckets(code) {
  requireAdmin_(code);
  addMissingHeaders_(sheet_('Teams'), SHEET_HEADERS.Teams);
  withLock_(() => {
    teams_().forEach((t, i) => {
      const b = [BUCKETS[i % 4].id, BUCKETS[(i + 1) % 4].id];
      setCell_('Teams', t.row, 'buckets', b.join(','));
    });
  });
  uncache_('teams');
  return adminGetData(code);
}
