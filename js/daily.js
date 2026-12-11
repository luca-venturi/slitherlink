// Daily puzzles, and which puzzles to keep ready: plain functions with no page
// or storage access, so that tools/web.test.mjs can check them.

// Each Cairo grid position contains two pentagons. The picker uses sizes
// with a cell count comparable to square and hex boards.
const CAIRO_GRID_SIZES = { 7: 5, 10: 7, 15: 11 };
const LEGACY_CAIRO_GRID_SIZES = [10, 15];
export const SIZES = {
  square: [7, 10, 15, 20],
  hex: [7, 10, 15, 20],
  cairo: Object.keys(CAIRO_GRID_SIZES).map(Number),
};
export const SHAPES = ['square', 'hex', 'cairo']; // this order is part of the daily seeds

export function puzzleSpec(kind, size, level) {
  const dimension = kind === 'cairo' ? CAIRO_GRID_SIZES[size] : size;
  return { kind, rows: dimension, cols: dimension, level };
}

export function displaySize(kind, dimension) {
  if (kind !== 'cairo') return dimension;
  const preset = SIZES.cairo.find((size) => CAIRO_GRID_SIZES[size] === dimension);
  return preset ?? Math.round(dimension * Math.SQRT2);
}

// Existing links and saved games use the underlying grid dimensions.
export function isPuzzleSize(kind, dimension) {
  if (!SHAPES.includes(kind)) return false;
  if (kind !== 'cairo') return SIZES[kind].includes(dimension);
  return LEGACY_CAIRO_GRID_SIZES.includes(dimension) || Object.values(CAIRO_GRID_SIZES).includes(dimension);
}

// A day on the player's own calendar, as 'YYYY-MM-DD'. The daily puzzles change
// at local midnight.
export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// The seed of a daily puzzle depends only on the date, the shape, the size and
// the level, so everyone gets the same puzzle on the same day.
export function dailySeed(date, spec) {
  const [y, m, d] = date.split('-').map(Number);
  const day = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2000, 0, 1)) / 86400000);
  return day * 1000 + SHAPES.indexOf(spec.kind) * 300 + spec.rows * 10 + spec.level;
}

export const dailyKey = (spec) => `${spec.kind}-${spec.rows}-${spec.level}`;

// The daily named by a 'daily:hex-10-3' mark, or null.
export function dailyFromMark(mark) {
  const m = /^daily:([a-z]+)-(\d+)-([1-5])$/.exec(mark || '');
  if (!m || !isPuzzleSize(m[1], Number(m[2]))) return null;
  return { kind: m[1], rows: Number(m[2]), cols: Number(m[2]), level: Number(m[3]) };
}

// Rough cost of making a puzzle, relative: the shape (cells per size squared,
// and how hard they are to fill) times the level.
const SHAPE_COST = { square: 1, hex: 1.5, cairo: 3 };
const LEVEL_COST = [0, 1, 8, 9, 40, 60];
const QUICK = 10000; // below this cost a puzzle takes well under a second

// The puzzles to keep ready, most wanted first, for the PuzzleStock:
// - the daily selected in the panel (when the panel is on Daily), and two
//   practice puzzles for the selected settings (one for now, one for later);
// - then today's dailies (every shape) and one practice puzzle for every size
//   and difficulty of the selected shape: the quick ones first, smallest
//   first, so that they are all ready within a second or two; then the slow
//   ones, slowest first, which with several workers fills the stock soonest.
// Dailies already played (keys in `played`) are saved with their game and
// need no copy. selection: { kind, size, level, mode }.
export function stockTargets(selection, played, date) {
  const target = (kind, size, level, count, daily) => {
    const spec = puzzleSpec(kind, size, level);
    if (daily && played[dailyKey(spec)]) return null;
    return { settings: spec, seed: daily ? dailySeed(date, spec) : null, count };
  };
  const { kind, size, level } = selection;
  const first = [selection.mode === 'daily' && target(kind, size, level, 1, true), target(kind, size, level, 2, false)];
  const rest = [];
  for (const k of SHAPES) {
    for (const s of SIZES[k]) {
      for (let l = 1; l <= 5; l++) {
        rest.push(target(k, s, l, 1, true));
        if (k === kind) rest.push(target(k, s, l, 1, false));
      }
    }
  }
  const cost = ({ settings: s }) => SHAPE_COST[s.kind] * s.rows * s.rows * LEVEL_COST[s.level];
  const order = (t) => (cost(t) < QUICK ? cost(t) : 1e9 - cost(t));
  return [...first.filter(Boolean), ...rest.filter(Boolean).sort((a, b) => order(a) - order(b))];
}
