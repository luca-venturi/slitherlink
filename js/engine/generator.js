// Puzzle generation with a target difficulty. Port of
// python/slitherlink/generator.py (same seed -> same puzzle as Python).
//
// 1. random loop = hidden solution;  2. reveal clues while the target-level
// solver gets stuck;  3. hide every clue that is not needed;  4. check that the
// level below cannot solve it (else try another loop). Level 5 starts from a
// minimal level-4 puzzle and keeps hiding clues while the solution stays unique.
import { makeGrid } from './grids.js?v=15';
import { cluesFor, loopEdges, randomLoop } from './loops.js?v=15';
import { Rng } from './rng.js?v=15';
import {
  HARD, UNKNOWN, VERY_EASY, VERY_HARD, CONTRADICTION, SEARCH_LIMIT, Solver, grade, search, solvable,
} from './solver.js?v=15';

export const MAX_NODES = 1500; // backtracking budget per uniqueness check
export const OPEN_LIMIT = 120; // level 5: max undecided edges left by level 4 after hiding a clue

export function cluesToString(clues) {
  return clues.map((k) => (k === null ? '.' : String(k))).join('');
}

// Returns { kind, rows, cols, clues: '..3.', level, seed, solution: '0110..' }.
// `stats` (optional object) receives { attempts, seconds }.
// `onProgress(attempt)` (optional) is called before each attempt.
export function generate(kind = 'square', rows = 7, cols = 7, level = 2, seed = 0,
  { maxAttempts = 40, maxNodes = MAX_NODES, stats = null, onProgress = null } = {}) {
  if (!(level >= VERY_EASY && level <= VERY_HARD)) throw new Error('level must be between 1 and 5');
  const grid = makeGrid(kind, rows, cols);
  const rng = new Rng(seed);
  const started = Date.now();
  let best = null;
  let attempts = 0;
  for (attempts = 1; attempts <= maxAttempts; attempts++) {
    if (onProgress) onProgress(attempts);
    const onLoop = loopEdges(grid, randomLoop(grid, rng));
    const full = cluesFor(grid, onLoop);
    const base = Math.min(level, HARD);
    const clues = reveal(grid, full, base, rng);
    if (clues === null) continue;
    minimize(grid, clues, full, base, rng, maxNodes);
    if (level === VERY_HARD) harden(grid, clues, full, rng, maxNodes); // if it fails: a level-4 fallback
    let actual;
    if (level === VERY_EASY || !solves(grid, clues, level - 1, maxNodes)) actual = level;
    else actual = safeGrade(grid, clues, maxNodes);
    const candidate = {
      kind, rows, cols, clues: cluesToString(clues), level: actual, seed,
      solution: onLoop.map((x) => (x ? '1' : '0')).join(''),
    };
    if (actual === level) {
      best = candidate;
      break;
    }
    if (best === null || closer(actual, best.level, level)) best = candidate;
  }
  if (stats) {
    stats.attempts = attempts;
    stats.seconds = (Date.now() - started) / 1000;
  }
  return best;
}

function closer(a, b, target) {
  if (b === null) return a !== null;
  if (a === null) return false;
  const da = Math.abs(a - target);
  const db = Math.abs(b - target);
  return da < db || (da === db && a > b);
}

function safeGrade(grid, clues, maxNodes) {
  try {
    return grade(grid, clues, maxNodes);
  } catch (err) {
    if (err === SEARCH_LIMIT) return null;
    throw err;
  }
}

// Starting from a propagated level-4 solver: is there exactly one solution?
function unique(solver, maxNodes) {
  if (solver.isSolved()) return true;
  try {
    return search(solver, 2, maxNodes).length === 1;
  } catch (err) {
    if (err === SEARCH_LIMIT) return false;
    throw err;
  }
}

function solves(grid, clues, level, maxNodes) {
  if (level === VERY_HARD) {
    const solver = new Solver(grid, clues, HARD);
    try {
      solver.propagate();
    } catch (err) {
      if (err === CONTRADICTION) return false;
      throw err;
    }
    return unique(solver, maxNodes);
  }
  return solvable(grid, clues, level);
}

function reveal(grid, full, level, rng) {
  const nf = grid.numFaces;
  const clues = new Array(nf).fill(null);
  const solver = new Solver(grid, clues, level);
  for (;;) {
    solver.propagate();
    if (solver.isSolved()) return clues;
    const faces = [];
    for (let f = 0; f < nf; f++) {
      if (clues[f] === null && grid.faceEdges[f].some((e) => solver.edges[e] === UNKNOWN)) faces.push(f);
    }
    if (!faces.length) return null;
    const f = rng.choice(faces);
    clues[f] = full[f];
    solver.addClue(f, full[f]);
  }
}

// Level 5: hide extra clues of a minimal level-4 puzzle while the solution stays
// unique (skipping candidates that leave too much undecided). Returns the count.
function harden(grid, clues, full, rng, maxNodes) {
  const order = [];
  for (let f = 0; f < grid.numFaces; f++) if (clues[f] !== null) order.push(f);
  rng.shuffle(order);
  const wanted = 1 + Math.floor(grid.numFaces / 100);
  const openLimit = OPEN_LIMIT;
  let hidden = 0;
  for (const f of order) {
    clues[f] = null;
    const solver = new Solver(grid, clues, HARD);
    solver.propagate();
    let open = 0;
    for (const s of solver.edges) if (s === UNKNOWN) open++;
    if (open <= openLimit && unique(solver, maxNodes)) {
      hidden++;
      if (hidden === wanted) break;
    } else {
      clues[f] = full[f];
    }
  }
  return hidden;
}

function minimize(grid, clues, full, level, rng, maxNodes) {
  const order = [];
  for (let f = 0; f < grid.numFaces; f++) if (clues[f] !== null) order.push(f);
  rng.shuffle(order);
  let hidden = 0;
  for (const f of order) {
    clues[f] = null;
    if (solves(grid, clues, level, maxNodes)) hidden++;
    else clues[f] = full[f];
  }
  return hidden;
}
