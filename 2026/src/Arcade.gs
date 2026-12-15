/**
 * ARCADE — called from the pages with google.script.run
 */

// Called by PLATFORM.saveScore. token: only on a team's own test link.
function submitScore(gameId, player, score, token) {
  const s = settings_();
  const item = findItem_('game', String(gameId));
  if (!item) throw new Error('המשחק לא נמצא');
  score = Number(score);
  if (!isFinite(score)) throw new Error('הניקוד חייב להיות מספר');
  const who = who_(token, 'game:' + item.id);
  if (!canSee_(item, who, s)) throw new Error('המשחק עוד לא פתוח');

  const test = isTest_(item, who, s);
  const name = String(player || '').trim().slice(0, 20) || 'אנונימי';
  appendRow_('Scores', [new Date(), item.id, cellText_(name), score, test, false]);
  return { test };
}

// The arcade lobby. Cached: everyone gets the same answer for 15 seconds.
function getArcadeData() {
  return cached_('arcade', 15, () => {
    const s = settings_();
    const base = baseUrl_();
    const games = allItems_('game').filter(g => canSee_(g, {}, s));
    const scores = games.length ? readRows_('Scores').filter(r => r.test !== true && r.hidden !== true) : [];

    return {
      open: isOpen_('game', s),
      opensAt: s.arcadeOpen,
      games: games.map(g => {
        const mine = scores.filter(r => String(r.game) === g.id);
        mine.sort((a, b) => g.lowerIsBetter ? a.score - b.score : b.score - a.score);
        return {
          id: g.id, team: g.team || '', title: g.title, group: g.group, icon: g.icon || '🎮', description: g.description || '',
          example: !!g.example,
          url: base + '?game=' + encodeURIComponent(g.id),
          plays: mine.length,
          top: mine.slice(0, 5).map(r => ({ player: String(r.player), score: Number(r.score) }))
        };
      })
    };
  });
}
