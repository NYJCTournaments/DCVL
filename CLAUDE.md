# DCVL Tournament App — Project Instructions

Annual volleyball tournament app for DCVL (Diamond & Colorstone Volleyball League).
Built to be reused every year: a new season = copy template sheets + edit the Rules, GameTypes and Divisions tabs.
Owner: AL. Tournament: Sun Feb 7, 2027 (rain date Feb 14).

## Working rules (non-negotiable)
- Plan first. For any feature, show the plan and wait for AL's approval before writing code.
- Make minimal, isolated changes. Never touch code that isn't broken.
- Ask clarifying questions before building complex features.
- Be honest about limitations; no workarounds that only partly solve a problem.
- Never add a dependency, CDN script, or external service without asking AL first.
- Never run `git push`. AL reviews diffs and pushes himself.
- Never request, store, or use credentials (Google, GitHub, Twilio, etc.). If a task needs access, stop and tell AL what access is needed and why.
- Never put real player data in this repo or in tests. Use fake fixture data only.

## Architecture
- `docs/` — public read-only website, served by GitHub Pages from the /docs folder (org: nyjctournaments). Plain HTML/CSS/JS ES modules, no build step.
- `docs/engine/` — pure JS standings, tie-breaker, bracket, score-validation and rules-parsing logic. No DOM, no network. Fully unit-tested. Lives inside `docs/` so GitHub Pages serves it to the site.
- `auction/` — local-first auction console + projector view. Must work with NO internet; exports results to CSV for the Rosters sheet.
- `apps-script/` — Google Apps Script for the private Ops Sheet (form import, draws, shirt workflow, email). AL deploys it manually.
- Tournament rules live in the Public Data Sheet tabs **Rules** (WP per win, restart on partial, rules locked), **GameTypes** (points to win, hard cap, win by 2, forfeit score) and **Divisions** (teams, format, games per team, cut line, tie-breaker order). The site reads them on every load; `docs/engine/config.js` validates them and refuses to rank on invalid rules. Templates and demo data: `docs/data/demo/*.csv`.
- **Games** tab: one row per game — `Division, Home, Away, Home score, Away score, Type` (default League), `Forfeit` (TRUE/FALSE). Both scores blank = not played yet. Read by `docs/engine/games.js`.
- `docs/site.config.json` — only the Public Data Sheet ID (`null` = use the demo CSVs).
- `docs/rules.html` — Rules page: plain-English rules, rule errors, sample standings with what-if tie-breaker controls (never saved).
- `tools/` — local-only helpers, not served: `serve.mjs` (preview server), `try-rules.mjs` (command-line standings on mock data), `mock/` (fake games).
- Rule edits take effect immediately and re-rank games already played. Protect the three rules tabs in Sheets (owner-only) before the event; the "Rules locked" setting is display-only.
- Two Google Sheets: **Private Ops Sheet** (all PII, ratings, never published) and **Public Data Sheet** (display data only, published to web, score tabs edit-protected).

## Lessons carried over from JCC Basketball (must follow)
- Never use AbortController/signal with fetch ("AbortSignal object could not be cloned").
- Never test Sheets fetches via file:// (CORS "origin null"). Serve `docs/` over http with `node tools/serve.mjs` (plain Node, localhost only), then open http://localhost:8000/rules.html. AL's PC is Windows with no Python, so not `python3 -m http.server`.
- Fetch pattern: `https://docs.google.com/spreadsheets/d/[SHEET_ID]/gviz/tq?tqx=out:csv&sheet=[TAB_NAME]&t=[timestamp]` with `{ credentials: "omit", mode: "cors" }`. Fetch by tab NAME, not GID.
- Google Docs (rules): plain links with target="_blank", never iframes.
- Logo and images are separate files, never base64 inside HTML.
- Sanitize all sheet data before inserting into the DOM (XSS).

## Privacy
- Public site shows: team names, player display names, jersey numbers, schedule, scores, standings, sponsors.
- Never public: phone, email, age/DOB, shirt sizes, player ratings, auction purse internals before announcement.
- Boys (Next Gen) division includes minors: display name format is configurable (default first name + last initial).

## Divisions (2027 season)
| Division | Teams | League | Playoffs |
|---|---|---|---|
| Pro (≤36) | 10 | 5 games each (partial schedule, random draw) | Top 8 → QF |
| Masters (37+) | 8 | 5 games each (partial schedule, random draw) | All 8 → QF |
| Next Gen Boys | 3 | Double round robin (4 each) | #1 → Final; #2 v #3 eliminator to 25 |
| Women | 5 | Single round robin (4 each) | Top 4 → SF |

Team counts are config values; final counts depend on registration.

## Scoring rules (engine must validate)
- League game: to 21, win by 2, hard cap 25 (25–24 valid).
- QF / SF / eliminator-to-25 / Final games 1–2: to 25, win by 2, hard cap 30 (30–29 valid).
- Final: best of 3; game 3 to 15, first to 15 wins, no win-by-2 (15–14 valid).
- Tie-break eliminator game: to 15, first to 15 wins, no win-by-2.
- Win = 2 Win Points (WP). PD = points scored − points conceded (league games only).
- Forfeit: winner gets 2 WP; recorded as 21–0 (league) / 25–0 (playoff). Configurable.
- Reject any score that violates these rules for its game type.

## Bracket
- QF: 1v8, 2v7, 3v6, 4v5 (QF1..QF4). SF: W(QF1) v W(QF4), W(QF2) v W(QF3).
- Women SF: 1v4, 2v3.

## Standings & tie-breakers (applied in this order; override simple WP/PD sort)
1. Sort by WP.
2. Exactly two teams tied: head-to-head winner ranks higher.
   - Skip if the two never played (Pro/Masters partial schedules).
   - Boys (played twice): applies only if one team won both (2–0); a 1–1 split skips it.
3. Then PD across all league games.
4. Three or more tied: PD across all league games (no head-to-head).
5. If PD separates some but not all, the still-tied subgroup restarts at step 2 (configurable).
6. Still tied: chit draw (manual entry by organizer, logged).
7. If a remaining tie straddles a qualification/elimination cut (Pro 8/9, Women 4/5, Boys 1/2), do NOT rank by chit:
   show "Eliminator required" and wait for the eliminator game result.
- Every ranking must be explainable: store which rule decided each position and show it on hover/tap.
- Steps 2–5 are the default tie-breaker list `H2H, PD`. Each division can set its own order in the Divisions tab from: H2H, PD, PF (points scored), RATIO (points scored ÷ conceded). Chit/eliminator always come last.

## Auction rules (Men Pro & Masters)
- Purse 100,000 points per team (adjustable per team for retained sponsors).
- Roster exactly 1A + 1B + 3C + 3D = 8 players. Base points: R1 8000, R2 5000, R3 3000, R4 2000.
- Increments: 1000 (R1, R2), 500 (R3, R4).
- Max bid = current purse − base cost of the team's other remaining open slots. Enforce; never allow a bid that leaves a roster unfillable.
- Team cannot bid in a category it has already filled.
- Unsold player: moves to back of the round's queue, gets one more pass; after the round is filled, leftovers drop:
  Pro R1 → R3, Masters R1 → R2, R2 → R3, R3 → R4. Players only move down, never up.
- Sold players never re-enter. Bids are binding.
- Retained sponsors: excluded from pool; pricing method per sponsor (avg of N Round-1 bids, avg of top/bottom 5 after R1, lower of virtual-locked price, base × multiplier). Organizer chooses; engine computes.
- Every action is appended to an audit log (timestamp, action, team, player, amount). "Undo last sale" only on operator console and is itself logged.
- Projector view is read-only.

## Testing
- Engine tests use Node's built-in runner: `node --test "docs/engine/**/*.test.js"` (keep the quotes; passing a folder runs no tests on Node 22+). No test framework dependency.
- Every tie-breaker rule above needs a fixture test, including: 2-way H2H, 2-way never-met, Boys 2–0 vs 1–1, 3-way PD, partial PD resolution, cut-line eliminator.
