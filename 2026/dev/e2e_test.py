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
    adm.fill('#arcadeOpen', tomorrow); adm.fill('#escapeOpen', tomorrow.replace('09:00', '11:00')); adm.fill('#maxQuestions', '3')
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
    check(t1.is_visible('#logoutBtn') and not t1.is_visible('#editPanel'), 'header: logout on top, edit panel closed')
    check('בונים משחק עכשיו' in t1.inner_text('#statusCards') and 'אפשר לכתוב שאלות' in t1.inner_text('#statusCards'), 'status cards: what to do now')
    t1.set_input_files('#gameFile', game_file)
    t1.fill('#gameTitle', 'פגעו במטרה'); t1.fill('#gameDesc', 'לחצו על העיגול')
    t1.fill('#gameStory', 'חייזר קטן מחפש את הדרך הביתה.')
    t1.fill('#gameCredits', 'דנה: הסיפור\nעומר: הבקשות ל-AI')
    t1.fill('#gameAi', 'Claude. "make the target smaller each time". It forgot pointerdown; we fixed it.')
    t1.click('#gameBtn'); t1.wait_for_function("document.getElementById('gameMsg').textContent.includes('הועלה')")
    check('גרסה 1' in t1.inner_text('#gameStatus'), 'game uploaded, version 1')
    check('הועלה ✔' in t1.inner_text('#teamTabs'), 'the game tab shows it was uploaded')
    t1.screenshot(path=f'{SHOTS}/1a-team-game-tab.png', full_page=True)

    print('2b. escape-race questions: the team writes them in the card')
    t1.click('#teamTabs .tab[data-tab=questions]')
    check(t1.is_visible('#qCard') and not t1.is_visible('#gameCard'), 'team area: tabs for the game and the questions')
    t1.click('#qNew'); t1.wait_for_selector('#qStep1', state='visible')
    check(t1.locator('#qBucketCards .bcard').count() == 4, 'step 1: four bucket cards with explanations')
    t1.click('#qBucketCards .bcard:has-text("קריאת קוד")'); t1.wait_for_selector('#qStep2', state='visible')
    check('מריצים אותו' in t1.inner_text('#qGuide') and 'דוגמה' in t1.inner_text('#qGuide'), 'the guide for "reading code" with an example')
    check(t1.is_visible('#qCode') and 'הקוד' in t1.inner_text('#edCodeLbl'), 'the card asks for the code')
    t1.click('#qGuide button:has-text("מילוי הדוגמה")'); t1.wait_for_timeout(200)
    check(t1.input_value('#qAnswer') == '16' and 'x = x * 2' in t1.input_value('#qCode'), 'the example fills the card')
    t1.screenshot(path=f'{SHOTS}/1b-question-editor.png', full_page=True)
    t1.fill('#qTitle', 'מה מודפס?'); t1.fill('#qText', 'מה התוכנית מדפיסה בסוף?')
    t1.fill('#qCode', 'int s = 0;\nfor (int i = 1; i <= 4; i++) s += i;\nSystem.out.println(s);')
    t1.fill('#qAnswer', ''); t1.fill('#qHint2', '')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_timeout(300)
    check('חסרה התשובה' in t1.inner_text('#qEditMsg'), 'a question without an answer is refused')
    t1.fill('#qAnswer', '10'); t1.fill('#qAlso', 'עשר'); t1.fill('#qHint1', 'חברו 1+2+3+4')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_function("document.getElementById('qMsg').textContent.includes('נשמרה')")
    check('מה מודפס?' in t1.inner_text('#qList') and not t1.is_visible('#qEditor'), 'question saved and listed')
    t1.click('#qList .qItem >> nth=0 >> button:has-text("עריכה")'); t1.wait_for_selector('#qStep2', state='visible')
    check(t1.input_value('#qTitle') == 'מה מודפס?' and not t1.is_visible('#qChangeBucket'), 'editing opens the card with the question')
    t1.fill('#qTitle', 'מה מודפס בסוף?')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_function("document.getElementById('qList').textContent.includes('מה מודפס בסוף?')")
    check(True, 'question edited')
    t1.click('#qList .qItem >> nth=0 >> button:has-text("תצוגה")'); t1.wait_for_timeout(200)
    check('System.out.println(s)' in t1.inner_text('#qPreview') and 'עשר' not in t1.inner_text('#qPreview'), 'view: the question without the answer')
    def try_answer(text):
        t1.eval_on_selector('#tryMsg', 'm => m.textContent = ""')
        t1.fill('#tryAnswer', text); t1.click('#tryBtn')
        t1.wait_for_function("/מתקבל/.test(document.getElementById('tryMsg').textContent)")
        return t1.inner_text('#tryMsg')
    check('✔' in try_answer('עשר') and '✖' in try_answer('11'), 'authors can check an answer in the view (also-accept works)')
    t1.click('#qNew'); t1.click('#qBucketCards .bcard:has-text("פותרים עם קוד")')
    check(t1.is_visible('#qSolution') and t1.input_value('#qTitle') == '', '"solve with code": a new empty card that asks for the program')
    t1.click('#qLevelChips button[data-level="3"]'); t1.fill('#qTitle', 'סכום'); t1.fill('#qText', 'סכום המספרים 1..1000 שמתחלקים ב-3 או ב-7?')
    t1.fill('#qAnswer', '214216'); t1.fill('#qHint1', 'לולאה ו-%')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_timeout(300)
    check('התוכנית' in t1.inner_text('#qEditMsg'), 'refused without the program')
    t1.fill('#qSolution', 'int s=0; for(int i=1;i<=1000;i++) if(i%3==0||i%7==0) s+=i;')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_function("document.querySelectorAll('#qList .qItem').length == 2")
    t1.click('#qList .qItem >> nth=1 >> button:has-text("מחיקה")'); t1.wait_for_function("document.querySelectorAll('#qList .qItem').length == 1")
    check(True, 'question deleted')
    print('2c. an expression question (like the 24 game)')
    t1.click('#qNew'); t1.click('#qBucketCards .bcard:has-text("היגיון ומספרים")')
    check(t1.is_visible('#qTypeBox') and not t1.is_visible('#edExprBox'), 'logic: answer type switch, starts as word/number')
    t1.click('#qGuide button:has-text("מילוי דוגמת 24")'); t1.wait_for_timeout(200)
    check(t1.is_visible('#edExprBox') and t1.input_value('#qNumbers') == '8, 8, 3, 3' and t1.input_value('#qTarget') == '24',
          'the 24 example fills numbers and target in the card')
    t1.screenshot(path=f'{SHOTS}/1d-question-24.png', full_page=True)
    t1.fill('#qExprSolution', '8*3')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_timeout(300)
    check('הפתרון שלכם לא עובד' in t1.inner_text('#qEditMsg'), "a solution that doesn't work is refused")
    t1.fill('#qExprSolution', '8÷(3−8÷3)')
    t1.click('#qEditor button:has-text("שמירה")'); t1.wait_for_function("document.querySelectorAll('#qList .qItem').length == 2")
    q24 = [q for q in server('teamLogin', codes['team1'])['result']['questions']['list'] if q['answerType'] == 'expr'][0]
    check(q24['numbers'] == '8, 8, 3, 3' and q24['answer'] == '24', 'saved as an expression question')
    t1.click('#qList .qItem >> nth=1 >> button:has-text("תצוגה")'); t1.wait_for_timeout(200)
    check('צריך להגיע ל' in t1.inner_text('#qPreview'), 'the view shows the numbers and the target')
    check('✔' in try_answer('8/(3-8/3)') and 'לא מתקבל' in try_answer('8+8+3+3'), 'authors can check a 24 expression in the view')
    t1.click('#qList .qItem >> nth=1 >> button:has-text("מחיקה")'); t1.wait_for_function("document.querySelectorAll('#qList .qItem').length == 1")
    t1.click('#qNew'); t1.click('#qBucketCards .bcard:has-text("קודים וצפנים")')
    check('learn-codes' in t1.eval_on_selector('#qGuide a', 'a => a.href'), 'the codes guide in the editor links to the course')
    t1.screenshot(path=f'{SHOTS}/1c-questions-codes.png', full_page=True)
    t1.click('#qEditor button:has-text("ביטול") >> nth=-1')
    check('ההודעה המוצפנת' in server('saveQuestion', codes['team1'], {'bucket': 'codes', 'level': 1, 'title': 'x', 'text': 't', 'answer': 'a', 'hints': ['h']}).get('error', ''),
          'a codes question needs the encrypted message (server)')
    for i in range(2): server('saveQuestion', codes['team1'], {'bucket': 'codes', 'level': 1, 'title': 'x%d' % i, 'text': 't', 'code': 'QW', 'answer': 'a', 'hints': ['h']})
    dup = {'bucket': 'codes', 'level': 1, 'title': 'x0', 'text': 't', 'code': 'QW', 'answer': 'a', 'hints': ['h']}
    n_before = len(server('teamLogin', codes['team1'])['result']['questions']['list'])
    check(len(server('saveQuestion', codes['team1'], dup)['result']['questions']['list']) == n_before, 'saving the same new question twice keeps one copy')
    check('3' in server('saveQuestion', codes['team1'], {'bucket': 'codes', 'level': 1, 'title': 'x', 'text': 't', 'code': 'QW', 'answer': 'a', 'hints': ['h']}).get('error', ''),
          'a 4th question is refused')
    others = server('teamLogin', codes['team2'])['result']['questions']['list']
    check(others == [], "a team doesn't see other teams' questions")
    t1.screenshot(path=f'{SHOTS}/1-team-page.png', full_page=True)
    t1.click('#teamTabs .tab[data-tab=game]')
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

    bad = server('uploadItem', codes['team2'], 'game', {'title': 'x'}, '<html><body>no game here</body></html>')
    check('gameOver' in bad.get('error', ''), 'a game file without gameOver() is refused')
    check(server('uploadItem', 'NOPE12', 'game', {'title': 'x'}, game_html).get('error') == 'קוד הצוות לא נכון', 'wrong team code is refused')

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

    print('6. the race: questions, rooms, before the start')
    Q = lambda b, lvl, t, ans: {'bucket': b, 'level': lvl, 'title': t, 'text': 'שאלה ' + t, 'answer': ans,
                                'code': 'CODE' if b in ('codes', 'read') else '',
                                'hints': ['רמז א', 'רמז ב'], 'solution': 'code' if b == 'solve' else ''}
    for name, qs in [('team2', [Q('codes', 2, 'צופן', 'BYTE'), Q('logic', 1, 'סדרה', '30'), Q('solve', 3, 'סכום', '214216')]),
                     ('team3', [Q('read', 2, 'לולאה', '15'),
                                dict(Q('logic', 2, '24', '24'), answerType='expr', numbers='8,8,3,3', solution='8/(3-8/3)'),
                                Q('solve', 2, 'ספרות', '7')])]:
        for q in qs:
            check('result' in server('saveQuestion', codes[name], q), f'{name} writes "{q["title"]}"')
    e2 = new_page(430, 900)
    e2.goto(BASE + '?page=escape')
    e2.fill('#codeInput', codes['team2']); e2.click('button:has-text("כניסה")'); e2.wait_for_selector('#teamBox', state='visible')
    check('Red Team' in e2.inner_text('#teamName'), 'team logs in to the race')
    check(e2.is_visible('#before') and not e2.is_visible('#raceBox'), 'before the start: rules, no questions')
    tok2 = server('raceLogin', codes['team2'])['result']['token']
    check(server('getRace', tok2)['result']['room'] == [], 'the room stays hidden before the start')
    e2.screenshot(path=f'{SHOTS}/4-race-before.png', full_page=True)
    adm.click('.tab[data-tab=race]'); adm.click('button:has-text("בניית חדרים")'); adm.wait_for_timeout(500)
    race = server('adminGetData', ADMIN)['result']['race']
    check(race['built'] == 3 and all(len(t['room']) == 4 for t in race['teams']), 'teacher builds 3 rooms of 4 questions')
    check(all(q['team'] != t['id'] for t in race['teams'] for q in t['room']), "no team gets its own question")
    check(all(sorted(q['bucket'] for q in t['room']) == ['codes', 'logic', 'read', 'solve'] for t in race['teams']), 'one question from each bucket')
    adm.screenshot(path=f'{SHOTS}/5-admin-race.png', full_page=True)

    print('7. the race')
    adm.click('.tab[data-tab=settings]'); adm.click('.field:has(#escapeOpen) button'); adm.wait_for_timeout(500)
    flush()
    e2.reload(); e2.wait_for_selector('#raceBox', state='visible')
    check(e2.locator('#locks .lock').count() == 4, 'the team sees 4 locks')
    answers = {q['id']: ('(8)/(3 − 8÷3)' if q['answerType'] == 'expr' else q['answer'])
               for q in server('adminGetData', ADMIN)['result']['questions']}
    check('"answer"' not in json.dumps(server('getRace', tok2)['result']), 'no answers reach the race page')
    room = server('getRace', tok2)['result']['room']
    e2.click('#locks .lock >> nth=0'); e2.wait_for_selector('#guess')
    e2.fill('#guess', 'wrong'); e2.click('#question button:has-text("בדיקה")')
    e2.wait_for_function("document.getElementById('answerMsg') && document.getElementById('answerMsg').textContent.includes('לא נכון')")
    check(True, 'a wrong answer is refused')
    e2.click('#question button:has-text("רמז 1")'); e2.wait_for_function("document.querySelector('#question .hint')")
    check('רמז 1:' in e2.inner_text('#question .hint'), 'a hint opens')
    e2.screenshot(path=f'{SHOTS}/5b-race-question.png', full_page=True)
    ex = [i for i, q in enumerate(room) if q.get('expr')]
    check(len(ex) == 1, 'team2 got the 24 question')
    e2.click(f'#locks .lock >> nth={ex[0]}'); e2.wait_for_selector('#question .expr')
    e2.fill('#guess', '8'); e2.click('#question .ops button:has-text("×")'); e2.click('#question .ops button:has-text("(")')
    check(e2.input_value('#guess') == '8*(', 'operator buttons type into the answer')
    e2.fill('#guess', '8*3'); e2.click('#question button:has-text("בדיקה")')
    e2.wait_for_function("document.getElementById('answerMsg') && document.getElementById('answerMsg').textContent.includes('כל המספרים')")
    check(True, 'a wrong expression gets a clear reason')
    e2.screenshot(path=f'{SHOTS}/5c-race-24.png', full_page=True)
    for i, q in enumerate(room):
        e2.evaluate("id => { if (open !== id) openQuestion(id); }", q['id']); e2.wait_for_selector('#guess')
        if q['bucket'] == 'solve':
            check(e2.is_visible('#shareCode'), '"solve with code": an optional box for the team\'s code')
            e2.fill('#shareCode', 'int s = 0; // our solution')
        e2.fill('#guess', ' ' + answers[q['id']].lower() + ' '); e2.click('#question button:has-text("בדיקה")')
        e2.wait_for_function(f"document.querySelectorAll('#locks .lock.solved').length == {i + 1}")
    check(e2.is_visible('#door') and 'ברחתם' in e2.inner_text('#door'), 'all 4 locks: the door opens')
    rq = [q for t in server('adminGetData', ADMIN)['result']['race']['teams'] if t['name'] == 'Red Team' for q in t['room'] if q['bucket'] == 'solve'][0]
    check(rq['code'] == 'int s = 0; // our solution', 'the shared code reaches the teacher')
    sq = [q for q in room if q['bucket'] == 'solve'][0]
    r = server('raceShareCode', tok2, sq['id'], 'int s = 1; // better')
    check([q for q in r['result']['room'] if q['id'] == sq['id']][0]['myCode'] == 'int s = 1; // better', 'code can be updated after solving')
    check('error' in server('raceShareCode', tok2, [q for q in room if q['bucket'] != 'solve'][0]['id'], 'x'), 'code only for "solve with code" questions')
    me = server('getRace', tok2)['result']['me']
    check(me['order'] == 1 and me['points'] == {'locks': 40, 'escape': 10, 'order': 10, 'hints': -2, 'wrote': 9, 'unsolved': 0},
          'points: 40 locks + 10 escape + 10 first − 2 hint + 9 questions = %d' % me['total'])
    e2.screenshot(path=f'{SHOTS}/6-race-done.png', full_page=True)
    tok1 = server('raceLogin', codes['team1'])['result']['token']
    r1 = server('getRace', tok1)['result']['room']
    server('raceAnswer', tok1, r1[0]['id'], answers[r1[0]['id']])
    not_mine = [q['id'] for q in room if q['id'] not in [x['id'] for x in r1]]
    if not_mine: check('error' in server('raceAnswer', tok1, not_mine[0], 'x'), "a team can't answer a question outside its room")
    check('error' in server('raceAnswer', 'bad.race.token', r1[1]['id'], 'x'), 'a fake token is refused')
    flush()
    board = server('getRaceBoard')['result']['board']
    check([b['name'] for b in board][:2] == ['Red Team', 'הכחולים'], 'board: ordered by points')

    print('8. teacher controls')
    adm.reload(); adm.wait_for_selector('#dash', state='visible')
    adm.click('.tab[data-tab=questions]')
    check('מה מודפס בסוף?' in adm.inner_text('#qRows') and adm.inner_text('#nQuestions') == '9', 'questions tab lists the questions')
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
    adm.screenshot(path=f'{SHOTS}/7-admin.png', full_page=True)

    print('9. downloads and phone size')
    check('gameOver' in get('/exec?download=game'), 'game template downloads')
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
    adm.click('#teamGrid .team >> nth=0 >> summary')
    with adm.expect_file_chooser() as fc: adm.click('#teamGrid .team >> nth=0 >> button:has-text("העלאת תמונת קבוצה")')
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
              [('getArcadeData', []), ('getRaceBoard', []), ('getTeamLogos', [])]), 'photo never reaches the public lobbies')
    t1.reload(); t1.wait_for_selector('#dash', state='visible')
    check(t1.is_visible('#teamLogo') and t1.is_visible('#teamPhoto'), 'team area shows its own logo and photo')
    e2.reload(); e2.wait_for_timeout(800)
    check(e2.locator('#board img').count() >= 1, 'race board shows the logo')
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

    gq = new_page(390, 800)
    gq.goto(BASE + '?page=guide-questions'); gq.wait_for_timeout(400)
    txt = gq.inner_text('body')
    check(all(x in txt for x in ['קודים וצפנים', 'קריאת קוד', 'היגיון ומספרים', 'פותרים עם קוד', '214216', 'הניקוד', 'בלי AI']), 'questions guide: buckets, examples, points, no AI')
    check(gq.evaluate('document.documentElement.scrollWidth') <= 390, 'questions guide fits a phone')
    gq.screenshot(path=f'{SHOTS}/13b-guide-questions-phone.png', full_page=True)
    check('guide-questions' in t1.get_attribute('#qGuideLink', 'href'), 'the questions tab links to the guide')
    check('learn-codes' in t1.get_attribute('#learnLink', 'href'), 'the questions tab links to the cipher course')

    print('11a. the cipher course')
    lc = new_page(390, 800)
    lc.goto(BASE + '?page=learn-codes'); lc.wait_for_timeout(400)
    check(lc.inner_text('#revOut') == 'םלוע םולש', 'reverse tool')
    check(lc.inner_text('#numOut') == '10-1-22-1', 'letters-as-numbers tool (JAVA)')
    check(lc.inner_text('#caesarOut') == 'HVFDSH URRP', 'Caesar tool (shift 3)')
    lc.fill('#caesarShift', '13'); lc.dispatch_event('#caesarShift', 'input')
    check(lc.inner_text('#caesarOut') == 'RFPNCR EBBZ', 'Caesar tool (shift 13)')
    check(lc.inner_text('#morseOut') == '... --- ...', 'Morse tool (SOS)')
    check('= 13' in lc.inner_text('#bitSum').replace('\n', ' ') or '13' in lc.inner_text('#bitSum'), 'binary bits start at 13')
    lc.click('#bits .bit >> nth=1 >> button'); check('77' in lc.inner_text('#bitSum') and 'M' in lc.inner_text('#bitSum'), 'clicking a bit: 64 + 13 = 77 = M')
    check(lc.inner_text('#binNumOut') == '00001101', 'number to binary (13)')
    check(lc.inner_text('#asciiOut') == '72 105 33', 'ASCII tool (Hi!)')
    course_answers = {'reverse': 'תוכנה', 'numbers': 'code', 'caesar': 'java', 'morse': 'bug', 'binary': '42', 'ascii': 'c s', 'combo': 'JAVA'}
    for sec, ans in course_answers.items():
        lc.fill(f'#{sec} .challenge input', 'wrong'); lc.click(f'#{sec} .challenge button')
        wrong = 'עוד לא' in lc.inner_text(f'#{sec} .challenge .msg')
        lc.fill(f'#{sec} .challenge input', ans); lc.click(f'#{sec} .challenge button')
        check(wrong and 'נכון' in lc.inner_text(f'#{sec} .challenge .msg'), f'challenge "{sec}": wrong refused, "{ans}" accepted')
    check(lc.locator('#toc a.done').count() == 7, 'all 7 marked done in the menu')
    url_before = lc.url
    lc.evaluate('window.scrollTo(0, 0)'); lc.click('#toc a[href="#ascii"]'); lc.wait_for_timeout(800)
    check(lc.url == url_before and lc.evaluate('window.scrollY') > 1000, 'menu links scroll in the page (no navigation)')
    check(lc.evaluate('document.documentElement.scrollWidth') <= 390, 'the course fits a phone')
    lc.screenshot(path=f'{SHOTS}/13c-learn-codes-phone.png', full_page=True)

    print('11b. the team edits its own logo and members')
    before = server('getTeamLogos')['result'].get('t01', '')
    t1.set_input_files('#logoFile', '/tmp/photo.jpg')
    t1.wait_for_function("document.getElementById('teamMsg').textContent.includes('הלוגו נשמר')")
    after = server('getTeamLogos')['result'].get('t01', '')
    check(after and after != before and len(after) < 250000, 'the team replaces its logo (shrunk)')
    t1.click('.hero button:has-text("עריכה")'); t1.fill('#membersInput', 'דנה, עומר, נועה')
    t1.click('#editPanel button:has-text("שמירה")'); t1.wait_for_function("document.getElementById('teamMembers').textContent.includes('נועה')")
    tm = [t for t in server('adminGetData', ADMIN)['result']['teams'] if t['id'] == 't01'][0]
    check(tm['members'] == 'דנה, עומר, נועה' and tm['name'] == 'הכחולים', 'members saved; the name stays the teacher\'s')
    check('error' in server('adminSetTeamImage', codes['team1'], 't01', 'photo', ''), "a team code can't change the group photo")
    t1.screenshot(path=f'{SHOTS}/1e-team-header.png')

    print('12. the end of the race, and the reset after a dry run')
    adm.reload(); adm.wait_for_selector('#dash', state='visible'); adm.click('.tab[data-tab=race]')
    adm.click('#pane-race button:has-text("סיום המרוץ עכשיו")'); adm.wait_for_timeout(500)
    check('המרוץ נגמר' in adm.inner_text('#strip'), 'teacher ends the race')
    check('נגמר' in server('raceAnswer', tok1, r1[1]['id'], answers[r1[1]['id']]).get('error', ''), 'no answers after the end')
    flush()
    board = server('getRaceBoard')['result']['board']
    check(any(b['points']['unsolved'] < 0 for b in board), 'after the end: −3 for questions nobody solved')
    adm.click('#pane-race summary'); adm.click('#pane-race button:has-text("איפוס המרוץ")'); adm.wait_for_timeout(500)
    d = server('adminGetData', ADMIN)['result']
    check(d['race']['status'] == 'before' and d['race']['built'] == 0 and len(d['questions']) == 9 and len(d['teams']) == 3,
          'reset: race back to the start, teams and questions kept')
    check(all(b['points']['locks'] == 0 for b in server('getRaceBoard')['result']['board']), 'reset: no race points left')
    adm.click('.tab[data-tab=teams]'); adm.click('#teamGrid .team >> nth=2 >> summary'); adm.click('#teamGrid .team >> nth=2 >> button:has-text("מחיקת הצוות")'); adm.wait_for_timeout(500)
    d = server('adminGetData', ADMIN)['result']
    check(len(d['teams']) == 2 and len(d['questions']) == 6, 'deleting a practice team removes its questions')
    adm.click('.tab[data-tab=settings]'); adm.fill('#maxQuestions', ''); adm.click('label.sw:has(#uploadRooms) span'); adm.click('#saveBtn'); adm.wait_for_timeout(400)
    r = server('saveQuestion', codes['team1'], {'bucket': 'codes', 'level': 1, 'title': 'מילואים', 'text': 't', 'code': 'QW', 'answer': 'a', 'hints': []})
    check('result' in r and len(r['result']['questions']['list']) == 4 and r['result']['questions']['max'] == 0, 'no limit: a 4th question is accepted')
    check(r['result']['questions']['list'][-1]['hints'] == [], 'a question without hints is accepted')

    # ---------- students and the live team draw ----------
    adm.click('.tab[data-tab=students]'); adm.wait_for_timeout(300)
    adm.click('#pane-students summary'); adm.click('#pane-students button:has-text("לדוגמה")'); adm.wait_for_selector('#stPots .pot')
    st = server('adminGetStudents', ADMIN)['result']
    check(len(st['students']) == 100 and len(st['slots']) == 20 and adm.locator('#stPots .pot').count() == 5,
          'students tab: 100 demo students in 5 pots, 20 teams')
    check(server('getDraw', 'WRONG').get('error') == 'קוד המורה לא נכון', 'the draw needs the teacher code')
    scr = new_page(); scr.goto(BASE + '?page=draw'); scr.fill('#codeInput', ADMIN); scr.click('#login button')
    scr.wait_for_selector('#teams .team'); scr.wait_for_timeout(300)
    check(scr.locator('#teams .team').count() == 20 and 'מתוך 5' in scr.inner_text('#round'), 'draw screen: 20 team cards, round 1 of 5')
    scr.keyboard.press('Space'); scr.wait_for_function('!busy && state.drawn === 1', timeout=20000)
    check(scr.locator('#teams .m:not(.empty)').count() == 1, 'spin: one student lands in a team card')
    scr.keyboard.press('KeyZ'); scr.wait_for_function('!busy && state.drawn === 0', timeout=10000)
    check(True, 'undo: the student goes back to the wheel')
    for _ in range(5): r = server('drawPot', ADMIN)['result']
    st = server('adminGetStudents', ADMIN)['result']['students']
    teams = {}
    for x in st: teams.setdefault(x['slot'], []).append(x)
    size = {}
    for x in st: size[x['class']] = size.get(x['class'], 0) + 1
    spread = lambda m: all(sum(1 for y in m if y['class'] == c) <= max(1, -(-size[c] // 20)) for c in size)
    ok = all(len(m) == 5 and len({x['pot'] for x in m}) == 5 and spread(m) for m in teams.values())
    check(r['state']['drawn'] == 100 and len(teams) == 20 and ok, 'draw: 20 teams of 5, one from each pot, classes spread')
    check(all(k not in json.dumps(r['state']) for k in ('level', 'tag', 'pot')), 'the draw screen never gets levels, tags or pots')
    rounds = {}
    for x in st: rounds.setdefault(x['round'], set()).add(x['pot'])
    check(len(rounds) == 5 and all(len(p) >= 3 for p in rounds.values()), 'the rounds on screen mix students from different pots')
    adm.click('.tab[data-tab=students]'); adm.click('#pane-students button:has-text("יצירת צוותים")'); adm.wait_for_timeout(600)
    d = server('adminGetData', ADMIN)['result']
    check(len(d['teams']) == 22 and any(t['name'] == 'השועלים' and len(t['members'].split(',')) == 5 for t in d['teams']),
          'the draw becomes 20 real teams with members')
    browser.close()

print('\nsheet reads:', stats()['counters'])
print(f'{checks - len(errors)}/{checks} checks passed')
if errors:
    print('\n'.join('FAIL: ' + e for e in errors)); sys.exit(1)
