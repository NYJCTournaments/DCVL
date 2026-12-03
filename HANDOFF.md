# DCVL Tournament App — Handoff

**Read this together with [CLAUDE.md](CLAUDE.md).** CLAUDE.md holds the permanent rules
(working rules, architecture, scoring, tie-breakers, auction, privacy). This file holds
*where the build stands*, *why things are the way they are*, and *what comes next*.

- Owner: AL (Alpesh Shah). Tournament: Sun Feb 7, 2027 (rain date Feb 14).
- Last updated: 2026-11-05, at the end of Phase 2.
- Engine tests: **125 passing** (`node --test "docs/engine/**/*.test.js"`).

---

## 1. Status at a glance

| Area | State |
|---|---|
| `docs/engine/` — scoring, standings, tie-breakers, rules parsing, games reader | **Done**, fully tested |
| Rules live in Google Sheet tabs (Rules, GameTypes, Divisions, Games) | **Done** with demo CSVs; real Sheet **not created yet** |
| `docs/rules.html` — Rules page + sample standings + what-if | **Done**, browser-checked (desktop, phone, dark mode) |
| `tools/` — preview server, command-line tester, mock data | **Done** |
| Phase 3 — public scores / standings / bracket pages | **Not started** |
| Bracket logic in the engine (QF/SF/Final pairings) | **Not started** |
| Organizer entry of chit draws / eliminator results (a Sheet tab) | **Not started** — engine supports it, nothing reads it yet |
| `auction/` (local-first auction console) | **Not started** |
| `apps-script/` (Ops Sheet automation) | **Not started** |
| Git | Local repo, 1 commit. **Not on GitHub yet** (AL pushes) |

## 2. How to run things (Windows, PowerShell)

Prerequisites: **Node.js LTS** (`winget install OpenJS.NodeJS.LTS`) and **Git**. No other
packages — the project has zero dependencies by design.

```powershell
cd $HOME\Documents\DCVL                    # or wherever you cloned it
node --test "docs/engine/**/*.test.js"     # expect: tests 125, pass 125, fail 0
node tools/serve.mjs                        # then open http://localhost:8000/rules.html
node tools/try-rules.mjs Pro tools/mock/pro-round1.csv   # command-line standings
node tools/make-bundle.mjs                  # rebuild export/DCVL-bundle.md for claude.ai
```

Hand-testing guide for the engine: [tools/TESTING-PHASE1.md](tools/TESTING-PHASE1.md).

## 3. File map

```
CLAUDE.md                 permanent project rules (read first)
HANDOFF.md                this file
docs/                     everything GitHub Pages will serve
  rules.html              Rules page
  site.config.json        { "sheetId": null }  null = use demo CSVs
  css/site.css            styles; light/dark tokens on :root; no external fonts/CDNs
  js/load-data.js         fetches tabs (demo CSVs or Google Sheet gviz CSV by tab NAME)
  js/rules-page.js        builds the Rules page; Sheet values inserted as text only
  data/demo/              Rules.csv, GameTypes.csv, Divisions.csv, Games.csv
                          = demo data AND the templates to import into the real Sheet
  engine/                 pure JS, no DOM, no network
    scoring.js            validateScore(game, {gameTypes, forfeitScores})
    standings.js          computeTable(teams, games) → rows, accepted, rejected
    tiebreak.js           rankStandings(teams, games, options) — full ladder
    config.js             parseConfig({rules, gameTypes, divisions}) → {config, errors}
                          divisionOptions(config, name) → engine options
    games.js              parseGames(csv), gamesForDivision, teamsFromGames
    csv.js                CSV reader (gviz quoting)
    index.js              re-exports
    test/                 node:test files + fixtures.js (fake data only)
tools/                    local helpers, NOT served
  serve.mjs               preview server, localhost only, no packages
  try-rules.mjs           rank a mock games CSV under a rules folder, print reasons
  make-bundle.mjs         builds export/DCVL-bundle.md (all files in one, for claude.ai)
  mock/                   fake games for try-rules
  TESTING-PHASE1.md       step-by-step manual test guide
.claude/settings.json     Claude Code permissions (deny git push, npm install, curl…)
```

## 4. Engine API in one screen

```js
import { parseConfig, divisionOptions, parseGames, gamesForDivision,
         teamsFromGames, rankStandings, validateScore } from './engine/index.js';

const { config, errors } = parseConfig({ rules, gameTypes, divisions }); // CSV text of each tab
// errors: [{ tab, row, message }] — config is null if ANY error (never rank on half-valid rules)

const { games } = parseGames(gamesCsv);
const g = gamesForDivision(games, 'Pro');
const result = rankStandings(teamsFromGames(g), g, {
  ...divisionOptions(config, 'Pro'),
  resolutions: [ // organizer entries (not wired to a Sheet tab yet)
    { type: 'chit', teams: ['A','B'], order: ['B','A'], enteredBy, enteredAt, note },
    { type: 'eliminator', teams: ['C','D'], game: { home:'C', away:'D', homeScore:15, awayScore:12 } },
  ],
});
// result.standings[i] = { rank|null, status: RANKED|CHIT_REQUIRED|ELIMINATOR_REQUIRED,
//   team, row:{played,wins,losses,wp,pf,pa,pd}, decidedBy:{rule, detail}, tiedPositions?, tiedWith? }
// result.rejected = invalid games with reasons; result.warnings; result.resolutionsApplied
```

`decidedBy.detail` is a `; `-separated explanation (the UI splits it into bullet points).

## 5. Decisions made (and why) — don't re-litigate without AL

1. **Rules are edited in Google Sheet tabs**, not a local settings page or JSON file. AL chose
   this for flexibility (edit from a phone). Consequence: rule edits apply immediately and
   re-rank games already played. Mitigation = Google Sheets tab protection (owner-only);
   the "Rules locked" setting is **display-only** and can't enforce anything.
2. **Tie-breakers are a configurable ordered list per division**: `H2H`, `PD`, `PF` (points
   scored), `RATIO` (scored ÷ conceded). 2027 default is `H2H, PD`. Chit / eliminator always last.
3. **H2H applies only to exactly two tied teams, and only if one won every meeting** between
   them. Covers single meeting, Boys 2–0 (applies) and Boys 1–1 (skipped).
4. **Restart on partial** (default TRUE): when a criterion separates some tied teams but not
   all, the still-tied subgroup restarts at the top of the list. FALSE = continue with the
   next criterion. (Recursion always shrinks the group, so it terminates.)
5. **A tie that crosses a cut line is never settled by chit** → `ELIMINATOR_REQUIRED`. A tie
   that ends exactly on the cut (e.g. 7–8 with cut 8) is seeding only → chit.
6. **Forfeit counts in PD** as recorded (21–0 → +21/−21). Forfeit scores are configurable.
7. **3+ team eliminator**: CLAUDE.md doesn't define the format, so the engine only flags it
   and accepts an organizer-entered order. **Open question for AL.**
8. **Engine lives in `docs/engine/`** so GitHub Pages can serve it (Pages serves only `docs/`).
9. **Bad data never silently changes rankings**: invalid scores are excluded and listed with
   a reason; invalid rules block ranking entirely and list every problem (tab, row, message).
10. **Games tab format** (also the Phase 3 Scores format):
    `Division, Home, Away, Home score, Away score, Type, Forfeit`. Both scores blank = unplayed.
11. **Rules page is public** once pushed, but not linked from the main menu until Phase 3.
12. **What-if controls use ↑ ↓ buttons, not drag** (drag is unreliable on phones). Never saved.
13. **Game type keys**: rows in GameTypes are keyed by lower-cased Type name. `league` and
    `eliminator` are required (standings and tie-break eliminators use them).

## 6. Gotchas learned the hard way

- **`node --test engine/` silently runs nothing on Node 22+** (it loads the folder's
  package.json/index.js as a "test" and reports 1 pass). Always use the quoted glob.
- **No Python on AL's PC** — `python` is only the Microsoft Store stub. Use `node tools/serve.mjs`.
- **After installing Node, open a new terminal** or `node` isn't on PATH.
- **Excel turns `21-0` into a date.** Edit CSVs in Notepad; in Google Sheets format the
  Forfeit score column as Plain text.
- **gviz returns the FIRST tab if the tab name is misspelled.** Symptom on the Rules page:
  "Missing column…" errors. Tab names must be exactly `Rules`, `GameTypes`, `Divisions`, `Games`.
- **Fetch rules (from JCC Basketball)**: no AbortController; never test via file://; fetch by
  tab NAME with `&t=<timestamp>` and `{ credentials: "omit", mode: "cors" }`.
- **Claude desktop's in-app browser** looked for `.claude/launch.json` in the *home* folder,
  not the project. Workaround: start `node tools/serve.mjs` in the background and open the URL.
  Its screenshots sometimes time out; `javascript_tool` / `find` were reliable for checks.
- **Every Sheet value goes into the DOM as text** (the `el()` helper in rules-page.js never
  uses innerHTML). Keep it that way — XSS rule in CLAUDE.md.

## 7. What's next

**Before Feb 7 (AL's tasks, no code):**
1. Push this repo to GitHub (section 8).
2. Create the **Public Data Sheet**; import the four CSVs from `docs/data/demo/` as tabs named
   exactly Rules, GameTypes, Divisions, Games; publish to web; put the Sheet ID in
   `docs/site.config.json`; open the Rules page and confirm it says "Live Google Sheet".
3. **Protect** the Rules, GameTypes and Divisions tabs (owner-only).
4. Decide the **3+ team eliminator** format.

**Phase 3 (next build — plan first, wait for AL's approval):**
- Public pages: schedule & scores, standings with tap-to-explain (reuse the Rules page table),
  bracket. Mobile-first. Shared header/nav. Link the Rules page.
- Bracket engine: QF 1v8, 2v7, 3v6, 4v5; SF W(QF1) v W(QF4), W(QF2) v W(QF3); Women SF 1v4, 2v3;
  Boys #1 → Final, #2 v #3 eliminator to 25; Final best of 3 (games 1–2 to 25, game 3 to 15).
  Must not seed past an unresolved ELIMINATOR_REQUIRED / CHIT_REQUIRED.
- A Sheet tab for organizer entries (chit draws, eliminator results) feeding `resolutions`.
- Teams/rosters display (player display names; Boys = first name + last initial; no PII).
- Wire the live Sheet path and test it for real (only the demo path has been tested).

**Later:** `auction/` console + projector view (rules in CLAUDE.md), `apps-script/` for the
private Ops Sheet.

**Small cleanups noted (not urgent):** `tools/try-rules.mjs` has its own games-CSV reader —
could switch to `engine/games.js`. `.claude/settings.json` still allows `python3 -m http.server`
(harmless, unused).

## 8. Moving between machines and instances

### A. GitHub (the sync point) — AL does this once
1. On github.com create a repo, e.g. `nyjctournaments/dcvl`. GitHub Pages on a free org
   needs a **public** repo — fine, since the repo holds only fake data (never put real player
   data in it). Don't add a README/.gitignore on GitHub (the repo already has them).
2. On this PC:
   ```powershell
   cd $HOME\Documents\DCVL
   git remote add origin https://github.com/nyjctournaments/dcvl.git
   git push -u origin main
   ```
3. Later, for the live site: repo **Settings → Pages → Deploy from branch → main / docs**.

### B. The other computer
```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
# open a NEW terminal, then:
cd $HOME\Documents
git clone https://github.com/nyjctournaments/dcvl.git DCVL
cd DCVL
git config user.name "Alpesh Shah"
git config user.email "alpesh@nyjcommunity.org"
node --test "docs/engine/**/*.test.js"     # expect 125 pass
```
**Every session, on either PC:** `git pull` before starting; when done, review the diff,
commit, and `git push` (AL pushes; Claude never does). Avoid working on both PCs at once.

No GitHub yet? Copy `export/DCVL-backup-<date>.zip` (includes git history) to the other PC
and unzip to `Documents\DCVL`. Then add the remote later.

### C. A new Claude Code session (either PC)
Open the `DCVL` folder in Claude Code and start with:

> Read CLAUDE.md and HANDOFF.md. Run the engine tests and confirm all 125 pass. Then show me
> the Phase 3 plan and file list, and wait for my approval before writing any code.

### D. claude.ai (chat or Project)
claude.ai can't see your files, run Node, or run the tests, so it's best for planning, review
and drafting code that you then bring back into the repo.
1. Run `node tools/make-bundle.mjs` → creates `export/DCVL-bundle.md` (every project file in
   one document, this handoff first).
2. Create a Project; upload `export/DCVL-bundle.md` as project knowledge. (Once the repo is on
   GitHub you can instead connect the GitHub repo as project knowledge, which stays current.)
3. Paste this into the Project's custom instructions:

> You're helping AL build the DCVL Tournament App. The project knowledge contains every file;
> CLAUDE.md is the permanent rulebook and HANDOFF.md says where things stand. Follow CLAUDE.md's
> working rules: plan first and wait for approval, minimal isolated changes, no new
> dependencies/CDNs/services without asking, never request credentials, fake data only. You
> can't run code here, so say so plainly, give complete file contents with their exact paths,
> and tell AL which test command to run locally to verify (`node --test "docs/engine/**/*.test.js"`).

4. Re-run the bundle script and re-upload whenever the code changes, or the Project's copy
   goes stale.
