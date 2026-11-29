// Rubik's Cube solver for make.fun's rubiks-cube-solver-01 (29 November 2026).
//
// My own two-phase (Kociemba) solver, written from scratch in this session:
// a cubie model (corner/edge permutation + orientation), coordinates for the
// two phases, combined pruning tables built at startup by breadth-first
// search, and iterative-deepening search whose budgets are counts of nodes,
// never the wall clock, so two runs write byte-identical answers.
//
// Node 22 runs `node main.ts` directly (erasable TypeScript only, no
// dependencies, no network, no clock, no randomness). It reads
// MAKEFUN_INPUT_DIR/<id>/cube.txt (54-letter Kociemba facelet string, faces
// U R F D L B) and writes MAKEFUN_OUTPUT_DIR/<id>/solution.txt (moves
// separated by spaces, half-turn metric: U, U2, U' and so on).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U R F D L B are 0..5. Corners URF UFL ULB UBR DFR DLF DBL DRB are
// 0..7. Edges UR UF UL UB DR DF DL DB FR FL BL BR are 0..11. A move number
// is face * 3 + power (0 quarter, 1 half, 2 counter-quarter clockwise as the
// face is seen from outside). The six quarter turns, as cubie permutations
// and orientation changes (cp[to] is the cubie that moves to position to):
const CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];
const FACES = 'URFDLB';
const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// The 18 moves, each composed from its face's quarter turn (power + 1 times).
const CP18: number[][] = [];
const CO18: number[][] = [];
const EP18: number[][] = [];
const EO18: number[][] = [];
for (let f = 0; f < 6; f++) {
  let cp = [0, 1, 2, 3, 4, 5, 6, 7];
  let co = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let p = 0; p < 3; p++) {
    const ncp = new Array<number>(8);
    const nco = new Array<number>(8);
    const nep = new Array<number>(12);
    const neo = new Array<number>(12);
    for (let to = 0; to < 8; to++) {
      ncp[to] = cp[CP[f][to]];
      nco[to] = (co[CP[f][to]] + CO[f][to]) % 3;
    }
    for (let to = 0; to < 12; to++) {
      nep[to] = ep[EP[f][to]];
      neo[to] = (eo[EP[f][to]] + EO[f][to]) % 2;
    }
    cp = ncp; co = nco; ep = nep; eo = neo;
    CP18.push(cp.slice());
    CO18.push(co.slice());
    EP18.push(ep.slice());
    EO18.push(eo.slice());
  }
}

// Facelet tables (Kociemba order, faces U R F D L B, nine facelets each).
const CORNER_FACELET: number[][] = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET: number[][] = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[]; }

/** The cube a 54-letter facelet string names, or null when it names none. */
function fromFacelets(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const a = s[CORNER_FACELET[i][ori]];
    const b = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const c = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === a && cc[1] === b && cc[2] === c);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

/** Apply move m to a cubie cube in place. */
function applyMove(c: Cubie, m: number): void {
  const ncp = new Array<number>(8);
  const nco = new Array<number>(8);
  const nep = new Array<number>(12);
  const neo = new Array<number>(12);
  for (let to = 0; to < 8; to++) {
    ncp[to] = c.cp[CP18[m][to]];
    nco[to] = (c.co[CP18[m][to]] + CO18[m][to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    nep[to] = c.ep[EP18[m][to]];
    neo[to] = (c.eo[EP18[m][to]] + EO18[m][to]) % 2;
  }
  c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
}

// ---------------------------------------------------------------- coordinates
const Cnk: number[][] = [];
for (let n = 0; n <= 12; n++) {
  Cnk.push([]);
  for (let k = 0; k <= 4; k++) {
    if (k === 0) Cnk[n][k] = 1;
    else if (k > n) Cnk[n][k] = 0;
    else Cnk[n][k] = Cnk[n - 1][k - 1] + Cnk[n - 1][k];
  }
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
// Combination index of the four middle-slice edges (FR, FL, BL, BR: 8..11)
// among the twelve edge positions.
function sliceOf(ep: number[]): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return Cnk[pos[0]][1] + Cnk[pos[1]][2] + Cnk[pos[2]][3] + Cnk[pos[3]][4];
}
// Factorial (Lehmer) index of a permutation of n distinct values 0..n-1.
function permIndex(p: number[], n: number): number {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function permFromIndex(idx: number, n: number, out: number[]): void {
  const rest: number[] = [];
  for (let i = 0; i < n; i++) rest.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    idx -= d * f;
    out[i] = rest.splice(d, 1)[0];
  }
}

// ------------------------------------------------------- move + prune tables
const TWIST_N = 2187;
const FLIP_N = 2048;
const SLICE_N = 495;
const CP_N = 40320;
const EP8_N = 40320;
const SP_N = 24;
// Phase 2 moves (the subgroup G1): U U2 U' D D2 D' R2 L2 F2 B2.
const G1: number[] = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const MI18 = new Int8Array(18).fill(-1);
G1.forEach((m, mi) => { MI18[m] = mi; });
const IN_G1 = new Uint8Array(18);
for (const m of G1) IN_G1[m] = 1;
// Moves allowed after a move of face `last` (6 = none yet): never the same
// face twice running, and never the first face of an axis pair right after
// its second (U after D, R after L, F after B) since those commute.
const NEXT1: number[][] = [];
const NEXT2: number[][] = [];
for (let last = 0; last <= 6; last++) {
  const n1: number[] = [];
  const n2: number[] = [];
  for (let face = 0; face < 6; face++) {
    if (last !== 6 && (face === last || face === last - 3)) continue;
    for (let p = 0; p < 3; p++) n1.push(face * 3 + p);
  }
  for (const m of G1) {
    const face = (m / 3) | 0;
    if (last !== 6 && (face === last || face === last - 3)) continue;
    n2.push(m);
  }
  NEXT1.push(n1);
  NEXT2.push(n2);
}

let twistMove: Int32Array;
let flipMove: Int32Array;
let sliceMove: Int32Array;
let cpMove: Int32Array;
let epMove: Int32Array;
let spMove: Int32Array;
// Combined pruning tables: exact distances in the combined coordinate
// spaces, far stronger than the max of the separate tables, which is what
// makes the two-phase search fast. sliceTwist[twist * 495 + slice],
// sliceFlip[flip * 495 + slice], cpSlice[cp * 24 + sp], epSlice[ep * 24 + sp].
let sliceTwist: Int8Array;
let sliceFlip: Int8Array;
let cpSlice: Int8Array;
let epSlice: Int8Array;
let SLICE0 = 0;

function buildTables(): void {
  twistMove = new Int32Array(TWIST_N * 18);
  {
    const co = new Array<number>(8);
    const nco = new Array<number>(8);
    for (let t = 0; t < TWIST_N; t++) {
      let x = t;
      let sum = 0;
      for (let i = 0; i < 7; i++) { co[i] = x % 3; x = (x / 3) | 0; sum += co[i]; }
      co[7] = (3 - (sum % 3)) % 3;
      for (let m = 0; m < 18; m++) {
        for (let to = 0; to < 8; to++) nco[to] = (co[CP18[m][to]] + CO18[m][to]) % 3;
        let nt = 0;
        for (let i = 6; i >= 0; i--) nt = nt * 3 + nco[i];
        twistMove[t * 18 + m] = nt;
      }
    }
  }
  flipMove = new Int32Array(FLIP_N * 18);
  {
    const eo = new Array<number>(12);
    const neo = new Array<number>(12);
    for (let f = 0; f < FLIP_N; f++) {
      let x = f;
      let sum = 0;
      for (let i = 0; i < 11; i++) { eo[i] = x % 2; x = (x / 2) | 0; sum += eo[i]; }
      eo[11] = sum % 2;
      for (let m = 0; m < 18; m++) {
        for (let to = 0; to < 12; to++) neo[to] = (eo[EP18[m][to]] + EO18[m][to]) % 2;
        let nf = 0;
        for (let i = 10; i >= 0; i--) nf = nf * 2 + neo[i];
        flipMove[f * 18 + m] = nf;
      }
    }
  }
  sliceMove = new Int32Array(SLICE_N * 18);
  {
    const mid = new Array<boolean>(12);
    const nmid = new Array<boolean>(12);
    for (let s = 0; s < SLICE_N; s++) {
      let idx = s;
      const pos = new Array<number>(4);
      for (let k = 3; k >= 0; k--) {
        let p = k;
        while (Cnk[p + 1][k + 1] <= idx) p++;
        pos[k] = p;
        idx -= Cnk[p][k + 1];
      }
      for (let i = 0; i < 12; i++) mid[i] = false;
      for (let k = 0; k < 4; k++) mid[pos[k]] = true;
      for (let m = 0; m < 18; m++) {
        for (let to = 0; to < 12; to++) nmid[to] = mid[EP18[m][to]];
        const npos: number[] = [];
        for (let i = 0; i < 12; i++) if (nmid[i]) npos.push(i);
        sliceMove[s * 18 + m] = Cnk[npos[0]][1] + Cnk[npos[1]][2] + Cnk[npos[2]][3] + Cnk[npos[3]][4];
      }
    }
  }
  cpMove = new Int32Array(CP_N * 10);
  epMove = new Int32Array(EP8_N * 10);
  spMove = new Int32Array(SP_N * 10);
  {
    const cp = new Array<number>(8);
    const ncp = new Array<number>(8);
    for (let c = 0; c < CP_N; c++) {
      permFromIndex(c, 8, cp);
      for (let mi = 0; mi < 10; mi++) {
        const m = G1[mi];
        for (let to = 0; to < 8; to++) ncp[to] = cp[CP18[m][to]];
        cpMove[c * 10 + mi] = permIndex(ncp, 8);
      }
    }
    const ep = new Array<number>(8);
    const nep = new Array<number>(8);
    for (let e = 0; e < EP8_N; e++) {
      permFromIndex(e, 8, ep);
      for (let mi = 0; mi < 10; mi++) {
        const m = G1[mi];
        for (let to = 0; to < 8; to++) nep[to] = ep[EP18[m][to]];
        epMove[e * 10 + mi] = permIndex(nep, 8);
      }
    }
    const sp = new Array<number>(4);
    const nsp = new Array<number>(4);
    for (let s = 0; s < SP_N; s++) {
      permFromIndex(s, 4, sp);
      for (let mi = 0; mi < 10; mi++) {
        const m = G1[mi];
        for (let to = 0; to < 4; to++) nsp[to] = sp[EP18[m][to + 8] - 8];
        spMove[s * 10 + mi] = permIndex(nsp, 4);
      }
    }
  }
  SLICE0 = sliceOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);

  // Combined pruning tables by breadth-first search from the solved state.
  // A state the search never reaches keeps -1; the heuristics treat it as 0.
  sliceTwist = bfsCombined(TWIST_N * SLICE_N, SLICE0, 18, (i, m) => {
    const tw = (i / SLICE_N) | 0;
    const sl = i % SLICE_N;
    return twistMove[tw * 18 + m] * SLICE_N + sliceMove[sl * 18 + m];
  });
  sliceFlip = bfsCombined(FLIP_N * SLICE_N, SLICE0, 18, (i, m) => {
    const fl = (i / SLICE_N) | 0;
    const sl = i % SLICE_N;
    return flipMove[fl * 18 + m] * SLICE_N + sliceMove[sl * 18 + m];
  });
  cpSlice = bfsCombined(CP_N * SP_N, 0, 10, (i, mi) => {
    const cp = (i / SP_N) | 0;
    const sp = i % SP_N;
    return cpMove[cp * 10 + mi] * SP_N + spMove[sp * 10 + mi];
  });
  epSlice = bfsCombined(EP8_N * SP_N, 0, 10, (i, mi) => {
    const ep = (i / SP_N) | 0;
    const sp = i % SP_N;
    return epMove[ep * 10 + mi] * SP_N + spMove[sp * 10 + mi];
  });
}

function bfsCombined(size: number, start: number, nMoves: number, next: (i: number, m: number) => number): Int8Array {
  const d = new Int8Array(size).fill(-1);
  d[start] = 0;
  const q = new Int32Array(size);
  let head = 0;
  let tail = 0;
  q[tail++] = start;
  while (head < tail) {
    const c = q[head++];
    const dc = d[c];
    for (let m = 0; m < nMoves; m++) {
      const n = next(c, m);
      if (d[n] < 0) {
        d[n] = dc + 1;
        q[tail++] = n;
      }
    }
  }
  return d;
}

// Admissible phase-1 / phase-2 distance estimates (unreached states count 0).
function dist1(flip: number, twist: number, slice: number): number {
  const a = sliceFlip[flip * SLICE_N + slice];
  const b = sliceTwist[twist * SLICE_N + slice];
  return Math.max(a < 0 ? 0 : a, b < 0 ? 0 : b);
}
function dist2(cp: number, ep: number, sp: number): number {
  const a = cpSlice[cp * SP_N + sp];
  const b = epSlice[ep * SP_N + sp];
  return Math.max(a < 0 ? 0 : a, b < 0 ? 0 : b);
}

// ------------------------------------------------------------------- search
// Budgets are node counts, never wall time, so the search is deterministic.
// Tune after measuring on the practice set; the whole 10-cube run must stay
// far under the 60 s wall.
const NODE_BUDGET = 40000000; // per cube, phase 1 + phase 2 together
const MAX_P1_PER_PREFIX = 30; // phase-1 solutions tried per (first, second) move pair
const P1_MAX_DEPTH = 12;

interface SearchState {
  nodes: number;
  budget: number;
  stop: boolean;
  best: number[] | null;
  bestLen: number;
  path: number[];
  p1Found: number;
  maxP1: number;
  stopEnum: boolean;
  start: Cubie;
}

// Phase 2: depth-first search with exactly `togo` moves left; returns true
// when the phase-2 state is solved at that depth.
function phase2(st: SearchState, depth: number, togo: number, cp: number, ep: number, sp: number, last: number): boolean {
  if (++st.nodes > st.budget) { st.stop = true; return false; }
  if (togo === 0) return dist2(cp, ep, sp) === 0;
  if (dist2(cp, ep, sp) > togo) return false;
  const next = NEXT2[last];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    const mi = MI18[m];
    st.path[depth] = m;
    if (phase2(st, depth + 1, togo - 1, cpMove[cp * 10 + mi], epMove[ep * 10 + mi], spMove[sp * 10 + mi], (m / 3) | 0)) return true;
    if (st.stop) return false;
  }
  return false;
}

// For one phase-1 solution (st.path[0..d1)), try phase 2 from its lower
// bound upward while the total stays under the best found so far.
function startPhase2(st: SearchState, d1: number): void {
  const c: Cubie = { cp: st.start.cp.slice(), co: st.start.co.slice(), ep: st.start.ep.slice(), eo: st.start.eo.slice() };
  for (let i = 0; i < d1; i++) applyMove(c, st.path[i]);
  const cp = permIndex(c.cp, 8);
  const ep = permIndex(c.ep.slice(0, 8), 8);
  const sp = permIndex(c.ep.slice(8).map((e) => e - 8), 4);
  const last = d1 === 0 ? 6 : (st.path[d1 - 1] / 3) | 0;
  const d2min = dist2(cp, ep, sp);
  for (let d2 = d2min; d1 + d2 < st.bestLen; d2++) {
    if (phase2(st, d1, d2, cp, ep, sp, last)) {
      st.best = st.path.slice(0, d1 + d2);
      st.bestLen = d1 + d2;
      return;
    }
    if (st.stop) return;
  }
}

// Enumerate phase-1 solutions of exactly `togo` more moves (twist, flip and
// slice all solved), and try phase 2 on each, up to MAX_P1_PER_DEPTH of them.
// A phase-1 solution whose last move is itself a G1 move is skipped: its
// prefix is a phase-1 solution too, so the same total is found from there.
function phase1(st: SearchState, depth: number, togo: number, flip: number, twist: number, slice: number, last: number): void {
  if (++st.nodes > st.budget) { st.stop = true; return; }
  if (togo === 0) {
    if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_G1[st.path[depth - 1]])) {
      st.p1Found++;
      startPhase2(st, depth);
      if (st.p1Found >= st.maxP1) st.stopEnum = true;
    }
    return;
  }
  if (dist1(flip, twist, slice) > togo) return;
  const next = NEXT1[last];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    st.path[depth] = m;
    phase1(st, depth + 1, togo - 1, flipMove[flip * 18 + m], twistMove[twist * 18 + m], sliceMove[slice * 18 + m], (m / 3) | 0);
    if (st.stop || st.stopEnum) return;
  }
}

/** The shortest solution found within the node budget (never empty). */
function solveCube(cube: Cubie): number[] {
  const st: SearchState = {
    nodes: 0, budget: NODE_BUDGET, stop: false,
    best: null, bestLen: 23, path: new Array<number>(40),
    p1Found: 0, maxP1: MAX_P1_PER_PREFIX, stopEnum: false, start: cube,
  };
  const flip0 = flipOf(cube.eo);
  const twist0 = twistOf(cube.co);
  const slice0 = sliceOf(cube.ep);
  // Phase-1 depth d1, increasing. The enumeration is partitioned by the first
  // two moves: a plain depth-first search lists neighbouring solutions first,
  // whose phase-2 states are near-copies of each other, so the shortest total
  // over them stalls; spreading the tries over every (first, second) pair
  // samples genuinely different phase-2 states for the same node budget.
  for (let d1 = 0; d1 <= P1_MAX_DEPTH && d1 < st.bestLen && !st.stop; d1++) {
    if (d1 < 2) {
      st.p1Found = 0;
      st.stopEnum = false;
      st.maxP1 = MAX_P1_PER_PREFIX;
      phase1(st, 0, d1, flip0, twist0, slice0, 6);
      continue;
    }
    st.maxP1 = MAX_P1_PER_PREFIX;
    for (const fm1 of NEXT1[6]) {
      const f1 = (fm1 / 3) | 0;
      const fl1 = flipMove[flip0 * 18 + fm1];
      const tw1 = twistMove[twist0 * 18 + fm1];
      const sl1 = sliceMove[slice0 * 18 + fm1];
      st.path[0] = fm1;
      for (const fm2 of NEXT1[f1]) {
        const fl2 = flipMove[fl1 * 18 + fm2];
        const tw2 = twistMove[tw1 * 18 + fm2];
        const sl2 = sliceMove[sl1 * 18 + fm2];
        st.path[1] = fm2;
        st.p1Found = 0;
        st.stopEnum = false;
        phase1(st, 2, d1 - 2, fl2, tw2, sl2, (fm2 / 3) | 0);
        if (st.stop) break;
      }
      if (st.stop) break;
    }
  }
  if (st.best === null) {
    // Emergency pass: the house baseline's own behaviour (first solution of
    // at most 22 moves, phase-1 solutions uncapped) with a fresh budget, so
    // no cube is ever left unanswered.
    st.budget = st.nodes + NODE_BUDGET;
    st.stop = false;
    st.bestLen = 23;
    st.maxP1 = 1000000;
    for (let d1 = 0; d1 <= P1_MAX_DEPTH && st.best === null && !st.stop; d1++) {
      st.p1Found = 0;
      st.stopEnum = false;
      phase1(st, 0, d1, flip0, twist0, slice0, 6);
    }
  }
  return st.best ?? [];
}

// --------------------------------------------------------------------- entry
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildTables();
for (const id of readdirSync(I).sort()) {
  const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveCube(cube);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
