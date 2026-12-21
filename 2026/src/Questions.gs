/**
 * ESCAPE-RACE QUESTIONS
 *
 * Each team writes questions on the day (the teacher can set a limit; authors' points count up to 3), in a form in the team area (no HTML, no AI).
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
      answerType: String(q.answerType || '') === 'expr' ? 'expr' : 'text', numbers: String(q.numbers || ''),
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
    hints: q.hints, solution: q.solution, status: q.status, updated: q.updated,
    answerType: q.answerType, numbers: q.numbers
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
  if (q.answerType === 'expr') return checkExpr_(guess, q.numbers, q.answer).ok;
  const g = normalize_(guess);
  if (!g) return false;
  return [q.answer].concat(q.alsoAccept.split(',')).some(a => normalize_(a) !== '' && normalize_(a) === g);
}

// ---------- "expression" answers (like the 24 game) ----------
// The question gives numbers and a target. Any expression is right if it uses exactly those numbers,
// each once, only + − × ÷ and parentheses, and comes out to the target. Exact fractions, no rounding.
// Returns { ok, why } (why: a message for the solvers when it isn't right).

function parseNumbers_(text) {
  return String(text || '').split(/[\s,]+/).filter(Boolean);
}

function fraction_(str) {                      // "1.5" -> {n: 3, d: 2}
  if (!/^\d+(\.\d+)?$/.test(str)) return null;
  const [a, b = ''] = str.split('.');
  return reduce_({ n: Number(a + b), d: Math.pow(10, b.length) });
}
function gcd_(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; }
function reduce_(f) { const g = gcd_(f.n, f.d); const s = f.d < 0 ? -1 : 1; return { n: s * f.n / g, d: s * f.d / g }; }
function key_(f) { return f.n + '/' + f.d; }

function checkExpr_(guess, numbersText, targetText) {
  const s = String(guess || '')
    .replace(/[×xX·∙]/g, '*').replace(/[÷:]/g, '/').replace(/[−–—‐]/g, '-')
    .replace(/[‎‏‪-‮]/g, '').replace(/\s+/g, '');
  if (!s) return { ok: false, why: 'כתבו תרגיל' };
  const bad = s.match(/[^0-9.+\-*/()]/);
  if (bad) return { ok: false, why: 'בתרגיל יש סימן שלא מותר: ' + bad[0] + '. מותר רק + − × ÷ וסוגריים.' };

  let i = 0;
  const used = [];
  const fail = why => { throw new Error(why); };
  const number = () => {
    const m = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (!m) fail(i < s.length && s[i] === '-' ? 'אין מספרים שליליים: רק המספרים שבשאלה' : 'התרגיל לא שלם');
    i += m[0].length;
    const f = fraction_(m[0]);
    used.push(key_(f));
    return f;
  };
  const factor = () => {
    if (s[i] === '(') {
      i++;
      const v = expr();
      if (s[i] !== ')') fail('הסוגריים לא מאוזנים');
      i++;
      return v;
    }
    return number();
  };
  const term = () => {
    let v = factor();
    while (s[i] === '*' || s[i] === '/') {
      const op = s[i++];
      const w = factor();
      if (op === '*') v = reduce_({ n: v.n * w.n, d: v.d * w.d });
      else { if (w.n === 0) fail('חילוק באפס'); v = reduce_({ n: v.n * w.d, d: v.d * w.n }); }
    }
    return v;
  };
  const expr = () => {
    let v = term();
    while (s[i] === '+' || s[i] === '-') {
      const op = s[i++];
      const w = term();
      v = reduce_({ n: op === '+' ? v.n * w.d + w.n * v.d : v.n * w.d - w.n * v.d, d: v.d * w.d });
    }
    return v;
  };

  let value;
  try {
    value = expr();
    if (i < s.length) fail(s[i] === ')' ? 'הסוגריים לא מאוזנים' : 'התרגיל לא תקין');
  } catch (e) {
    return { ok: false, why: e.message };
  }

  const given = parseNumbers_(numbersText).map(fraction_).filter(Boolean).map(key_).sort();
  if (used.slice().sort().join(' ') !== given.join(' ')) {
    return { ok: false, why: 'צריך להשתמש בכל המספרים ' + parseNumbers_(numbersText).join(', ') + ', כל אחד בדיוק פעם אחת' };
  }
  const target = fraction_(String(targetText).trim());
  if (!target || key_(value) !== key_(target)) {
    const shown = value.d === 1 ? String(value.n) : value.n + '/' + value.d;
    return { ok: false, why: 'התרגיל יוצא ' + shown + ', לא ' + targetText };
  }
  return { ok: true, why: '' };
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
    solution: String(q.solution || '').replace(/\s+$/, '').slice(0, 5000),
    answerType: q.answerType === 'expr' ? 'expr' : 'text',
    numbers: parseNumbers_(q.numbers).join(', ').slice(0, 60)
  };
  if (v.answerType === 'expr' && v.bucket !== 'logic') v.answerType = 'text';
  const existing = q.id ? questions_().find(x => x.id === String(q.id) && x.team === team.id) : null;
  if (!teamBuckets_(team).includes(v.bucket) && !(existing && existing.bucket === v.bucket)) {
    throw new Error('בחרו קטגוריה מהרשימה');     // (a question keeps its bucket even if the teacher changed the team's buckets)
  }
  if (![1, 2, 3].includes(v.level)) throw new Error('בחרו רמה: 1, 2 או 3');
  if (!v.title) throw new Error('חסרה כותרת');
  if (!v.text) throw new Error('חסר נוסח השאלה');
  if (v.answerType === 'expr') {
    const nums = parseNumbers_(v.numbers);
    if (nums.length < 2 || nums.length > 6 || nums.some(n => !fraction_(n))) throw new Error('כתבו 2–6 מספרים (חיוביים), מופרדים בפסיקים');
    if (!fraction_(v.answer)) throw new Error('חסר המספר שצריך להגיע אליו');
    if (!v.solution.trim()) throw new Error('כתבו את הפתרון שלכם כתרגיל, כדי לוודא שהשאלה פתירה');
    const check = checkExpr_(v.solution, v.numbers, v.answer);
    if (!check.ok) throw new Error('הפתרון שלכם לא עובד: ' + check.why);
    v.alsoAccept = '';
  } else {
    v.numbers = '';
    if (!v.answer) throw new Error('חסרה התשובה');
    if (v.answer.length > 40 || /\s.*\s.*\s/.test(v.answer)) throw new Error('התשובה צריכה להיות קצרה: מילה, מספר או מספר שורה');
  }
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
    if (!q.id) {   // a double click on "save": the same new question again → update it, don't add a copy
      row = mine.find(r => String(r.bucket) === v.bucket && String(r.title) === v.title && String(r.text) === v.text) || null;
    }
    if (q.id && !row) throw new Error('השאלה לא נמצאה');
    const max = settings_().maxQuestions;
    if (!row && max && mine.length >= max) throw new Error('אפשר לכתוב עד ' + max + ' שאלות');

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
      solution: cellText_(v.solution), status: row ? String(row.status || 'live') : 'live', updated: new Date(),
      answerType: v.answerType, numbers: cellText_(v.numbers)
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
    deleteRows_(questionSheet_(), row._row, 1);
  });
  uncache_('questions');
  return teamView_(team);
}

// The authors try an answer to their own question: nothing is saved or counted.
function teamCheckAnswer(code, id, guess) {
  const team = requireTeam_(code);
  const q = questions_().find(x => String(x.id) === String(id) && x.team === team.id);
  if (!q) throw new Error('השאלה לא נמצאה');
  if (!String(guess || '').trim()) return { ok: false, why: 'צריך לכתוב תשובה' };
  if (q.answerType === 'expr') return checkExpr_(guess, q.numbers, q.answer);
  return { ok: isRightAnswer_(q, guess), why: '' };
}

// For teamView_: the team's questions, its buckets, and the limits.
function teamQuestionsView_(team) {
  return {
    buckets: BUCKETS.filter(b => teamBuckets_(team).includes(b.id)),
    allBuckets: BUCKETS,
    max: settings_().maxQuestions,           // 0 = no limit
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
