# CS Day: Arcade + Escape Rooms

One Google Apps Script web app serves everything. Teams upload their games and rooms
on the site itself; the files go to the teacher's Drive, never to this repo.

| Link | Page |
|---|---|
| `<web app URL>` | Home |
| `<web app URL>?page=arcade` | Arcade lobby: game cabinets + live top 5 |
| `<web app URL>?page=escape` | The escape race: team login, 4 locks, hints, live points |
| `<web app URL>?page=team` | Team area: upload and test (team code) |
| `<web app URL>?page=admin` | Teacher page (teacher code) |
| `<web app URL>?page=show` | The big screen, for the projector (teacher code) |
| `<web app URL>?page=guide-game` | Instructions for teams: how to build a game (Hebrew) |
| `<web app URL>?page=guide-questions` | Instructions for teams: how to write an escape-race question (Hebrew) |
| `<web app URL>?page=learn-codes` | A short self-paced course on ciphers: tools to try, challenges (Hebrew) |
| `<web app URL>?game=<id>` / `?room=<id>` | One game / one room |

## How it works

- **Teams and codes.** The teacher adds teams on the teacher page; each gets a 6-character code
  (print the code cards from there). A team uses its code in the team area and in the escape lobby.
- **Logos and group photos.** The teacher uploads them in the teams table (the browser shrinks them first).
  Logos are public: arcade cabinets, the escape lobby, code cards, the big screen. Group photos are students:
  only the teacher (teacher page, big screen) and the team itself (team area) see them. Both are saved
  privately in the Drive folder and served through the app; there are no public Drive links.
- **The big screen** (`?page=show`): a slideshow of the teams (photo, logo, name, members), "games coming soon"
  (each uploaded game: team logo, name, how to play, its story; works before the arcade opens, as promotion),
  and a live scoreboard (the race with logos and progress bars, the arcade leaders). "Auto" goes teams → games → scores.
  Keys: T teams · G games · S scoreboard · A auto · ← → next/previous · F full screen.
- **Uploads.** A team uploads one game and/or one room (an HTML file + details; for a room, the answer).
  Re-uploading makes a new version. The game/room id is the team id (`t01`, `t02`, ...).
  The platform picks each room's fragment.
- **Hidden until the opening.** Two opening times: the arcade and the escape race.
  Before an opening, a team sees only its own game/room (from the team area), with a "test mode" badge,
  and nothing it does counts. The teacher sees everything, always.
- **The escape race.** Teams write 1–3 questions each (form in the team area, 4 buckets; see
  `cs_day_2027/ESCAPE_DESIGN.md` in the teaching project). The teacher builds the rooms (or they are built when the
  race opens): one question per bucket, never the team's own, the same total level. Teams answer on `?page=escape`.
  Points: +10 a lock, +10 escaping, escape order 10…1, −2 a hint, +3 a question written (up to 3), −3 a question nobody
  solved (after the race ends). The teacher's race tab shows every room and its progress, ends the race, and resets
  it after a dry run (teams and questions stay).
- **Teacher controls.** Opening times (or "open now"), closing uploads (games and rooms separately),
  showing or hiding the example games/rooms, hiding a game/room, changing a room's answer,
  hiding a score (rude name or cheating), reading each team's AI log.
- **Load.** Apps Script runs at most 30 requests at once for the account that deploys it.
  Page loads and lobby polls are answered from the cache (`CacheService`), not from the sheet;
  the lobbies are recomputed every 10–15 seconds. Only score saves and answers write to the sheet.

## The contract between a game/room and the platform

The platform injects a `PLATFORM` object into every game and room page (`src/platform.html`).
That's the only connection, so student files never call `google.script` themselves:

| | |
|---|---|
| `PLATFORM.saveScore(player, score, done)` | games, called by the template's `gameOver(score)` |
| `PLATFORM.checkAnswer(guess, done)` | rooms, called by the template's submit button |
| `PLATFORM.test`, `.teamName`, `.lobbyUrl` | test mode, the playing team, the way back |

Links carry a signed token (`&t=...`) that works for one game or one room only, so a room can't
use the token it receives to answer other rooms or to upload. Team codes never appear in links.

The student version of the rules (Hebrew): [student/README.md](student/README.md).
The templates: `src/templates/game.html` and `src/templates/room.html` (downloadable from the team area).

## What's in this folder

```
.clasp.json         the Apps Script project (script ID); clasp pushes src/
deploy.sh           pull + push + deploy in one command
src/                exactly what goes to Apps Script
  Code.gs           router + serving games/rooms (injects PLATFORM)
  Data.gs           setup(), settings, the spreadsheet, the cache
  Teams.gs          teams, codes, signed tokens
  Items.gs          uploads (Drive), who sees what, the team area
  Arcade.gs         scores, the arcade lobby
  Questions.gs      the race questions: the team form, buckets, the teacher's review
  Race.gs           rooms, answers, hints, points, reset
  Admin.gs          the teacher page
  Media.gs          team logos and group photos, the big screen's data
  Examples.gs       the list of example games
  platform.html     the PLATFORM object
  home.html, team.html, admin.html, show.html, race.html, guide-game.html, arcade/lobby.html
  templates/        the game template for teams
  examples/         example games
student/README.md   the rules for students (Hebrew)
dev/                local emulator + end-to-end test (not pushed)
```

## One-time setup (teacher)

1. **Install clasp** (needs Node.js): `npm install -g @google/clasp`
2. **Turn on the Apps Script API**: https://script.google.com/home/usersettings
3. **Log in:** `clasp login`
4. **The project:** use the existing one in `.clasp.json`, or create a new one at script.google.com
   and put its script ID in `.clasp.json`.
5. **Push:** from this folder run `clasp push` (answer **yes** about the manifest).
6. **Setup:** in the Apps Script editor, choose `setup` and click Run. Approve the permissions
   (Sheets, Drive). The log prints the spreadsheet link, the uploads folder link and the **teacher code**.
7. **Deploy:** Deploy → New deployment → **Web app** → Execute as **Me**, Who has access **Anyone** → Deploy.
   Save the URL and the deployment ID (`echo AKfy... > .deployment-id`).
8. **Teacher page:** open `<URL>?page=admin`, log in with the teacher code, add the teams, print the code cards.

If students sign in with school Google accounts and "Anyone" is blocked by the school admin,
change `"access"` in `src/appsscript.json` to `"DOMAIN"`.

Upgrading from the first version (pull requests + `Games.gs`/`Rooms.gs`): run `setup()` once more after pushing.
It adds the new tabs (Teams, Items) and settings and keeps the old data.

## Every update after that

```bash
./deploy.sh "short note"
```

`git pull` → `clasp push` → `clasp deploy` on the same deployment, so the URL never changes.
Only the platform lives in this repo: team uploads don't need a deploy.

## Developing locally (no Google needed)

```bash
node dev/emulator.js 8080          # then open http://localhost:8080/exec
python3 dev/e2e_test.py            # in another terminal: the full flow in headless Chrome
```

The emulator runs the real `src/*.gs` files with in-memory Sheets, Drive, cache and properties.
It prints a teacher code at start. The test goes through the whole day: teams, uploads, test mode,
opening, scores, the race, the final door and the teacher controls.

Every page also opens by double-click (lobbies show sample data with a yellow banner).
