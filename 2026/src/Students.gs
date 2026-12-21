/**
 * STUDENTS AND THE LIVE TEAM DRAW ("גלגל המזל")
 *
 * The teacher fills the Students tab (or makes demo students). Each student has a
 * level (1–3) and an optional tag (coder / creative / leader): TEACHER ONLY. The big screen and
 * everything students can see never get them: the screen gets no levels, no tags and no pots.
 *
 * POTS (like the World Cup draw): the students are sorted by strength and cut into 5 pots,
 * one pot per team member. Every team gets exactly one student from each pot, so the teams come out balanced.
 *
 * ROUNDS are NOT pots: the students are cut into 5 random rounds of mixed levels, so the wheel never
 * shows a group of "strong" or "weak" students. Round by round, the wheel picks a random student.
 * The student goes to a RANDOM team that has no one from the student's pot yet and keeps the rules:
 *   - classes are spread: no two from the same class (or, for a class bigger than the number of teams,
 *     at most class size ÷ teams, rounded up)
 *   - at most 3 from the same grade (more only if a grade is too big for that)
 *   - at most 4 of the same gender (when the gender is filled in)
 * The teams are tried in a random order; one that breaks a rule is skipped on screen (it flashes red).
 * A saved plan (the 'plan' column) always holds a way to finish the whole draw without breaking a rule.
 * A student goes to a random team only if the draw can still be finished after it; otherwise to the plan's team.
 * If there's no way to keep all the rules, the first free team gets the student anyway.
 * At the end, "יצירת צוותים" turns the draw into real teams with codes.
 */

const TEAM_SIZE = 5;

const DRAW_SLOTS = [
  ['🦊', 'השועלים'], ['🐙', 'התמנונים'], ['🚀', 'הטילים'], ['🦉', 'הינשופים'], ['🐉', 'הדרקונים'],
  ['⚡', 'הברקים'], ['🐺', 'הזאבים'], ['🦁', 'האריות'], ['🐬', 'הדולפינים'], ['🦅', 'הנשרים'],
  ['🌋', 'הרי הגעש'], ['🤖', 'הרובוטים'], ['👾', 'הפולשים'], ['🐝', 'הדבורים'], ['🦈', 'הכרישים'],
  ['🐢', 'הצבים'], ['🦄', 'החדי־קרן'], ['🌵', 'הקקטוסים'], ['🐧', 'הפינגווינים'], ['🦖', 'הדינוזאורים'],
  ['🔥', 'הלהבות'], ['🧊', 'הקרחונים'], ['🎲', 'הקוביות'], ['🍕', 'הפיצות'], ['🌈', 'הקשתות']
];

const TAGS = { coder: '⌨️ מתכנת/ת', creative: '🎨 יצירתי/ת', leader: '🎤 מוביל/ה' };

function gradeName_(g) {
  return { 10: 'י׳', 11: 'י״א', 12: 'י״ב' }[Number(g)] || String(g);
}

// The tab is made the first time it's needed (older setups don't have it). After that: no extra work.
function studentSheet_() {
  return sheet_('Students') || ensureSheet_(SpreadsheetApp.openById(secret_('SHEET_ID')), 'Students', SHEET_HEADERS.Students);
}

function students_() {
  studentSheet_();
  return readRows_('Students').filter(s => s.id).map(s => ({
    id: String(s.id), name: String(s.name), grade: Number(s.grade) || '', class: String(s.class || ''),
    gender: String(s.gender || ''), level: Number(s.level) || 2, tag: String(s.tag || ''),
    pot: Number(s.pot) || 0, slot: Number(s.slot) || 0, drawOrder: Number(s.drawOrder) || 0,
    plan: Number(s.plan) || 0, round: Number(s.round) || 0, row: s._row
  }));
}

// Replaces all the rows of the Students tab (2 calls, fast even for 100 students).
function writeStudents_(list) {
  const sh = studentSheet_();
  const h = SHEET_HEADERS.Students;
  // Clear the old rows (never delete them: Sheets refuses to delete every row under the frozen header)
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(h.length, sh.getLastColumn())).clearContent();
  if (list.length) sh.getRange(2, 1, list.length, h.length).setValues(list.map(s => h.map(k => {
    const v = s[k] === undefined || s[k] === null ? '' : s[k];
    return typeof v === 'string' ? cellText_(v) : v;
  })));
}

function teamCount_(n) { return Math.max(1, Math.ceil(n / TEAM_SIZE)); }

// Strongest first: level, then coders, then the older grades. Cut into TEAM_SIZE pots.
// The pot NUMBERS are shuffled: the levels are secret, so "round 1" on the big screen
// must not mean "the strongest students".
function computePots_(list) {
  const score = s => s.level * 10 + (s.tag === 'coder' ? 4 : 0) + (s.tag === 'leader' ? 1 : 0)
                     + ((Number(s.grade) || 10) - 10) * 2 + Math.random();
  const per = teamCount_(list.length);
  const chunks = Math.ceil(list.length / per);
  const order = [];
  for (let i = 1; i <= chunks; i++) order.splice(Math.floor(Math.random() * (order.length + 1)), 0, i);
  list.map(s => [score(s), s]).sort((a, b) => b[0] - a[0])
      .forEach(([, s], i) => { s.pot = order[Math.floor(i / per)]; });
  return makeRounds_(list);
}

// The rounds on the big screen: random groups of mixed levels (as many rounds as pots, same sizes).
function makeRounds_(list) {
  const per = teamCount_(list.length);
  shuffle_(list.slice()).forEach((s, i) => { s.round = Math.floor(i / per) + 1; });
  return list;
}

function drawStarted_(list) { return list.some(s => s.slot); }

function slots_(n) {
  const out = [];
  for (let i = 0; i < teamCount_(n); i++) {
    const [icon, name] = DRAW_SLOTS[i % DRAW_SLOTS.length];
    out.push({ n: i + 1, icon, name: i < DRAW_SLOTS.length ? name : name + ' ' + (Math.floor(i / DRAW_SLOTS.length) + 1),
               hue: Math.round(i * 360 / Math.min(teamCount_(n), DRAW_SLOTS.length)) });
  }
  return out;
}

// ---------- the teacher page ----------

function adminGetStudents(code) {
  requireAdmin_(code);
  const list = students_();
  return { students: list, slots: slots_(list.length), tags: TAGS, started: drawStarted_(list),
           teamSize: TEAM_SIZE, drawn: list.filter(s => s.slot).length };
}

const DEMO_BOYS = ['איתי', 'עומר', 'נועם', 'יונתן', 'אורי', 'דניאל', 'אריאל', 'רועי', 'אלון', 'יואב', 'עידו', 'תומר',
  'איתן', 'גיא', 'אמיר', 'בן', 'עמית', 'יהונתן', 'שגיא', 'ליאור', 'אסף', 'נדב', 'רז', 'יובל', 'הראל', 'אביב', 'מתן', 'שחר'];
const DEMO_GIRLS = ['נועה', 'מאיה', 'תמר', 'שירה', 'יעל', 'אביגיל', 'הילה', 'רוני', 'ליה', 'עדי', 'מיכל', 'אלה',
  'טליה', 'נגה', 'שקד', 'אגם', 'הדר', 'ליבי', 'רוני', 'אור', 'דנה', 'גאיה', 'מיקה', 'אמה', 'סתיו', 'עלמה', 'יהלי', 'זוהר'];
const DEMO_LAST = ['כהן', 'לוי', 'מזרחי', 'פרץ', 'ביטון', 'אברהם', 'פרידמן', 'אזולאי', 'דהן', 'שפירא', 'גולן', 'רוזן',
  'בן דוד', 'אוחיון', 'קפלן', 'וייס', 'שמש', 'ברק', 'חדד', 'סגל', 'נחום', 'טל', 'אדלר', 'גבאי', 'ששון', 'הרשקוביץ'];

// 100 made-up students, to try the draw. Replaces the Students tab.
function adminDemoStudents(code, count) {
  requireAdmin_(code);
  const n = Math.min(200, Math.max(5, Number(count) || 100));
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const used = {};
  const list = [];
  for (let i = 0; i < n; i++) {
    const r = Math.random();
    const grade = r < 0.45 ? 10 : r < 0.75 ? 11 : 12;
    const classes = grade === 10 ? 3 : 2;
    const gender = Math.random() < 0.5 ? 'ב' : 'נ';
    let name;
    do { name = pick(gender === 'ב' ? DEMO_BOYS : DEMO_GIRLS) + ' ' + pick(DEMO_LAST); } while (used[name]);
    used[name] = 1;
    const l = Math.random() + (grade - 10) * 0.12;
    const level = l < 0.25 ? 1 : l < 0.78 ? 2 : 3;
    const t = Math.random();
    const tag = t < 0.12 + level * 0.07 ? 'coder' : t < 0.42 ? 'creative' : t < 0.55 ? 'leader' : '';
    list.push({ id: 's' + String(i + 1).padStart(3, '0'), name, grade,
                class: { 10: 'י', 11: 'יא', 12: 'יב' }[grade] + (1 + Math.floor(Math.random() * classes)), gender, level, tag,
                slot: '', drawOrder: '' });
  }
  withLock_(() => writeStudents_(computePots_(list)));
  return adminGetStudents(code);
}

// Pasted from a sheet, one student per line (tabs or | between the fields):
//   name | grade | class | gender | level | tag
// grade: 10/11/12 or י/יא/יב · gender: ב/נ (optional) · level 1–3 (default 2) · tag: coder/creative/leader or ⌨️/🎨/🎤
function adminImportStudents(code, text) {
  requireAdmin_(code);
  const gradeOf = g => {
    g = String(g || '').replace(/["'׳״\s]/g, '');
    return { 'י': 10, 'יא': 11, 'יב': 12 }[g] || Number(g) || '';
  };
  const tagOf = t => {
    t = String(t || '').trim().toLowerCase();
    if (!t) return '';
    if (TAGS[t]) return t;
    if (/⌨|מתכנת|קוד/.test(t)) return 'coder';
    if (/🎨|יציר|עיצוב/.test(t)) return 'creative';
    if (/🎤|מוביל|מנהיג/.test(t)) return 'leader';
    return '';
  };
  const list = [];
  String(text || '').split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
    const f = line.split(/\t|\|/).map(x => x.trim());
    if (!f[0] || /^(שם|name)$/i.test(f[0])) return;              // skip a header row
    list.push({ id: 's' + String(list.length + 1).padStart(3, '0'), name: f[0].slice(0, 40), grade: gradeOf(f[1]),
                class: (f[2] || '').slice(0, 10), gender: /^(ב|בן|m|male)$/i.test(f[3] || '') ? 'ב' : /^(נ|בת|f|female)$/i.test(f[3] || '') ? 'נ' : '',
                level: Math.min(3, Math.max(1, Number(f[4]) || 2)), tag: tagOf(f[5]), slot: '', drawOrder: '' });
  });
  if (!list.length) throw new Error('לא נמצאו תלמידים בטקסט');
  withLock_(() => writeStudents_(computePots_(list)));
  return adminGetStudents(code);
}

// field: level, tag, gender, grade, class, name, pot
function adminUpdateStudent(code, id, field, value) {
  requireAdmin_(code);
  if (!['level', 'tag', 'gender', 'grade', 'class', 'name', 'pot'].includes(field)) throw new Error('שדה לא מוכר');
  withLock_(() => {
    const list = students_();
    const s = list.find(x => x.id === id);
    if (!s) throw new Error('התלמיד לא נמצא');
    if (field === 'pot' && drawStarted_(list)) throw new Error('ההגרלה כבר התחילה: קודם צריך לאפס אותה');
    s[field] = ['level', 'grade', 'pot'].includes(field) ? Number(value) || '' : String(value || '');
    writeStudents_(list);
  });
  return adminGetStudents(code);
}

function adminDeleteStudent(code, id) {
  requireAdmin_(code);
  withLock_(() => writeStudents_(students_().filter(s => s.id !== id)));
  return adminGetStudents(code);
}

function adminComputePots(code) {
  requireAdmin_(code);
  withLock_(() => {
    const list = students_();
    if (drawStarted_(list)) throw new Error('ההגרלה כבר התחילה: קודם צריך לאפס אותה');
    writeStudents_(computePots_(list));
  });
  return adminGetStudents(code);
}

// ---------- the draw (the big screen) ----------

// What the big screen may see: no levels, no tags.
function drawState_(list) {
  list = list || students_();
  const rounds = [...new Set(list.map(s => s.round))].filter(Boolean).sort((a, b) => a - b);
  const left = list.filter(s => !s.slot);
  return {
    students: list.map(s => ({ id: s.id, name: s.name, grade: gradeName_(s.grade), class: s.class, round: s.round,
                               slot: s.slot, drawOrder: s.drawOrder })),
    slots: slots_(list.length), rounds,
    round: left.length ? Math.min(...left.map(s => s.round)) : 0,  // the round being drawn now; 0 = done
    drawn: list.length - left.length, total: list.length
  };
}

function getDraw(code) {
  requireAdmin_(code);
  return withLock_(() => drawState_(withRounds_(students_())));
}

// Students saved before rounds existed: give them rounds (only the ones not drawn yet).
function withRounds_(list) {
  if (list.every(s => s.round)) return list;
  const per = teamCount_(list.length);
  shuffle_(list.filter(s => !s.round)).forEach((s, i) => { s.round = 100 + Math.floor(i / per); });
  writeStudents_(list);
  return list;
}

// The most a team may have from one class / grade / gender: spread evenly, so a class bigger than the
// number of teams is still possible (a class of 25 and 20 teams: up to 2 from it in a team).
let CAPS_ = null;
function caps_(list) {
  const teams = teamCount_(list.length), count = key => {
    const c = {};
    list.forEach(m => { if (m[key]) c[m[key]] = (c[m[key]] || 0) + 1; });
    return c;
  };
  const cap = (key, least) => Object.fromEntries(Object.entries(count(key)).map(([k, n]) => [k, Math.max(least, Math.ceil(n / teams))]));
  CAPS_ = { class: cap('class', 1), grade: cap('grade', 3), gender: cap('gender', TEAM_SIZE - 1) };
}

// The rules a team must keep to get student s. Returns '' or why not.
function ruleBreak_(team, s) {
  const c = CAPS_ || { class: {}, grade: {}, gender: {} };
  const has = key => team.filter(m => m[key] === s[key]).length;
  if (s.class && has('class') >= (c.class[s.class] || 1))
    return c.class[s.class] > 1 ? 'כבר ' + c.class[s.class] + ' מ' + s.class : 'כבר יש בקבוצה תלמיד/ה מ' + s.class;
  if (s.grade && has('grade') >= (c.grade[s.grade] || 3)) return 'כבר ' + has('grade') + ' מ' + gradeName_(s.grade);
  if (s.gender && has('gender') >= (c.gender[s.gender] || TEAM_SIZE - 1))
    return 'כבר ' + has('gender') + (s.gender === 'ב' ? ' בנים' : ' בנות');
  return '';
}

// Gives every student in `people` a different team from `teams` with no rule broken, if possible.
// Returns the team of each person, or null. (Bipartite matching, Kuhn's algorithm: 20 × 20 is instant.)
function matchTeams_(people, teams, members) {
  if (people.length > teams.length) return null;
  const ok = people.map(p => teams.map(n => !ruleBreak_(members(n), p)));
  const owner = teams.map(() => -1);
  const tryPerson = (i, seen) => {
    for (let j = 0; j < teams.length; j++) {
      if (!ok[i][j] || seen[j]) continue;
      seen[j] = true;
      if (owner[j] < 0 || tryPerson(owner[j], seen)) { owner[j] = i; return true; }
    }
    return false;
  };
  if (!people.every((p, i) => tryPerson(i, []))) return null;
  const out = [];
  owner.forEach((i, j) => { if (i >= 0) out[i] = teams[j]; });
  return out;
}

// Can the whole rest of the draw (every student not drawn yet) still be done without breaking a rule?
// Tries a few random completions, pot by pot. Used as a look-ahead before each placement.
function canComplete_(list, tries) {
  const slots = slots_(list.length).map(t => t.n);
  const pots = [...new Set(list.filter(m => !m.slot).map(m => m.pot))].sort((a, b) => a - b);
  for (let t = 0; t < tries; t++) {
    const byTeam = {};
    list.forEach(m => { if (m.slot) (byTeam[m.slot] = byTeam[m.slot] || []).push(m); });
    const members = n => byTeam[n] || [];
    const ok = (t % 2 ? shuffle_(pots.slice()) : pots).every(p => {     // every other try: the pots in a random order
      const people = shuffle_(list.filter(m => !m.slot && m.pot === p));
      const open = shuffle_(slots.filter(n => members(n).length < TEAM_SIZE && !members(n).some(m => m.pot === p)));
      const got = matchTeams_(people, open, members);
      if (!got) return false;
      people.forEach((m, i) => (byTeam[got[i]] = byTeam[got[i]] || []).push(m));
      return true;
    });
    if (ok) {                                      // the plan: student id -> team
      const plan = {};
      Object.keys(byTeam).forEach(n => byTeam[n].forEach(m => { if (!m.slot) plan[m.id] = Number(n); }));
      return plan;
    }
  }
  return null;
}

// Does the saved plan still work? (Every student not drawn yet has a team in it, and no team breaks a rule.)
function planOk_(list) {
  const byTeam = {};
  for (const m of list) {
    const n = m.slot || m.plan;
    if (!n) return false;
    (byTeam[n] = byTeam[n] || []).push(m);
  }
  return Object.values(byTeam).every(team => team.length <= TEAM_SIZE &&
    new Set(team.map(m => m.pot)).size === team.length &&
    team.every((m, i) => !ruleBreak_(team.slice(0, i), m)));
}

// Draws one student from the current pot (in memory). Returns the event, or null when all are drawn.
function drawOne_(list) {
  caps_(list);
  const left = list.filter(s => !s.slot);
  if (!left.length) return null;
  // Keep a valid plan for everyone not drawn yet. Then the rules can never get stuck.
  let planned = planOk_(list);
  if (!planned) {
    const plan = canComplete_(list, 300) || canComplete_(list, 1500);   // rare hard cases: try harder
    list.forEach(m => { m.plan = m.slot ? m.slot : plan ? plan[m.id] : 0; });
    planned = !!plan;
  }
  const round = Math.min(...left.map(s => s.round));
  const inRound = left.filter(s => s.round === round);
  const s = inRound[Math.floor(Math.random() * inRound.length)];
  const pot = s.pot;                                              // the team must not have this pot yet
  const slots = slots_(list.length);
  const members = n => list.filter(m => m.slot === n);
  // the teams that still need someone from this pot, in a random order: the student goes to a random team
  const open = shuffle_(slots.filter(t => { const team = members(t.n); return team.length < TEAM_SIZE && !team.some(m => m.pot === pot); })
                    .map(t => t.n));
  const skipped = [];
  let slot = 0, fallback = 0;
  for (const n of open) {
    const why = ruleBreak_(members(n), s);
    if (why) { skipped.push({ slot: n, why }); continue; }
    if (!fallback) fallback = n;
    if (planned && n === s.plan) { slot = n; break; }             // the plan already works with this team
    // Look ahead: can the whole rest of the draw still be done without breaking a rule?
    s.slot = n;
    const plan = canComplete_(list, 8);
    s.slot = 0;
    if (plan) { list.forEach(m => { if (!m.slot && m !== s) m.plan = plan[m.id]; }); slot = n; break; }
  }
  if (!slot) slot = planned ? s.plan : fallback || open[0] || slots[0].n;   // the plan's team; without a plan: keep what we can
  skipped.splice(0, skipped.length, ...skipped.filter(k => open.indexOf(k.slot) < open.indexOf(slot)));
  s.slot = s.plan = slot;
  s.drawOrder = Math.max(0, ...list.map(m => m.drawOrder || 0)) + 1;
  return { id: s.id, name: s.name, grade: gradeName_(s.grade), class: s.class, round, slot, skipped, open,
           wheel: inRound.map(m => ({ id: m.id, name: m.name })) };
}

function shuffle_(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Writes only one student's slot and drawOrder (one call: fast, so the wheel never waits long).
function writeDraw_(s, list) {
  const h = SHEET_HEADERS.Students, sh = studentSheet_();
  sh.getRange(s.row, h.indexOf('slot') + 1, 1, 2).setValues([[s.slot || '', s.drawOrder || '']]);
  if (list) {                                    // the plan column, in one call
    const last = Math.max(...list.map(m => m.row));
    const col = [];
    for (let r = 2; r <= last; r++) col.push(['']);
    list.forEach(m => { col[m.row - 2] = [m.plan || '']; });
    sh.getRange(2, h.indexOf('plan') + 1, col.length, 1).setValues(col);
  }
}

// One student (the wheel). The wheel shows the names that were in the round before this draw.
function drawNext(code) {
  requireAdmin_(code);
  return withLock_(() => {
    const list = withRounds_(students_());
    const ev = drawOne_(list);
    if (ev) writeDraw_(list.find(m => m.id === ev.id), list);
    return { event: ev, state: drawState_(list) };
  });
}

// The rest of the current round, all at once.
function drawPot(code) {
  requireAdmin_(code);
  return withLock_(() => {
    const list = withRounds_(students_());
    const left = list.filter(s => !s.slot);
    if (!left.length) return { events: [], state: drawState_(list) };
    const round = Math.min(...left.map(s => s.round));
    const events = [];
    while (list.some(s => !s.slot && s.round === round)) events.push(drawOne_(list));
    writeStudents_(list);
    return { events, state: drawState_(list) };
  });
}

function drawUndo(code) {
  requireAdmin_(code);
  return withLock_(() => {
    const list = students_();
    const last = list.filter(s => s.slot).sort((a, b) => b.drawOrder - a.drawOrder)[0];
    if (last) { last.plan = last.slot; last.slot = ''; last.drawOrder = ''; writeDraw_(last); }   // the plan stays valid
    return { undone: last ? last.name : '', state: drawState_(list) };
  });
}

function drawReset(code) {
  requireAdmin_(code);
  withLock_(() => {
    const list = students_();
    list.forEach(s => { s.slot = ''; s.drawOrder = ''; s.plan = ''; });
    writeStudents_(makeRounds_(list));                            // new random rounds
  });
  return adminGetStudents(code);
}

// The draw becomes real teams (name = the slot's name, members = the students). Existing teams with
// the same name get the new members; nothing else changes.
function adminDrawToTeams(code) {
  requireAdmin_(code);
  const list = students_();
  if (list.some(s => !s.slot)) throw new Error('ההגרלה עוד לא נגמרה');
  const lines = [];
  slots_(list.length).forEach(t => {
    const members = list.filter(s => s.slot === t.n).sort((a, b) => a.pot - b.pot).map(s => s.name).join(', ');
    const existing = teams_().find(x => x.name === t.name);
    if (existing) setCell_('Teams', existing.row, 'members', cellText_(members));
    else lines.push(t.name + ' | ' + members);
  });
  uncache_('teams', 'escape');
  return adminAddTeams(code, lines.join('\n'));
}
