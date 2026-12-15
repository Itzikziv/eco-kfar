/**
 * EXAMPLE GAMES
 *
 * They live in this repo (src/examples/), so they're public, 
 * They're for demos and for the kickoff. They never count in the competition.
 * The teacher page can hide them from the arcade ("show examples").
 */
const EXAMPLES = [
  { type: 'game', id: 'ex-reaction', file: 'examples/games/reaction', title: 'זמן תגובה', icon: '⚡',
    description: 'חכו לירוק ולחצו הכי מהר שאפשר', lowerIsBetter: true },
  { type: 'game', id: 'ex-caesar', file: 'examples/games/caesar', title: 'מרוץ קיסר', icon: '🔐',
    description: 'פענחו כמה שיותר מילים מוצפנות ב-60 שניות', lowerIsBetter: false },
  { type: 'game', id: 'ex-bugs', file: 'examples/games/bugs', title: 'צייד הבאגים', icon: '🐛',
    description: 'תפסו באגים, התחמקו מפצצות. 3 חיים.', lowerIsBetter: false },
  { type: 'game', id: 'ex-memory', file: 'examples/games/memory', title: 'זיכרון ASCII', icon: '🃏',
    description: 'התאימו כל תו לקוד ה-ASCII שלו', lowerIsBetter: true }
];
