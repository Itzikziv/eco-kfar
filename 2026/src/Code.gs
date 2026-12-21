/**
 * CS DAY — router
 *
 * One web app serves every page:
 *   <url>                    home page
 *   <url>?page=arcade        arcade lobby
 *   <url>?page=escape        the escape race (team code)
 *   <url>?page=team          team area: upload and test (team code)
 *   <url>?page=admin         teacher page (teacher code)
 *   <url>?page=guide-game    the instructions for building a game
 *   <url>?page=guide-questions  how to write a question for the escape race
 *   <url>?page=learn-codes   a short course: reverse writing, letters as numbers, Caesar, Morse, binary, ASCII
 *   <url>?page=show          the big screen: team slideshow + live scoreboard (teacher code)
 *   <url>?game=<id>          a game   (&t=<token> for a team's own test link)
 *   <url>?download=game      the game template, as a file
 *
 * Every game page gets the PLATFORM object (platform.html) injected
 * at the top of its <head>. That object is the only way a game or room talks
 * to the platform. See student/README.md.
 */

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.download === 'game') {
    // the starting templates, as files to download
    return ContentService.createTextOutput(HtmlService.createHtmlOutputFromFile('templates/' + p.download).getContent())
      .setMimeType(ContentService.MimeType.TEXT)
      .downloadAsFile(p.download + '-template.html');
  }
  let out;
  if (p.game) out = servePiece_('game', p.game, p.t);
  else if (p.page === 'arcade') out = page_('arcade/lobby', 'הארקייד');
  else if (p.page === 'escape') out = page_('race', 'בריחה מהמעבדה');
  else if (p.page === 'team') out = page_('team', 'אזור הצוותים');
  else if (p.page === 'admin') out = page_('admin', 'עמוד המורה');
  else if (p.page === 'show') out = page_('show', 'יום מדעי המחשב');
  else if (p.page === 'draw') out = page_('draw', 'הגרלת הצוותים');
  else if (p.page === 'guide-game') out = page_('guide-game', 'איך בונים משחק לארקייד');
  else if (p.page === 'guide-questions') out = page_('guide-questions', 'איך כותבים שאלה לחדר הבריחה');
  else if (p.page === 'learn-codes') out = page_('learn-codes', 'לומדים צפנים');
  else out = page_('home', 'יום מדעי המחשב');
  return out.addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function page_(file, title) {
  return HtmlService.createHtmlOutputFromFile(file).setTitle(title);
}

function servePiece_(type, id, token) {
  if (!/^[a-z0-9_-]{1,40}$/.test(String(id))) return message_('הדף לא נמצא.');
  const s = settings_();
  const item = findItem_(type, id);
  if (!item) return message_('הדף לא נמצא.');

  const who = who_(token, type + ':' + id);
  const lobby = baseUrl_() + '?page=' + (type === 'game' ? 'arcade' : 'escape');
  if (!canSee_(item, who, s)) {
    const when = type === 'game' ? s.arcadeOpen : s.escapeOpen;
    return message_((type === 'game' ? 'המשחק' : 'החדר') + ' עוד לא פתוח.' +
      (when ? ' הפתיחה: ' + formatTime_(when) + '.' : ''), lobby);
  }

  const team = who.team ? teamById_(who.team) : null;
  const cfg = {
    kind: type,
    id: item.id,
    title: item.title,
    test: isTest_(item, who, s),
    example: !!item.example,
    teamName: team ? team.name : (who.admin ? 'מורה' : ''),
    token: (who.team || who.admin) ? String(token) : '',
    lobbyUrl: lobby
  };
  return HtmlService.createHtmlOutput(inject_(itemContent_(item), cfg)).setTitle(item.title);
}

// Puts the PLATFORM script at the start of <head>, before the page's own scripts.
function inject_(html, cfg) {
  const json = JSON.stringify(cfg).replace(/</g, '\\u003c');
  const tag = '<script>window.__PLATFORM_CFG = ' + json + ';</script>\n' +
              HtmlService.createHtmlOutputFromFile('platform').getContent();
  const m = /<head[^>]*>/i.exec(html);
  return m ? html.slice(0, m.index + m[0].length) + '\n' + tag + html.slice(m.index + m[0].length)
           : tag + html;
}

function message_(text, backUrl) {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return HtmlService.createHtmlOutput(
    '<div dir="rtl" style="font-family:Arial;padding:24px;font-size:20px;background:#0d0b1f;color:#f2f0ff;min-height:100vh">' +
    esc(text) + (backUrl ? '<p><a target="_top" style="color:#2bd2ff" href="' + esc(backUrl) + '">→ חזרה ללובי</a></p>' : '') +
    '</div>');
}

function formatTime_(iso) {
  return Utilities.formatDate(new Date(iso), 'Asia/Jerusalem', 'dd/MM HH:mm');
}
