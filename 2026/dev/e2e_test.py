"""
End-to-end test against the local emulator (dev/emulator.js), in headless Chrome.

    node dev/emulator.js 8080 &
    python3 dev/e2e_test.py [screenshots-folder]
"""
import json, re, sys, os, urllib.request
from datetime import datetime, timedelta
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8080/exec'
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else '/tmp/shots'
os.makedirs(SHOTS, exist_ok=True)

def get(path):
    return urllib.request.urlopen('http://localhost:8080' + path).read().decode()
def stats():
    return json.loads(get('/__stats'))
def flush():
    get('/__flush')
def server(fn, *args):
    req = urllib.request.Request('http://localhost:8080/run', data=json.dumps({'fn': fn, 'args': list(args)}).encode(),
                                 headers={'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(req).read())

ADMIN = stats()['props']['ADMIN_CODE']
errors = []
checks = 0
def check(cond, what):
    global checks
    checks += 1
    print(('  ok   ' if cond else '  FAIL ') + what)
    if not cond: errors.append(what)

def write_tmp(name, text):
    p = '/tmp/' + name
    open(p, 'w').write(text)
    return p

game_html = open(os.path.join(ROOT, 'templates/game.html')).read()
room_tpl = open(os.path.join(ROOT, 'templates/room.html')).read()
room_files = {
    'team1': write_tmp('room1.html', room_tpl.replace("const TITLE = 'חדר 0: הדלת';", "const TITLE = 'חדר הכחולים';")),
    'team2': write_tmp('room2.html', open(os.path.join(ROOT, 'examples/rooms/caesar.html')).read()),
    'team3': write_tmp('room3.html', open(os.path.join(ROOT, 'examples/rooms/binary.html')).read()),
}
game_file = write_tmp('game1.html', game_html)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def new_page(w=1200, h=900):
        ctx = browser.new_context(viewport={'width': w, 'height': h}, locale='he-IL', timezone_id='Asia/Jerusalem')
        pg = ctx.new_page()
        pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        pg.route('**/kfaryarok.org.il/**', lambda r: r.abort())
        pg.on('pageerror', lambda e: errors.append('JS error: ' + str(e)))
        pg.on('dialog', lambda d: d.accept())
        return pg

    print('1. teacher: teams + opening times in the future')
    adm = new_page()
    adm.goto(BASE + '?page=admin')
    adm.fill('#codeInput', ADMIN); adm.click('button:has-text("כניסה")')
    adm.wait_for_selector('#dash', state='visible')
    adm.click('.tab[data-tab=teams]'); adm.click('button:has-text("+ הוספת צוותים")')
    adm.fill('#newTeams', 'הכחולים | דנה, עומר\nRed Team | Noa\nהינשופים')
    adm.click('#addPanel button:has-text("הוספה")'); adm.wait_for_function("document.getElementById('nTeams').textContent === '3'")
    check(adm.locator('#teamGrid .team').count() == 3, 'teams tab shows 3 team cards')
    adm.screenshot(path=f'{SHOTS}/0-admin-teams.png', full_page=True)
    adm.click('.tab[data-tab=settings]')
    tomorrow = (datetime.now() + timedelta(days=1)).strftime('%Y-%m-%dT09:00')
    adm.fill('#arcadeOpen', tomorrow); adm.fill('#escapeOpen', tomorrow.replace('09:00', '11:00'))
    check(adm.is_visible('#saveBar.on'), 'a change shows the save bar')
    adm.click('#saveBtn'); adm.wait_for_timeout(400)
    check('נפתח ב-' in adm.inner_text('#strip'), 'status strip shows the opening time')
    adm.screenshot(path=f'{SHOTS}/0-admin-settings.png', full_page=True)
    teams = server('adminGetData', ADMIN)['result']['teams']
    check(len(teams) == 3 and all(re.fullmatch(r'[A-Z2-9]{6}', t['code']) for t in teams), 'three teams with 6-character codes')
    check(server('adminGetData', 'WRONG').get('error') == 'קוד המורה לא נכון', 'wrong teacher code is refused')
    codes = {f'team{i+1}': t['code'] for i, t in enumerate(teams)}

    print('2. teams upload')
    def team_page(code):
        pg = new_page()
        pg.goto(BASE + '?page=team')
        pg.fill('#codeInput', code); pg.click('button:has-text("כניסה")')
        pg.wait_for_selector('#dash', state='visible')
        return pg
    t1 = team_page(codes['team1'])
    check('הכחולים' in t1.inner_text('#teamName'), 'team page shows the team name')
    t1.set_input_files('#gameFile', game_file)
    t1.fill('#gameTitle', 'פגעו במטרה'); t1.fill('#gameDesc', 'לחצו על העיגול')
    t1.fill('#gameStory', 'חייזר קטן מחפש את הדרך הביתה.')
    t1.fill('#gameCredits', 'דנה: הסיפור\nעומר: הבקשות ל-AI')
    t1.fill('#gameAi', 'Claude. "make the target smaller each time". It forgot pointerdown; we fixed it.')
    t1.click('#gameBtn'); t1.wait_for_function("document.getElementById('gameMsg').textContent.includes('הועלה')")
    check('גרסה 1' in t1.inner_text('#gameStatus'), 'game uploaded, version 1')
    # (the old HTML rooms: still used by the race until it is rebuilt around the questions)
    r = server('uploadItem', codes['team1'], 'room', {'title': 'חדר הכחולים', 'answer': 'open sesame'}, open(room_files['team1']).read())
    check(r['result']['room']['hasAnswer'], 'team1 room uploaded with an answer')

    print('2b. escape-race questions: the team writes them in a form')
    t1.click('#qNew'); t1.wait_for_selector('#qEditor', state='visible')
    t1.click('#qBucketChips button[data-bucket=read]'); t1.click('#qLevelChips button[data-level="2"]')
    t1.fill('#qTitle', 'מה מודפס?'); t1.fill('#qText', 'מה התוכנית מדפיסה בסוף?')
    t1.fill('#qCode', 'int s = 0;\nfor (int i = 1; i <= 4; i++) s += i;\nSystem.out.println(s);')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_timeout(300)
    check('חסרה התשובה' in t1.inner_text('#qEditMsg'), 'a question without an answer is refused')
    t1.fill('#qAnswer', '10'); t1.fill('#qAlso', 'עשר'); t1.fill('#qHint1', 'חברו 1+2+3+4')
    t1.click('#qEditor button:has-text("תצוגה מקדימה")'); t1.wait_for_timeout(200)
    check('System.out.println' in t1.inner_text('#qPreview') and '10' not in t1.inner_text('#qPreview').replace('i <= 4', ''),
          'preview shows the question without the answer')
    t1.screenshot(path=f'{SHOTS}/1b-question-editor.png', full_page=True)
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_function("document.getElementById('qMsg').textContent.includes('נשמרה')")
    check('מה מודפס?' in t1.inner_text('#qList') and not t1.is_visible('#qEditor'), 'question saved and listed')
    t1.click('#qList .qItem >> nth=0 >> button:has-text("עריכה")'); t1.fill('#qTitle', 'מה מודפס בסוף?')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_function("document.getElementById('qList').textContent.includes('מה מודפס בסוף?')")
    check(True, 'question edited')
    t1.click('#qNew'); t1.click('#qBucketChips button[data-bucket=solve]')
    check(t1.is_visible('#qSolution'), '"solve with code" asks for the program')
    t1.click('#qLevelChips button[data-level="3"]'); t1.fill('#qTitle', 'סכום'); t1.fill('#qText', 'סכום המספרים 1..1000 שמתחלקים ב-3 או ב-7?')
    t1.fill('#qAnswer', '214216'); t1.fill('#qHint1', 'לולאה ו-%')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_timeout(300)
    check('התוכנית' in t1.inner_text('#qEditMsg'), 'refused without the program')
    t1.fill('#qSolution', 'int s=0; for(int i=1;i<=1000;i++) if(i%3==0||i%7==0) s+=i;')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_function("document.querySelectorAll('#qList .qItem').length == 2")
    t1.click('#qList .qItem >> nth=1 >> button:has-text("מחיקה")'); t1.wait_for_function("document.querySelectorAll('#qList .qItem').length == 1")
    check(True, 'question deleted')
    t1.screenshot(path=f'{SHOTS}/1c-questions-list.png', full_page=True)
    for i in range(2): server('saveQuestion', codes['team1'], {'bucket': 'codes', 'level': 1, 'title': 'x%d' % i, 'text': 't', 'answer': 'a', 'hints': ['h']})
    check('3' in server('saveQuestion', codes['team1'], {'bucket': 'codes', 'level': 1, 'title': 'x', 'text': 't', 'answer': 'a', 'hints': ['h']}).get('error', ''),
          'a 4th question is refused')
    others = server('teamLogin', codes['team2'])['result']['questions']['list']
    check(others == [], "a team doesn't see other teams' questions")
    t1.screenshot(path=f'{SHOTS}/1-team-page.png', full_page=True)
    check(not t1.is_visible('#gameTitle'), 'after the first upload the card shows the current state, sections closed')
    # edit the details only: no file, the version stays
    t1.click('#gameDetailsSum'); t1.fill('#gameTitle', 'פגעו במטרה 2')
    check(t1.get_attribute('#gameSave', 'class') == 'dirty', 'typing marks "save" as not saved')
    t1.click('#gameSave'); t1.wait_for_function("document.getElementById('gameDetailsMsg').textContent.includes('נשמרו')")
    check('פגעו במטרה 2' in t1.inner_text('#gameStatus') and 'גרסה 1' in t1.inner_text('#gameStatus'), 'details saved without a new version')
    t1.fill('#gameTitle', 'פגעו במטרה'); t1.click('#gameSave'); t1.wait_for_function("document.getElementById('gameStatus').textContent.includes('פגעו במטרה') && !document.getElementById('gameStatus').textContent.includes('במטרה 2')")
    # a new version: only the file, the details stay
    t1.click('#gameFileSum'); t1.set_input_files('#gameFile', game_file); t1.click('#gameBtn')
    t1.wait_for_function("document.getElementById('gameStatus').textContent.includes('גרסה 2')")
    tv = server('teamLogin', codes['team1'])['result']['game']
    check(tv['version'] == 2 and tv['title'] == 'פגעו במטרה' and tv['story'].startswith('חייזר'), 'new version keeps the details')
    check('error' in server('saveItemDetails', codes['team2'], 'game', {'title': 'x'}), "can't save details before the first upload")

    for name, ans in [('team2', 'BYTE'), ('team3', 'GREEN')]:
        r = server('uploadItem', codes[name], 'room', {'title': 'חדר ' + name, 'answer': ans}, open(room_files[name]).read())
        check('result' in r and r['result']['room']['hasAnswer'], f'{name} room uploaded')
    bad = server('uploadItem', codes['team2'], 'game', {'title': 'x'}, '<html><body>no game here</body></html>')
    check('gameOver' in bad.get('error', ''), 'a game file without gameOver() is refused')
    check(server('uploadItem', 'NOPE12', 'room', {'title': 'x'}, room_tpl).get('error') == 'קוד הצוות לא נכון', 'wrong team code is refused')

    print('3. before the opening: hidden from everyone else')
    flush()
    pub = new_page()
    pub.goto(BASE + '?page=arcade'); pub.wait_for_timeout(600)
    check(pub.is_visible('#closed') and 'נפתח בעוד' in pub.inner_text('#countdown'), 'arcade lobby shows a countdown')
    check('פגעו במטרה' not in pub.inner_text('#grid'), "team game isn't in the lobby yet")
    check('זמן תגובה' in pub.inner_text('#grid'), 'examples are shown')
    pub.screenshot(path=f'{SHOTS}/2-arcade-closed.png', full_page=True)
    pub.goto(BASE + '?game=t01')
    check('עוד לא פתוח' in pub.inner_text('body'), 'direct link to a team game: not open yet')

    print('4. the team tests its own game (test mode)')
    test_url = t1.get_attribute('#gameStatus a', 'href')
    g = new_page(420, 800)
    g.goto(test_url); g.wait_for_timeout(300)
    check('מצב בדיקה' in g.inner_text('body'), 'test badge is shown')
    g.fill('#playerName', 'דנה'); g.click('text=התחילו')
    g.evaluate('gameOver(7)'); g.wait_for_function("document.getElementById('saveMsg').textContent.includes('✔')")
    check('מצב בדיקה' in g.inner_text('#saveMsg'), 'test score is saved as a test')
    scores = stats()['sheets'][0]['Scores']
    check(scores[-1][1] == 't01' and scores[-1][4] is True, 'Scores row: t01, test=TRUE')
    check(server('submitScore', 't01', 'x', 999, '').get('error') == 'המשחק עוד לא פתוח', "anyone else can't save a score before the opening")

    print('5. the teacher opens the arcade')
    adm.click('.field:has(#arcadeOpen) button'); adm.wait_for_timeout(500)
    check('הארקייד פתוח' in adm.inner_text('#strip'), 'status strip: arcade open')
    flush()
    pub.goto(BASE + '?page=arcade'); pub.wait_for_timeout(600)
    check('פגעו במטרה' in pub.inner_text('#grid') and not pub.is_visible('#closed'), 'team game is in the open arcade')
    pub.goto(BASE + '?game=t01'); pub.wait_for_timeout(300)
    check('מצב בדיקה' not in pub.inner_text('body'), 'public play: no test badge')
    pub.fill('#playerName', 'Omer'); pub.click('text=התחילו')
    pub.evaluate('gameOver(12)'); pub.wait_for_function("document.getElementById('saveMsg').textContent.includes('✔')")
    check('נשמר בארקייד' in pub.inner_text('#saveMsg'), 'real score saved')
    flush()
    pub.goto(BASE + '?page=arcade'); pub.wait_for_timeout(600)
    grid = pub.inner_text('#grid')
    check('Omer' in grid and 'דנה' not in grid, 'leaderboard: the real score, not the test score')
    pub.screenshot(path=f'{SHOTS}/3-arcade-open.png', full_page=True)

    print('6. escape lobby before the race')
    e2 = new_page(430, 900)
    e2.goto(BASE + '?page=escape')
    e2.fill('#teamCode', codes['team2']); e2.click('button:has-text("כניסה")'); e2.wait_for_selector('#meLine', state='visible')
    check('Red Team' in e2.inner_text('#meLine'), 'team logs in to the escape lobby')
    check(e2.is_visible('#closed') and not e2.is_visible('#raceSection'), 'race rooms hidden before the start')
    check('החדר שלכם' in e2.inner_text('#mine'), 'own room shown for testing')
    e2.screenshot(path=f'{SHOTS}/4-escape-before.png', full_page=True)

    print('7. the race')
    adm.click('.field:has(#escapeOpen) button'); adm.wait_for_timeout(500)
    flush()
    e2.reload(); e2.wait_for_selector('#raceSection', state='visible')
    rooms = e2.inner_text('#rooms')
    check('חדר הכחולים' in rooms and 'חדר team3' in rooms and 'חדר team2' not in rooms, 'race shows the other teams\' rooms, not its own')
    links = e2.eval_on_selector_all('#rooms a', 'as => as.map(a => a.href)')
    frags = []
    for url, wrong, right in [(links[0], 'abc', 'Open Sesame'), (links[1], 'BLUE', 'green')]:
        r = new_page(430, 900); r.goto(url); r.wait_for_timeout(300)
        check('Red Team' in r.inner_text('#teamLine'), 'room shows the playing team')
        r.fill('#guess', wrong); r.click('text=שלחו'); r.wait_for_function("document.getElementById('result').textContent.includes('נדחתה')")
        r.fill('#guess', right); r.click('text=שלחו'); r.wait_for_selector('.fragment')
        frags.append(r.inner_text('.fragment'))
        if len(frags) == 1: r.screenshot(path=f'{SHOTS}/5-room-solved.png', full_page=True)
    check(all(len(f) == 1 for f in frags), 'fragments received: ' + ''.join(frags))
    # a room token only works for its own room
    t_room1 = re.search(r'[?&]t=([^&]+)', links[0]).group(1)
    r = server('checkAnswer', 't03', t_room1, 'GREEN')
    check('error' in r, "a token for one room doesn't work in another room")
    check('error' in server('checkMaster', t_room1, ''.join(frags)), "a room token can't open the final door")
    flush()
    e2.reload(); e2.wait_for_selector('#doorSection', state='visible')
    e2.fill('#code', 'ZZ'); e2.click('text=פתחו'); e2.wait_for_function("document.getElementById('doorMsg').textContent.includes('נדחתה')")
    e2.fill('#code', ''.join(frags).lower()); e2.click('text=פתחו'); e2.wait_for_function("document.getElementById('doorMsg').textContent.includes('ברחתם')")
    check(True, 'final door opens with the right master code')
    e2.wait_for_timeout(500)
    check('ברחו' in e2.inner_text('#board'), 'board shows the escape')
    e2.screenshot(path=f'{SHOTS}/6-escape-done.png', full_page=True)

    print('8. teacher controls')
    adm.reload(); adm.wait_for_selector('#dash', state='visible')
    adm.click('.tab[data-tab=questions]')
    check('מה מודפס בסוף?' in adm.inner_text('#qRows') and adm.inner_text('#nQuestions') == '3', 'questions tab lists the questions')
    adm.click('#qRows button:has-text("תצוגה") >> nth=0'); adm.wait_for_timeout(200)
    check('חברו 1+2+3+4' in adm.inner_text('#qRows .qv.on') or 'h' in adm.inner_text('#qRows .qv.on'), 'teacher sees the answer and hints')
    adm.screenshot(path=f'{SHOTS}/0-admin-questions.png', full_page=True)
    adm.click('.tab[data-tab=teams]'); adm.click('button:has-text("חלוקת קטגוריות")'); adm.wait_for_timeout(500)
    allowed = server('teamLogin', codes['team2'])['result']['questions']['buckets']
    check(len(allowed) == 2, 'auto buckets: 2 per team')
    bad = server('saveQuestion', codes['team2'], {'bucket': [b for b in ['codes','read','logic','solve'] if b not in [x['id'] for x in allowed]][0],
                                                    'level': 1, 'title': 'x', 'text': 't', 'answer': 'a', 'hints': ['h']})
    check('קטגוריה' in bad.get('error', ''), 'a team can only write in its buckets')
    adm.click('.tab[data-tab=games]')
    check('פגעו במטרה' in adm.inner_text('#gameRows'), 'games tab lists the game')
    adm.click('#gameRows button:has-text("פרטים") >> nth=0'); adm.wait_for_timeout(200)
    check('חייזר' in adm.inner_text('#gameRows .more.on'), 'game details open: story')
    adm.screenshot(path=f'{SHOTS}/0-admin-games.png', full_page=True)
    adm.click('#gameRows .sw span >> nth=0'); adm.wait_for_timeout(500)
    flush()
    pub.goto(BASE + '?page=arcade'); pub.wait_for_timeout(600)
    check('פגעו במטרה' not in pub.inner_text('#grid'), 'hidden game leaves the arcade')
    adm.click('.tab[data-tab=settings]'); adm.click('label.sw:has(#uploadRooms) span'); adm.click('#saveBtn'); adm.wait_for_timeout(400)
    check('כתיבת שאלות סגורה' in adm.inner_text('#strip'), 'status strip: question writing closed')
    check('נסגרה' in server('saveQuestion', codes['team1'], {'bucket': 'codes', 'level': 1, 'title': 'x', 'text': 't', 'answer': 'a', 'hints': ['h']}).get('error', ''),
          'closed: questions refused')
    adm.click('.tab[data-tab=scores]'); adm.wait_for_timeout(200)
    check('Omer' in adm.inner_text('#scoreRows') and 'דנה' not in adm.inner_text('#scoreRows'), 'scores tab: real scores, tests hidden')
    adm.click('label.sw:has(#showTests) span'); check('דנה' in adm.inner_text('#scoreRows'), 'scores tab: tests on request')
    check('נסגר' in server('uploadItem', codes['team1'], 'room', {'title': 'x'}, room_tpl).get('error', ''), 'frozen: room uploads refused')
    adm.screenshot(path=f'{SHOTS}/7-admin.png', full_page=True)

    print('9. downloads and phone size')
    check('PLATFORM.checkAnswer' in get('/exec?download=room') and 'gameOver' in get('/exec?download=game'), 'templates download')
    home = new_page(390, 800); home.goto(BASE); home.screenshot(path=f'{SHOTS}/8-home-phone.png', full_page=True)

    print('10. logos, group photos and the big screen')
    art = new_page(600, 400)
    art.set_content('<body style="margin:0"><div style="width:600px;height:400px;background:linear-gradient(45deg,#ff3cac,#2bd2ff);'
                    'font:bold 90px Arial;color:#fff;display:grid;place-items:center">GROUP</div></body>')
    art.screenshot(path='/tmp/photo.jpg', type='jpeg')
    art.set_content('<body style="margin:0;background:transparent"><div style="width:300px;height:300px;border-radius:50%;'
                    'background:#ffd23f;font:900 120px Arial;display:grid;place-items:center">B</div></body>')
    art.screenshot(path='/tmp/logo.png', omit_background=True, clip={'x': 0, 'y': 0, 'width': 300, 'height': 300})
    adm.reload(); adm.wait_for_selector('#dash', state='visible')
    adm.click('.tab[data-tab=teams]')
    with adm.expect_file_chooser() as fc: adm.click('#teamGrid .team >> nth=0 >> .logo')
    fc.value.set_files('/tmp/logo.png')
    adm.wait_for_function("document.querySelector('#teamGrid .team .logo img')")
    with adm.expect_file_chooser() as fc: adm.click('#teamGrid .team >> nth=0 >> .photoRow button:has-text("העלאה")')
    fc.value.set_files('/tmp/photo.jpg')
    adm.wait_for_function("document.querySelector('#teamGrid .team').textContent.includes('צפייה')")
    adm.click('#teamGrid .team >> nth=0 >> button:has-text("עריכה")'); adm.fill('#tn_t01', 'הכחולים'); adm.click('#teamGrid button:has-text("שמירה")')
    adm.wait_for_timeout(400)
    check(adm.locator('#teamGrid .team').count() == 3 and 'קוד' in adm.inner_text('#teamGrid'), 'team edit saves and closes')
    adm.screenshot(path=f'{SHOTS}/0-admin-teams-logo.png', full_page=True)
    check(True, 'teacher uploads a logo and a group photo')
    logos = server('getTeamLogos')['result']
    check(list(logos) == ['t01'] and logos['t01'].startswith('data:image/png'), 'logo is public (PNG, shrunk)')
    check(len(logos['t01']) < 250000, 'logo is small: %d chars' % len(logos['t01']))
    check('error' in server('showGetPhoto', 'WRONG', 't01'), 'group photo needs the teacher code')
    ph = server('showGetPhoto', ADMIN, 't01')['result']
    check(ph.startswith('data:image/jpeg'), 'teacher gets the photo (JPEG, %d chars)' % len(ph))
    check(all('data:image/jpeg' not in json.dumps(server(f, *a)['result']) for f, a in
              [('getArcadeData', []), ('getEscapeData', ['']), ('getTeamLogos', [])]), 'photo never reaches the public lobbies')
    t1.reload(); t1.wait_for_selector('#dash', state='visible')
    check(t1.is_visible('#teamLogo') and t1.is_visible('#teamPhoto'), 'team area shows its own logo and photo')
    e2.reload(); e2.wait_for_timeout(800)
    check(e2.locator('#board img.tlogo').count() + e2.locator('#rooms img.tlogo').count() >= 1, 'escape lobby shows the logo')
    big = new_page(1600, 900)
    big.goto(BASE + '?page=show#teams')
    big.fill('#codeInput', ADMIN); big.click('#login button'); big.wait_for_timeout(1800)
    check(big.inner_text('#name') == 'הכחולים' and big.get_attribute('#photo', 'src').startswith('data:image/jpeg'), 'big screen: team slide with photo')
    big.screenshot(path=f'{SHOTS}/10-show-team.png')
    big.keyboard.press('ArrowLeft'); big.wait_for_timeout(1200)
    check(big.inner_text('#name') == 'Red Team', 'big screen: next team (no photo: falls back)')
    big.screenshot(path=f'{SHOTS}/11-show-team-nophoto.png')
    big.keyboard.press('g'); big.wait_for_timeout(1500)
    check(big.inner_text('#gtitle') == 'עוד לא הועלו משחקים', 'big screen: games mode with no visible games')
    server('adminSetStatus', ADMIN, 'game', 't01', 'live')
    big.reload(); big.wait_for_timeout(1500); big.keyboard.press('g'); big.wait_for_timeout(1500)
    check(big.inner_text('#gtitle') == 'פגעו במטרה' and 'חייזר' in big.inner_text('#gstory') and big.locator('#gbig img').count() == 1,
          'big screen: game slide with title, story and team logo')
    big.screenshot(path=f'{SHOTS}/15-show-game.png')
    adm_games = server('showGetGames', 'WRONG')
    check('error' in adm_games, 'game slides need the teacher code')
    big.keyboard.press('s'); big.wait_for_timeout(1500)
    check('Red Team' in big.inner_text('#race') and big.is_visible('#scoresMode'), 'big screen: scoreboard with the race')
    big.screenshot(path=f'{SHOTS}/12-show-scores.png')

    flush()
    pub.goto(BASE + '?page=arcade'); pub.wait_for_timeout(900)
    check(pub.locator('.cab:not(.example) .icon img').count() == 1, 'arcade cabinet shows the team logo')
    pub.screenshot(path=f'{SHOTS}/14-arcade-logo.png', full_page=True)

    print('11. the game guide')
    gd = new_page(390, 800)
    gd.goto(BASE + '?page=guide-game'); gd.wait_for_timeout(500)
    txt = gd.inner_text('body')
    check(all(x in txt for x in ['התחרות', 'מי עושה מה', 'קובץ אחד בלבד', 'YOUR GAME STARTS HERE', 'gameOver(score)']), 'guide page has all the sections')
    check(gd.get_attribute('#dlGame', 'href').endswith('?download=game'), 'guide links to the template download')
    gd.screenshot(path=f'{SHOTS}/13-guide-phone.png', full_page=True)
    tv = server('teamLogin', codes['team1'])['result']['game']
    check(tv['story'].startswith('חייזר') and 'עומר' in tv['credits'], 'story and "who did what" are saved')
    check('guide-game' in t1.get_attribute('#guideLink', 'href'), 'team area links to the guide')
    browser.close()

print('\nsheet reads:', stats()['counters'])
print(f'{checks - len(errors)}/{checks} checks passed')
if errors:
    print('\n'.join('FAIL: ' + e for e in errors)); sys.exit(1)
