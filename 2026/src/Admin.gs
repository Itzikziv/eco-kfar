/**
 * TEACHER PAGE — every function needs the teacher code.
 */

function adminGetData(code) {
  requireAdmin_(code);
  const s = settings_();
  const base = baseUrl_();
  const token = adminToken_();
  const answers = answers_();
  const names = Object.fromEntries(teams_().map(t => [t.id, t.name]));

  const scores = readRows_('Scores');
  const attempts = readRows_('Attempts');
  const items = items_().map(i => {
    const a = i.type === 'room' ? answers[i.id] : null;
    return {
      type: i.type, id: i.id, team: i.team, teamName: names[i.team] || i.team,
      title: i.title, icon: i.icon, version: i.version, updated: i.updated, status: i.status, aiLog: i.aiLog,
      story: i.story, credits: i.credits, description: i.description,
      answer: a ? a.answer : '', fragment: a ? a.fragment : '',
      url: base + '?' + i.type + '=' + i.id + '&t=' + token,
      plays: i.type === 'game'
        ? scores.filter(r => String(r.game) === i.id && r.test !== true).length
        : attempts.filter(r => String(r.room) === i.id && r.test !== true).length,
      tests: i.type === 'game'
        ? scores.filter(r => String(r.game) === i.id && r.test === true).length
        : attempts.filter(r => String(r.room) === i.id && r.test === true).length
    };
  });

  return {
    settings: s,
    open: { game: isOpen_('game', s), room: isOpen_('room', s) },
    baseUrl: base,
    teams: teams_().map(t => ({ id: t.id, name: t.name, code: t.code, members: t.members, hasLogo: !!t.logo, hasPhoto: !!t.photo,
                               buckets: t.buckets })),
    buckets: BUCKETS,
    questions: adminQuestionsData_(),
    race: adminRaceData_(),
    items,
    scores: scores.slice(-300).reverse().map(r => ({
      row: r._row, time: r.time ? new Date(r.time).toISOString() : '', game: String(r.game),
      player: String(r.player), score: Number(r.score), test: r.test === true, hidden: r.hidden === true
    }))
  };
}

// s: { arcadeOpen, escapeOpen, escapeEnd (ISO or ''), freezeGames, freezeRooms, showExamples, shortLink, maxQuestions (0 = no limit) }
function adminSaveSettings(code, s) {
  requireAdmin_(code);
  const iso = v => {
    if (!v) return '';
    const d = new Date(v);
    if (isNaN(d.getTime())) throw new Error('זמן לא תקין: ' + v);
    return d.toISOString();
  };
  PropertiesService.getScriptProperties().setProperties({
    ARCADE_OPEN: iso(s.arcadeOpen),
    ESCAPE_OPEN: iso(s.escapeOpen),
    ESCAPE_END: iso(s.escapeEnd),
    FREEZE_GAMES: s.freezeGames ? '1' : '0',
    FREEZE_ROOMS: s.freezeRooms ? '1' : '0',
    SHOW_EXAMPLES: s.showExamples ? '1' : '0',
    SHORT_LINK: shortLink_(s.shortLink),
    MAX_QUESTIONS: String(Math.max(0, Math.floor(Number(s.maxQuestions) || 0)) || '')
  });
  clearAllCache_();
  return adminGetData(code);
}

// '' or a full link: "tinyurl.com/x" becomes "https://tinyurl.com/x"
function shortLink_(v) {
  v = String(v || '').trim();
  if (!v) return '';
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  if (!/^https?:\/\/[^\s<>"]+\.[^\s<>"]+$/i.test(v)) throw new Error('קישור לא תקין: ' + v);
  return v;
}

// lines: one team per line: "name" or "name | members". Adds new teams; doesn't touch existing ones.
function adminAddTeams(code, lines) {
  requireAdmin_(code);
  withLock_(() => {
    const existing = readRows_('Teams');
    const usedIds = existing.map(t => String(t.id));
    const usedCodes = existing.map(t => String(t.code));
    let n = usedIds.length;
    String(lines || '').split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
      const [name, members] = line.split('|').map(x => (x || '').trim());
      if (existing.some(t => String(t.name) === name)) return;
      let id;
      do { n++; id = 't' + String(n).padStart(2, '0'); } while (usedIds.includes(id));
      let c;
      do { c = randomCode_(6); } while (usedCodes.includes(c));
      usedIds.push(id); usedCodes.push(c);
      sheet_('Teams').appendRow([id, cellText_(name.slice(0, 30)), c, cellText_(members || '')]);
    });
  });
  uncache_('teams', 'escape');
  return adminGetData(code);
}

function adminUpdateTeam(code, id, name, members) {
  requireAdmin_(code);
  const t = teams_().find(x => x.id === id);
  if (!t) throw new Error('אין צוות ' + id);
  setCell_('Teams', t.row, 'name', cellText_(String(name).trim().slice(0, 30) || t.name));
  setCell_('Teams', t.row, 'members', cellText_(String(members || '')));
  uncache_('teams', 'items', 'arcade', 'escape');
  return adminGetData(code);
}

function adminNewTeamCode(code, id) {
  requireAdmin_(code);
  const t = teams_().find(x => x.id === id);
  if (!t) throw new Error('אין צוות ' + id);
  const used = teams_().map(x => x.code);
  let c;
  do { c = randomCode_(6); } while (used.includes(c));
  setCell_('Teams', t.row, 'code', c);
  uncache_('teams');
  return adminGetData(code);
}

// status: 'live' or 'hidden'
function adminSetStatus(code, type, id, status) {
  requireAdmin_(code);
  const i = items_().find(x => x.type === type && x.id === id);
  if (!i) throw new Error('לא נמצא');
  setCell_('Items', i.row, 'status', status === 'hidden' ? 'hidden' : 'live');
  uncache_('items', 'arcade', 'escape');
  return adminGetData(code);
}

function adminSetAnswer(code, roomId, answer) {
  requireAdmin_(code);
  const a = answers_()[roomId];
  if (!a) throw new Error('לחדר הזה עוד אין תשובה. הצוות צריך להעלות אותו.');
  if (!String(answer).trim()) throw new Error('התשובה ריקה');
  setCell_('Answers', a.row, 'answer', cellText_(String(answer).trim()));
  uncache_('answers', 'escape');
  return adminGetData(code);
}

// Hide a score: rude name, or a cheat.
function adminHideScore(code, row, hidden) {
  requireAdmin_(code);
  setCell_('Scores', Number(row), 'hidden', !!hidden);
  uncache_('arcade');
  return adminGetData(code);
}
