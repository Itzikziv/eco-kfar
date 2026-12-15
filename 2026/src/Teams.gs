/**
 * TEAMS, CODES AND LINKS
 *
 * Every team has a secret CODE (6 characters). The team uses it on the team page
 * to upload, and in the escape lobby to play.
 * The teacher has the TEACHER CODE (Script Properties: ADMIN_CODE).
 *
 * Game and room pages never get a code. They get a signed TOKEN in the link (?t=...)
 * that works for one thing only. Example: "team t03 may answer room t07".
 * A student's room can't use the token it receives to upload or to answer other rooms.
 */

function teams_() {
  return cached_('teams', 300, () => readRows_('Teams').filter(t => t.id).map(t => ({
    id: String(t.id), name: String(t.name), code: String(t.code), members: String(t.members || ''),
    logo: String(t.logo || ''), photo: String(t.photo || ''),
    buckets: String(t.buckets || '').split(',').map(x => x.trim()).filter(Boolean), row: t._row
  })));
}

function teamById_(id) {
  return teams_().find(t => t.id === id) || null;
}

function teamByCode_(code) {
  const c = normalize_(code);
  return c ? teams_().find(t => t.code === c) || null : null;
}

function isAdminCode_(code) {
  return normalize_(code) !== '' && normalize_(code) === normalize_(secret_('ADMIN_CODE'));
}

// Throws unless the code is a team code. Returns the team.
function requireTeam_(code) {
  const t = teamByCode_(code);
  if (!t) throw new Error('קוד הצוות לא נכון');
  return t;
}

function requireAdmin_(code) {
  if (!isAdminCode_(code)) throw new Error('קוד המורה לא נכון');
}

// ---------- tokens ----------
// token = <team>.<scope>.<signature>
//   team   a team id, or 'admin'
//   scope  'lobby' (the escape lobby), 'game:<id>', 'room:<id>', or '*' (admin: everything)
function makeToken_(team, scope) {
  return team + '.' + scope + '.' + sign_(team + '|' + scope);
}

// Returns who holds the token for this scope: { team: 't03' } / { admin: true } / {} (nobody)
function who_(token, scope) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return {};
  const [team, sc, sig] = parts;
  if (sig !== sign_(team + '|' + sc)) return {};
  if (team === 'admin' && sc === '*') return { admin: true };
  if (sc !== scope || !teamById_(team)) return {};
  return { team };
}

function sign_(text) {
  const bytes = Utilities.computeHmacSha256Signature(text, secret_('TOKEN_SECRET'));
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '').slice(0, 16);
}

function adminToken_() {
  return makeToken_('admin', '*');
}
