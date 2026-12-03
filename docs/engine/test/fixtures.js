// Fake fixture data only. Never put real teams or players here.

export function teams(...ids) {
  return ids.map((id) => ({ id, name: `Team ${id}` }));
}

export function league(home, away, homeScore, awayScore, extra = {}) {
  return { type: 'league', home, away, homeScore, awayScore, ...extra };
}

// 2-way H2H: B beat A head-to-head, A has far better PD. B must rank above A.
// D beat C head-to-head (both 1–2).
export const twoWayH2H = {
  teams: teams('A', 'B', 'C', 'D'),
  games: [
    league('B', 'A', 21, 19),
    league('A', 'C', 21, 5),
    league('A', 'D', 21, 5),
    league('C', 'B', 21, 19),
    league('B', 'D', 21, 19),
    league('D', 'C', 21, 10),
  ],
};

// 2-way never met (Pro/Masters partial schedule): A and B both 2–0, never played.
// A has better PD (+17 vs +12). C and D also never met (both 0–2).
export const twoWayNeverMet = {
  teams: teams('A', 'B', 'C', 'D'),
  games: [
    league('A', 'C', 21, 10),
    league('A', 'D', 21, 15),
    league('B', 'C', 21, 19),
    league('B', 'D', 21, 11),
  ],
};

// Boys mid-tournament: A swept B 2–0, both on 4 WP, B has much better PD.
// (In a full 3-team double round robin a 2-way tie can only come from a 1–1 split.)
export const boysSweep = {
  teams: teams('A', 'B', 'C'),
  games: [
    league('A', 'B', 21, 19),
    league('B', 'A', 19, 21),
    league('B', 'C', 21, 5),
    league('C', 'B', 5, 21),
    league('C', 'A', 21, 10),
  ],
};

// Boys full double round robin: A and B split 1–1, both 3–1. B has better PD.
export const boysSplit = {
  teams: teams('A', 'B', 'C'),
  games: [
    league('A', 'B', 21, 19),
    league('B', 'A', 21, 15),
    league('A', 'C', 21, 10),
    league('C', 'A', 10, 21),
    league('B', 'C', 21, 5),
    league('C', 'B', 5, 21),
  ],
};

// 3-way PD: A beat B, B beat C, C beat A. All 2 WP. PD A +9, C -4, B -5.
// B beat C head-to-head but must still rank below C (no H2H in a 3-way).
export const threeWayPd = {
  teams: teams('A', 'B', 'C'),
  games: [
    league('A', 'B', 21, 10),
    league('B', 'C', 21, 15),
    league('C', 'A', 21, 19),
  ],
};

// Partial PD resolution: A, B, C all 2–1 (cycle + each beat D).
// PD A +16, B +10, C +10. B beat C head-to-head.
export const partialPd = {
  teams: teams('A', 'B', 'C', 'D'),
  games: [
    league('A', 'B', 21, 19),
    league('B', 'C', 21, 19),
    league('C', 'A', 21, 19),
    league('A', 'D', 21, 5),
    league('B', 'D', 21, 11),
    league('C', 'D', 21, 11),
  ],
};

// Points scored vs PD: A and B both 1–0, never met.
// A: 21–5 (PF 21, PD +16). B: 25–23 (PF 25, PD +2).
export const pfVsPd = {
  teams: teams('A', 'B', 'C', 'D'),
  games: [
    league('A', 'C', 21, 5),
    league('B', 'D', 25, 23),
  ],
};

// Points ratio vs PD: A, B, E all on 2 WP (3-way, so no H2H).
// A 21–10 → PD +11, ratio 2.100. B 21–0 and 15–21 → PD +15, ratio 1.714.
// E 21–15 → PD +6, ratio 1.400.
export const ratioVsPd = {
  teams: teams('A', 'B', 'C', 'D', 'E'),
  games: [
    league('A', 'C', 21, 10),
    league('B', 'D', 21, 0),
    league('E', 'B', 21, 15),
  ],
};

// Restart vs continue: A, B, C all 2–1. PD A +16, B +10, C +10.
// B beat C head-to-head, but C scored more points (PF C 63, B 61).
export const restartVsContinue = {
  teams: teams('A', 'B', 'C', 'D'),
  games: [
    league('A', 'B', 21, 19),
    league('B', 'C', 21, 19),
    league('C', 'A', 23, 21),
    league('A', 'D', 21, 5),
    league('B', 'D', 21, 11),
    league('C', 'D', 21, 11),
  ],
};

// Pro after round 1 (10 teams, one game each, nobody has met twice).
// Expected: P1; P2/P3 tied at 2–3 (+11, never met); P4; P5; P6; P7;
// P8/P9 tied at 8–9 (-11, never met) across the 8/9 cut; P10.
export const proCut = {
  teams: teams('P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10'),
  games: [
    league('P1', 'P10', 21, 1),
    league('P2', 'P8', 21, 10),
    league('P3', 'P9', 21, 10),
    league('P4', 'P7', 21, 15),
    league('P5', 'P6', 21, 17),
  ],
};

// Women, 5 teams, two games played. W1/W3 tied at 1–2, W5 3rd (no games),
// W2/W4 tied at 4–5 (-11, never met) across the 4/5 cut.
export const womenCut = {
  teams: teams('W1', 'W2', 'W3', 'W4', 'W5'),
  games: [
    league('W1', 'W2', 21, 10),
    league('W3', 'W4', 21, 10),
  ],
};

// Boys full double round robin: A and B split 1–1 with identical PD (+22),
// tied across the 1/2 cut (#1 goes straight to the Final).
export const boysCut = {
  teams: teams('A', 'B', 'C'),
  games: [
    league('A', 'B', 21, 19),
    league('B', 'A', 21, 19),
    league('A', 'C', 21, 10),
    league('C', 'A', 10, 21),
    league('B', 'C', 21, 10),
    league('C', 'B', 10, 21),
  ],
};
