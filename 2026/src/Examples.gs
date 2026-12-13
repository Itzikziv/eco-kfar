/**
 * EXAMPLE GAMES AND ROOMS
 *
 * They live in this repo (src/examples/), so they're public, and so are the example answers.
 * They're for demos and for the kickoff. They never count in the race or the competition.
 * The teacher page can hide them from the lobbies ("show examples").
 */
const EXAMPLES = [
  { type: 'game', id: 'ex-reaction', file: 'examples/games/reaction', title: 'זמן תגובה', icon: '⚡',
    description: 'חכו לירוק ולחצו הכי מהר שאפשר', lowerIsBetter: true },
  { type: 'game', id: 'ex-caesar', file: 'examples/games/caesar', title: 'מרוץ קיסר', icon: '🔐',
    description: 'פענחו כמה שיותר מילים מוצפנות ב-60 שניות', lowerIsBetter: false },
  { type: 'game', id: 'ex-bugs', file: 'examples/games/bugs', title: 'צייד הבאגים', icon: '🐛',
    description: 'תפסו באגים, התחמקו מפצצות. 3 חיים.', lowerIsBetter: false },
  { type: 'game', id: 'ex-memory', file: 'examples/games/memory', title: 'זיכרון ASCII', icon: '🃏',
    description: 'התאימו כל תו לקוד ה-ASCII שלו', lowerIsBetter: true },

  { type: 'room', id: 'ex-caesar', file: 'examples/rooms/caesar', title: 'המעבדה המוצפנת',
    answer: 'BYTE', fragment: '7' },
  { type: 'room', id: 'ex-java-trace', file: 'examples/rooms/java-trace', title: 'מסוף ה-Java',
    answer: 'B6D12F', fragment: 'K' },
  { type: 'room', id: 'ex-binary', file: 'examples/rooms/binary', title: 'האות מהלוויין',
    answer: 'GREEN', fragment: '3' },
  { type: 'room', id: 'ex-sum-lock', file: 'examples/rooms/sum-lock', title: 'מנעול הסכום',
    answer: '1189524', fragment: 'Z' }
];
