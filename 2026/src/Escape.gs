/**
 * ESCAPE RACE — called from the pages with google.script.run
 *
 * A team logs in to the escape lobby with its team code and gets a lobby token.
 * The lobby gives it a link to every room, each with its own room token.
 * The race rooms are all the teams' rooms except the team's own room.
 * The team's master code = the fragments of those rooms, in lobby order.
 * (Wings and routes come later.)
 */

function escapeLogin(code) {
  const team = requireTeam_(code);
  return { name: team.name, token: makeToken_(team.id, 'lobby') };
}

// Rooms in the race: the teams' rooms that everyone can see (not examples, not hidden, with an answer).
function raceRooms_(s) {
  return allItems_('room').filter(r => !r.example && canSee_(r, {}, s));
}

// The same for everyone, cached for 10 seconds.
function escapePublic_() {
  return cached_('escape', 10, () => {
    const s = settings_();
    const rooms = raceRooms_(s);
    const answers = answers_();
    const escapes = readRows_('Escapes');
    const attempts = readRows_('Attempts').filter(a => a.test !== true);

    const board = teams_().map(t => {
      const mine = attempts.filter(a => String(a.team) === t.id);
      const targets = rooms.filter(r => r.team !== t.id);
      const solved = targets.filter(r => mine.some(a => a.correct === true && String(a.room) === r.id)).map(r => r.id);
      const esc = escapes.find(e => String(e.team) === t.id);
      return {
        id: t.id, name: t.name, tries: mine.length, solved, count: solved.length, total: targets.length,
        escaped: !!esc, minutes: esc ? Number(esc.minutes) : null
      };
    }).filter(b => b.tries > 0 || b.escaped)
      .sort((a, b) => (b.escaped - a.escaped) || ((a.minutes || 0) - (b.minutes || 0)) ||
                      (b.count - a.count) || (a.tries - b.tries));

    return {
      open: isOpen_('room', s),
      opensAt: s.escapeOpen,
      showExamples: s.showExamples,
      rooms: rooms.map(r => ({ id: r.id, title: r.title, group: r.group, team: r.team,
                               hasAnswer: !!answers[r.id] })),
      board
    };
  });
}

// The escape lobby. token: the lobby token from escapeLogin (or nothing).
function getEscapeData(token) {
  const pub = escapePublic_();
  const base = baseUrl_();
  const me = who_(token, 'lobby').team || null;
  const team = me ? teamById_(me) : null;
  const myRow = me ? pub.board.find(b => b.id === me) : null;
  const link = id => base + '?room=' + encodeURIComponent(id) + (me ? '&t=' + makeToken_(me, 'room:' + id) : '');

  const examples = pub.showExamples
    ? EXAMPLES.filter(e => e.type === 'room').map(e => ({ id: e.id, title: e.title, url: link(e.id) }))
    : [];

  let myRoom = null;
  if (me) {
    const r = items_().find(i => i.type === 'room' && i.team === me);
    if (r) myRoom = { title: r.title, url: link(r.id), hasAnswer: !!answers_()[r.id] };
  }

  return {
    open: pub.open,
    opensAt: pub.opensAt,
    me: team ? { id: team.id, name: team.name } : null,
    myRoom,
    rooms: pub.rooms.filter(r => r.team !== me).map(r => ({
      id: r.id, team: r.team, title: r.title, group: r.group,
      url: me ? link(r.id) : '',
      solved: !!(myRow && myRow.solved.includes(r.id))
    })),
    examples,
    board: pub.board.map(b => ({ id: b.id, name: b.name, tries: b.tries, count: b.count, total: b.total,
                                 escaped: b.escaped, minutes: b.minutes, me: b.id === me }))
  };
}

// Called by PLATFORM.checkAnswer.
function checkAnswer(roomId, token, guess) {
  const s = settings_();
  const item = findItem_('room', String(roomId));
  if (!item) throw new Error('החדר לא נמצא');
  const who = who_(token, 'room:' + item.id);
  if (!item.example && !who.team && !who.admin) {
    throw new Error('פתחו את החדר מתוך לובי החדרים, אחרי כניסה עם קוד הצוות');
  }
  if (!canSee_(item, who, s)) throw new Error('החדר עוד לא פתוח');
  const key = answerFor_(item);
  if (!key) throw new Error('חסרה תשובה לחדר הזה (המורה צריך להוסיף אותה)');

  const correct = normalize_(guess) === normalize_(key.answer);
  const test = isTest_(item, who, s);
  appendRow_('Attempts', [new Date(), who.team || (who.admin ? 'admin' : 'guest'), item.id,
                          cellText_(String(guess || '').slice(0, 60)), correct, test]);
  return correct ? { correct: true, fragment: key.fragment, test } : { correct: false, test };
}

// The final door.
function checkMaster(token, code) {
  const me = who_(token, 'lobby').team;
  if (!me) throw new Error('קודם היכנסו עם קוד הצוות');
  const s = settings_();
  if (!isOpen_('room', s)) throw new Error('המרוץ עוד לא התחיל');

  const answers = answers_();
  const master = raceRooms_(s).filter(r => r.team !== me)
    .map(r => (answers[r.id] ? answers[r.id].fragment : '')).join('');
  const ok = master !== '' && normalize_(code) === normalize_(master);

  appendRow_('Attempts', [new Date(), me, 'MASTER', cellText_(String(code || '').slice(0, 60)), ok, false]);
  if (ok) {
    withLock_(() => {
      if (!readRows_('Escapes').some(r => String(r.team) === me)) {
        const minutes = Math.round((Date.now() - new Date(s.escapeOpen).getTime()) / 60000);
        sheet_('Escapes').appendRow([new Date(), me, minutes]);
      }
    });
  }
  uncache_('escape');
  return ok;
}
