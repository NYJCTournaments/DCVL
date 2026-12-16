# Testing Phase 1 by hand

Phase 1 has no screens yet. You test it from **PowerShell** with a helper that reads a
mock games file, applies the rules from a folder of CSVs (the same three tabs the
Google Sheet will have), and prints the standings with the reason for every position.

All data here is fake ("Team A", "Team P1", …).

Edit CSV files with **Notepad**, not Excel. Excel silently turns `21-0` into a date and
can change quoting when it saves.

---

## Step 0 — Open PowerShell in the project

Open a **new** PowerShell window (so it sees Node), then:

```powershell
cd $HOME\Documents\DCVL
node --version
```

You should see `v24.x.x`.

## Step 1 — Run the automated tests

```powershell
node --test "docs/engine/**/*.test.js"
```

**Expect** at the bottom: `tests 117`, `pass 117`, `fail 0`.

## Step 2 — Make your own copy of the rules to play with

This leaves the real templates in `docs/data/settings` untouched.

```powershell
Copy-Item docs\data\demo tools\my-rules -Recurse
```

---

## Part A — The 2027 rules on mock data

### A1. Women: head-to-head beats PD

```powershell
node tools/try-rules.mjs Women tools/mock/women-full.csv --rules tools/my-rules
```

**Expect:**
- Team B **1st**, Team A **2nd**, both "H2H". A has much better PD (+41 vs +8) but B beat A 21–19.
- Team D 3rd, Team C 4th, also by head-to-head.
- A `cut line: top 4 qualify` line, then Team E 5th.

### A2. Pro: tie above the cut → chit; tie across the cut → eliminator

```powershell
node tools/try-rules.mjs Pro tools/mock/pro-round1.csv --rules tools/my-rules
```

**Expect:**
- P2 and P3 shown as `T2-3 … CHIT DRAW NEEDED` (never met, same PD, above the cut).
- P8 and P9 shown as `T8-9 … ELIMINATOR NEEDED`, with the cut line printed between them.
- The "why" lines say "5 teams tied, head-to-head not used" (3+ teams → PD only).

### A3. Pro: enter the chit draw and the eliminator result

`tools/mock/pro-round1-entries.csv` says the chit put P3 ahead of P2, and P9 beat P8 15–13.

```powershell
node tools/try-rules.mjs Pro tools/mock/pro-round1.csv --rules tools/my-rules --resolutions tools/mock/pro-round1-entries.csv
```

**Expect:** P3 2nd and P2 3rd ("CHIT"); P9 8th "won eliminator 15–13", P8 9th "lost eliminator 15–13".

**Try:** in Notepad, change the eliminator score in that file to `16-14` (not a valid
game to 15) and rerun. **Expect** P8/P9 back to `ELIMINATOR NEEDED` and a WARNING that
the eliminator game was rejected. Change it back to `15-13` afterwards.

### A4. Boys: 1–1 split with equal PD at the 1/2 cut

```powershell
node tools/try-rules.mjs "Next Gen Boys" tools/mock/boys-full.csv --rules tools/my-rules
```

**Expect:** A and B both `T1-2 … ELIMINATOR NEEDED`; why says "head-to-head split 1–1,
skipped; PD equal (+22)". Team C 3rd.

### A5. Invalid scores are rejected, not counted

```powershell
node tools/try-rules.mjs Masters tools/mock/bad-scores.csv --rules tools/my-rules
```

**Expect** a "REJECTED GAMES" list with a plain reason for each:
21–20 (not a 2-point lead), 26–24 (past the 25 cap), 22–19 (past 21 must win by exactly 2),
21–21 (tie), and a forfeit entered as 25–0 (league forfeits are 21–0).
The valid 21–19 game and the 21–0 forfeit **are** counted.

---

## Part B — Change the rules, see the results change

All edits are in `tools\my-rules\`. Open the file in Notepad, change the line, save, rerun.

### B1. Change the tie-breaker order

In `tools\my-rules\Divisions.csv` change the Women line to:

```
Women,5,single RR,4,4,"PD, H2H"
```

Rerun A1. **Expect:** now **Team A 1st** and Team B 2nd, decided by "PD".

Other things to try on the same line: `"Points scored, PD"`, `"Points ratio"`, `"PD"`.

### B2. Change points per game

In `tools\my-rules\GameTypes.csv` change the League line to:

```
League,15,17,TRUE,15-0
```

Rerun A1. **Expect:** most of the mock games now appear under REJECTED GAMES
("scores cannot go past the hard cap of 17"), because they were played to 21.
Change it back to `League,21,25,TRUE,21-0`.

### B3. Change WP per win

In `tools\my-rules\Rules.csv` change `WP per win,2` to `WP per win,3`. Rerun A1.
**Expect:** the WP column shows 9 / 9 / 6 / 6 / 0 and the header says "3 WP per win".
Change it back.

### B4. Turn off "restart on partial"

In `tools\my-rules\Rules.csv` change `Restart on partial,TRUE` to `FALSE`. Rerun A2.
**Expect:** no visible change here (P2/P3 and P8/P9 still need a chit / eliminator) —
it only matters when a later tie-breaker in the list could separate them. The automated
tests cover the case where it does. Change it back.

### B5. Change team count and cut line

In `tools\my-rules\Divisions.csv` change the Women line to:

```
Women,6,single RR,,3,"H2H, PD"
```

Rerun A1. **Expect** the header to say "6 teams … 5 games each" (filled in automatically
for a round robin) and the cut line printed after 3rd place.

### B6. Break the rules on purpose

Make these three edits at once:
- `GameTypes.csv` League line → `League,21,19,TRUE,21-0` (cap below points to win)
- `Divisions.csv` Women line → `Women,5,single RR,4,5,"PD, coin toss"`

Rerun A1. **Expect** `RULES REJECTED (3 problems). Nothing was ranked.` listing:
- `GameTypes row 2: League: Hard cap (19) must be higher than points to win (21).`
- `Divisions row 5: Women: Cut line 5 must be less than the number of teams (5).`
- `Divisions row 5: Women: Unknown tie-breaker "coin toss". Use: H2H, PD, PF, RATIO.`

Other mistakes worth trying: blank a cell, type `ten` for Teams, misspell a setting name
in `Rules.csv`, delete the Eliminator line from `GameTypes.csv`.

---

## Part C — Your own scenario

Copy a mock file and edit it in Notepad:

```powershell
Copy-Item tools\mock\women-full.csv tools\my-games.csv
node tools/try-rules.mjs Women tools/my-games.csv --rules tools/my-rules
```

Games file columns: `Home,Away,Home score,Away score` and optionally `Type`
(League, Playoff, …; default League — only League games count toward standings) and
`Forfeit` (TRUE). Teams are taken from the games file.

## Cleaning up

```powershell
Remove-Item -Recurse tools\my-rules, tools\my-games.csv
```

## Things this helper does not check

- Team counts and games-per-team against the actual games file (that comes with the
  schedule data in Phase 3).
- Anything on screen — that's Phase 2.
