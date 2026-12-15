/**
 * TEAM LOGOS AND GROUP PHOTOS
 *
 * The teacher uploads them on the teacher page. The browser shrinks them first
 * (logo 256px, photo 1280px), so they arrive as small data URLs ("data:image/...;base64,...").
 * They're saved as text files in the teacher's Drive folder (private: no public Drive links)
 * and served through the app from the cache.
 *
 * Who sees what:
 *   logo   everyone: arcade cabinets, the escape board, the big screen, code cards.
 *          The team can change its own logo in the team area (the teacher can remove it).
 *   photo  only the teacher (teacher page, big screen) and the team itself (team area).
 *          They're photos of students: they never reach the public lobbies.
 */

const IMAGE_MAX = { logo: 250000, photo: 700000 };   // characters of data URL

// dataUrl: a data:image URL, or '' to remove
function adminSetTeamImage(code, teamId, kind, dataUrl) {
  requireAdmin_(code);
  if (kind !== 'logo' && kind !== 'photo') throw new Error('סוג לא מוכר: ' + kind);
  const team = teamById_(teamId);
  if (!team) throw new Error('אין צוות ' + teamId);
  setTeamImage_(team, kind, dataUrl);
  return adminGetData(code);
}

// The team area: a team changes (or removes) its own logo. Not the photo, not the name.
function teamSetLogo(code, dataUrl) {
  const team = requireTeam_(code);
  setTeamImage_(team, 'logo', dataUrl);
  return teamView_(teamById_(team.id));
}

// The team area: the list of members.
function teamSetMembers(code, members) {
  const team = requireTeam_(code);
  addMissingHeaders_(sheet_('Teams'), SHEET_HEADERS.Teams);
  setCell_('Teams', team.row, 'members', cellText_(String(members || '').trim().slice(0, 200)));
  uncache_('teams');
  return teamView_(teamById_(team.id));
}

function setTeamImage_(team, kind, dataUrl) {
  dataUrl = String(dataUrl || '');
  if (dataUrl && !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) {
    throw new Error('זו לא תמונה');
  }
  if (dataUrl.length > IMAGE_MAX[kind]) throw new Error('התמונה גדולה מדי');

  addMissingHeaders_(sheet_('Teams'), SHEET_HEADERS.Teams);   // sheets made by an older version
  withLock_(() => {
    let fileId = team[kind];
    if (!dataUrl) {
      setCell_('Teams', team.row, kind, '');
    } else if (fileId) {
      DriveApp.getFileById(fileId).setContent(dataUrl);
    } else {
      const folder = DriveApp.getFolderById(secret_('FOLDER_ID'));
      fileId = folder.createFile(kind + '-' + team.id + '.txt', dataUrl, MimeType.PLAIN_TEXT).getId();
      setCell_('Teams', team.row, kind, fileId);
    }
  });
  CacheService.getScriptCache().remove('img:' + team.id + ':' + kind + ':n');
  uncache_('teams');
}

// The data URL of a team's logo or photo, or ''.
function teamImage_(team, kind) {
  const fileId = team[kind];
  if (!fileId) return '';
  const key = 'img:' + team.id + ':' + kind;
  let img = cacheBigGet_(key);
  if (img === null) {
    img = DriveApp.getFileById(fileId).getBlob().getDataAsString();
    cacheBigPut_(key, img, 21600);
  }
  return img;
}

// Public: { t01: 'data:image/...', ... } for the teams that have a logo.
// Pages call it once when they open, not on every refresh.
function getTeamLogos() {
  const out = {};
  teams_().forEach(t => { if (t.logo) out[t.id] = teamImage_(t, 'logo'); });
  return out;
}

// ---------- the big screen (?page=show) ----------

function showGetTeams(code) {
  requireAdmin_(code);
  return teams_().map(t => ({ id: t.id, name: t.name, members: t.members, hasPhoto: !!t.photo, hasLogo: !!t.logo }));
}

// One photo at a time: the slideshow loads the next one while showing the current one.
function showGetPhoto(code, teamId) {
  requireAdmin_(code);
  const t = teamById_(teamId);
  return t ? teamImage_(t, 'photo') : '';
}

// The "games coming soon" slides: every team game that was uploaded and isn't hidden.
// Only for the big screen (teacher code), so the games can be promoted before the arcade opens.
function showGetGames(code) {
  requireAdmin_(code);
  const names = Object.fromEntries(teams_().map(t => [t.id, t.name]));
  return items_().filter(i => i.type === 'game' && i.status !== 'hidden')
    .sort((a, b) => a.id < b.id ? -1 : 1)
    .map(i => ({ id: i.id, team: i.team, teamName: names[i.team] || i.team,
                 title: i.title, description: i.description, story: i.story }));
}
