/**
 * THE ESCAPE RACE
 *
 * When the race opens, every team gets a room: one question from each bucket, written by
 * other teams, with about the same total difficulty for every room. A team opens the locks
 * in any order; the door opens when every lock is open. (See cs_day_2027/ESCAPE_DESIGN.md.)
 *
 * The teacher can build the rooms before the opening (to look at them), rebuild them,
 * end the race, and reset it after a dry run: resetting clears only the rooms and the
 * race log, never the teams or the questions.
 *
 * Score (points only):
 *   +10 each open lock · +10 escaping · escape order: 1st +10, 2nd +9 … 10th +1 · −2 each hint
 *   +3 each question the team wrote that is in use (up to 3)
 *   −3 each question the team wrote that was in a room and no team solved (counted when the race ends)
 */

const POINTS = { lock: 10, escape: 10, firstOrder: 10, hint: -2, wrote: 3, maxWrote: 3, unsolved: -3 };

function raceStatus_(s) {
  if (!s.escapeOpen || Date.now() < new Date(s.escapeOpen).getTime()) return 'before';
  if (s.escapeEnd && Date.now() >= new Date(s.escapeEnd).getTime()) return 'ended';
  return 'open';
}

// ---------- rooms ----------

function rooms_() {
  const sh = SpreadsheetApp.openById(secret_('SHEET_ID')).getSheetByName('Rooms');
  if (!sh) return {};
  const out = {};
  readRows_('Rooms').forEach(r => {
    if (r.team) out[String(r.team)] = [r.q1, r.q2, r.q3, r.q4].map(String).filter(Boolean);
  });
  return out;
}

// Questions a team must not get: the ones it saw in the peer test. (Empty until the peer test exists.)
function peerSeen_(teamId) {
  return [];
}

// Builds a room for every team that has none (all: rebuild every room).
// Balanced: one question per bucket, the same total level as far as possible,
// and every question used about the same number of times.
function buildRooms_(all) {
  return withLock_(() => {
    const ss = SpreadsheetApp.openById(secret_('SHEET_ID'));
    const sh = ensureSheet_(ss, 'Rooms', SHEET_HEADERS.Rooms);
    const existing = all ? {} : rooms_();
    const pool = {};
    BUCKETS.forEach(b => pool[b.id] = questions_().filter(q => q.bucket === b.id && q.status !== 'hidden'));
    const usage = {};
    Object.values(existing).forEach(ids => ids.forEach(id => usage[id] = (usage[id] || 0) + 1));

    // the target: the average level of each bucket, added up
    const target = BUCKETS.reduce((sum, b) => {
      const qs = pool[b.id];
      return sum + (qs.length ? qs.reduce((a, q) => a + q.level, 0) / qs.length : 0);
    }, 0);

    const rows = [];
    const teams = teams_().filter(t => !existing[t.id]);
    teams.sort(() => Math.random() - 0.5);
    teams.forEach(t => {
      const banned = peerSeen_(t.id);
      const options = BUCKETS.map(b => pool[b.id].filter(q => q.team !== t.id && !banned.includes(q.id))).filter(o => o.length);
      let best = null, bestCost = Infinity;
      for (let i = 0; i < 400 && options.length; i++) {
        const pick = options.map(o => o[Math.floor(Math.random() * o.length)]);
        const level = pick.reduce((a, q) => a + q.level, 0);
        const cost = 4 * Math.abs(level - target) + pick.reduce((a, q) => a + 3 * (usage[q.id] || 0), 0) + Math.random();
        if (cost < bestCost) { best = pick; bestCost = cost; }
      }
      const ids = (best || []).map(q => q.id);
      ids.forEach(id => usage[id] = (usage[id] || 0) + 1);
      rows.push([t.id].concat(ids, ['', '', '', '']).slice(0, 5).concat([new Date()]));
    });

    if (all && sh.getLastRow() > 1) deleteRows_(sh, 2, sh.getLastRow() - 1);
    rows.forEach(r => sh.appendRow(r));
    uncache_('race');
    return rows.length;
  });
}

function raceLogSheet_() {
  const ss = SpreadsheetApp.openById(secret_('SHEET_ID'));
  return ss.getSheetByName('RaceLog') || ensureSheet_(ss, 'RaceLog', SHEET_HEADERS.RaceLog);
}

// ---------- the race state (cached: the same for everyone for a few seconds) ----------

function raceState_() {
  return cached_('race', 8, () => {
    const s = settings_();
    const status = raceStatus_(s);
    if (status !== 'before' && !Object.keys(rooms_()).length && questions_().length) buildRooms_(false);
    let rooms = rooms_();
    if (status !== 'before' && teams_().some(t => !rooms[t.id]) && questions_().length) {   // a team added late
      buildRooms_(false);
      rooms = rooms_();
    }
    const qs = Object.fromEntries(questions_().map(q => [q.id, q]));
    const logSheet = SpreadsheetApp.openById(secret_('SHEET_ID')).getSheetByName('RaceLog');
    const log = logSheet ? readRows_('RaceLog') : [];

    const teams = teams_().map(t => {
      const room = (rooms[t.id] || []).filter(id => qs[id]);
      const mine = log.filter(r => String(r.team) === t.id && room.includes(String(r.question)));
      const solved = {}, hints = {}, tries = {}, codes = {};
      mine.forEach(r => {
        const q = String(r.question);
        if (r.code) codes[q] = String(r.code);            // the last code the team shared
        if (r.kind === 'code') return;
        if (r.kind === 'hint') hints[q] = (hints[q] || 0) + 1;
        else {
          tries[q] = (tries[q] || 0) + 1;
          if (r.correct === true && !solved[q]) solved[q] = new Date(r.time).toISOString();
        }
      });
      const done = room.length > 0 && room.every(id => solved[id]);
      const escapedAt = done ? room.map(id => solved[id]).sort().pop() : '';
      return { id: t.id, name: t.name, room, solved, hints, tries, codes, escapedAt };
    });

    // escape order
    teams.filter(t => t.escapedAt).sort((a, b) => a.escapedAt < b.escapedAt ? -1 : 1)
      .forEach((t, i) => t.order = i + 1);

    // which questions were solved by someone, and which were in some room
    const solvedBy = {}, inRoom = {};
    teams.forEach(t => {
      t.room.forEach(id => inRoom[id] = true);
      Object.keys(t.solved).forEach(id => solvedBy[id] = true);
    });

    teams.forEach(t => {
      const wrote = questions_().filter(q => q.team === t.id && q.status !== 'hidden');
      const p = {
        locks: Object.keys(t.solved).length * POINTS.lock,
        escape: t.escapedAt ? POINTS.escape : 0,
        order: t.order ? Math.max(0, POINTS.firstOrder + 1 - t.order) : 0,
        hints: Object.values(t.hints).reduce((a, n) => a + n, 0) * POINTS.hint,
        wrote: Math.min(wrote.length, POINTS.maxWrote) * POINTS.wrote,
        unsolved: status === 'ended' ? wrote.filter(q => inRoom[q.id] && !solvedBy[q.id]).length * POINTS.unsolved : 0
      };
      t.points = p;
      t.total = Object.values(p).reduce((a, n) => a + n, 0);
    });

    return { status, opensAt: s.escapeOpen, endsAt: s.escapeEnd, teams };
  });
}

// The public score table: no answers, no questions.
function raceBoard_(state) {
  return state.teams
    .map(t => ({ id: t.id, name: t.name, total: t.total, points: t.points,
                 locks: Object.keys(t.solved).length, size: t.room.length,
                 hints: Object.values(t.hints).reduce((a, n) => a + n, 0),
                 escaped: !!t.escapedAt, order: t.order || 0,
                 minutes: t.escapedAt && state.opensAt ? Math.round((new Date(t.escapedAt) - new Date(state.opensAt)) / 60000) : null }))
    .sort((a, b) => (b.total - a.total) || ((a.order || 99) - (b.order || 99)) || (b.locks - a.locks));
}

// ---------- the team's race page ----------

function raceLogin(code) {
  const team = requireTeam_(code);
  return { name: team.name, token: makeToken_(team.id, 'race') };
}

function raceTeam_(token) {
  const id = who_(token, 'race').team;
  if (!id) throw new Error('קודם נכנסים עם קוד הצוות');
  return id;
}

// Everything the race page shows. token: from raceLogin (or nothing: the score table only).
function getRace(token) {
  const state = raceState_();
  const me = who_(token, 'race').team || null;
  const out = { status: state.status, opensAt: state.opensAt, endsAt: state.endsAt,
                board: raceBoard_(state), me: null, room: [] };
  if (!me) return out;
  const t = state.teams.find(x => x.id === me);
  out.me = { id: me, name: t.name, total: t.total, points: t.points, order: t.order || 0, escaped: !!t.escapedAt };
  if (state.status === 'before') return out;          // the questions stay hidden until the opening
  const qs = Object.fromEntries(questions_().map(q => [q.id, q]));
  out.room = t.room.map(id => {
    const q = qs[id];
    const b = BUCKETS.find(x => x.id === q.bucket) || { icon: '❔', name: q.bucket };
    const used = t.hints[id] || 0;
    return { id, bucket: q.bucket, icon: b.icon, bucketName: b.name, level: q.level, title: q.title, text: q.text,
             code: q.code, hasImage: !!q.image, hintsTotal: q.hints.length, hints: q.hints.slice(0, used),
             expr: q.answerType === 'expr' ? { numbers: parseNumbers_(q.numbers), target: q.answer } : null,
             solved: !!t.solved[id], tries: t.tries[id] || 0, myCode: t.codes[id] || '' };
  });
  return out;
}

function raceImage(token, qid) {
  const me = raceTeam_(token);
  const t = raceState_().teams.find(x => x.id === me);
  if (!t || !t.room.includes(qid)) throw new Error('השאלה לא בחדר שלכם');
  const q = questions_().find(x => x.id === qid);
  return q ? questionImage_(q) : '';
}

// code: optional, "solve with code" questions: the program the team used
function raceAnswer(token, qid, guess, code) {
  const me = raceTeam_(token);
  const state = raceState_();
  if (state.status === 'before') throw new Error('המרוץ עוד לא התחיל');
  if (state.status === 'ended') throw new Error('המרוץ נגמר');
  const t = state.teams.find(x => x.id === me);
  if (!t.room.includes(qid)) throw new Error('השאלה לא בחדר שלכם');
  if (t.solved[qid]) return getRace(token);
  const q = questions_().find(x => x.id === qid);
  const check = q.answerType === 'expr' ? checkExpr_(guess, q.numbers, q.answer) : { ok: isRightAnswer_(q, guess), why: '' };
  const correct = check.ok;
  code = q.bucket === 'solve' ? String(code || '').replace(/\s+$/, '').slice(0, 5000) : '';
  withLock_(() => raceLogSheet_().appendRow([new Date(), me, qid, 'try', cellText_(String(guess || '').slice(0, 60)), correct, cellText_(code)]));
  if (code) uncache_('race');
  if (correct) uncache_('race');
  const out = getRace(token);
  out.correct = correct;
  out.why = check.why;
  if (!correct) out.room.forEach(r => { if (r.id === qid) r.tries++; });
  return out;
}

// Share (or update) the code for a "solve with code" question, also after it's solved.
function raceShareCode(token, qid, code) {
  const me = raceTeam_(token);
  const state = raceState_();
  if (state.status === 'before') throw new Error('המרוץ עוד לא התחיל');
  const t = state.teams.find(x => x.id === me);
  if (!t.room.includes(qid)) throw new Error('השאלה לא בחדר שלכם');
  const q = questions_().find(x => x.id === qid);
  if (q.bucket !== 'solve') throw new Error('אפשר לשתף קוד רק בשאלות "פותרים עם קוד"');
  code = String(code || '').replace(/\s+$/, '').slice(0, 5000);
  if (!code) throw new Error('הקוד ריק');
  withLock_(() => raceLogSheet_().appendRow([new Date(), me, qid, 'code', '', '', cellText_(code)]));
  uncache_('race');
  return getRace(token);
}

function raceHint(token, qid) {
  const me = raceTeam_(token);
  const state = raceState_();
  if (state.status !== 'open') throw new Error(state.status === 'ended' ? 'המרוץ נגמר' : 'המרוץ עוד לא התחיל');
  const t = state.teams.find(x => x.id === me);
  if (!t.room.includes(qid)) throw new Error('השאלה לא בחדר שלכם');
  const q = questions_().find(x => x.id === qid);
  if ((t.hints[qid] || 0) >= q.hints.length) throw new Error('אין עוד רמזים');
  if (t.solved[qid]) throw new Error('כבר פתרתם');
  withLock_(() => raceLogSheet_().appendRow([new Date(), me, qid, 'hint', (t.hints[qid] || 0) + 1, '']));
  uncache_('race');
  return getRace(token);
}

// The big screen and the arcade-style lobbies: the score table only.
function getRaceBoard() {
  const state = raceState_();
  return { status: state.status, opensAt: state.opensAt, endsAt: state.endsAt, board: raceBoard_(state) };
}

// ---------- the teacher ----------

function adminRaceData_() {
  const state = raceState_();
  const qs = Object.fromEntries(questions_().map(q => [q.id, q]));
  const board = raceBoard_(state);
  return {
    status: state.status,
    built: Object.keys(rooms_()).length,
    teams: state.teams.map(t => ({
      id: t.id, name: t.name, total: t.total, points: t.points, order: t.order || 0,
      rank: board.findIndex(b => b.id === t.id) + 1,
      room: t.room.map(id => qs[id] ? { id, bucket: qs[id].bucket, title: qs[id].title, level: qs[id].level,
                                        team: qs[id].team, solved: !!t.solved[id], hints: t.hints[id] || 0,
                                        tries: t.tries[id] || 0, code: t.codes[id] || '' } : null).filter(Boolean)
    }))
  };
}

function adminBuildRooms(code, all) {
  requireAdmin_(code);
  if (!questions_().length) throw new Error('עוד אין שאלות');
  buildRooms_(!!all);
  return adminGetData(code);
}

// After a dry run: clears the rooms, the race log and the race times (back to "not started").
// Teams and questions stay.
function adminResetRace(code) {
  requireAdmin_(code);
  PropertiesService.getScriptProperties().setProperties({ ESCAPE_OPEN: '', ESCAPE_END: '' });
  uncache_('settings');
  withLock_(() => {
    const ss = SpreadsheetApp.openById(secret_('SHEET_ID'));
    ['Rooms', 'RaceLog'].forEach(name => {
      const sh = ss.getSheetByName(name);
      if (sh && sh.getLastRow() > 1) deleteRows_(sh, 2, sh.getLastRow() - 1);
    });
  });
  uncache_('race');
  return adminGetData(code);
}

// Deletes a team (for example a practice team after a dry run), with its questions.
// Its game, logo and photo files stay in the Drive folder.
function adminDeleteTeam(code, teamId) {
  requireAdmin_(code);
  withLock_(() => {
    const ss = SpreadsheetApp.openById(secret_('SHEET_ID'));
    const del = (name, col) => {
      const sh = ss.getSheetByName(name);
      if (!sh) return;
      readRows_(name).filter(r => String(r[col]) === teamId).map(r => r._row).sort((a, b) => b - a)
        .forEach(row => deleteRows_(sh, row, 1));
    };
    del('Questions', 'team');
    del('Rooms', 'team');
    del('Items', 'team');
    del('Teams', 'id');
  });
  clearAllCache_();
  return adminGetData(code);
}
