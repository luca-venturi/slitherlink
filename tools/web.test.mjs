// Tests for the browser code that needs no browser: the daily puzzles
// (js/daily.js), the puzzle stock (js/generator-client.js, with fake workers
// and a fake localStorage) and the page text (js/i18n.js, index.html).
//
//   node --test tools/web.test.mjs       (also run by python/tests/test_web.py)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// ---- fakes, in place before the stock module is loaded -----------------------

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
};

// A worker that answers only when the test says so.
class FakeWorker {
  static all = [];

  constructor() {
    this.job = null;
    FakeWorker.all.push(this);
  }

  postMessage(message) {
    this.job = message;
  }

  // Answer the job: a puzzle (by default), null for "none found", or an error.
  finish(puzzle = { ...this.job, clues: '..', solution: '10' }, error = null) {
    const { id } = this.job;
    this.job = null;
    this.onmessage({ data: error ? { id, error } : { id, puzzle } });
  }

  terminate() {
    this.terminated = true;
  }
}
globalThis.Worker = FakeWorker;

const { PuzzleStock, stockKey } = await import('../js/generator-client.js');
const { SIZES, SHAPES, puzzleSpec, displaySize, isPuzzleSize, today, dailySeed, dailyKey, dailyFromMark, stockTargets } =
  await import('../js/daily.js');
const { STRINGS } = await import('../js/i18n.js');

const busy = () => FakeWorker.all.filter((w) => w.job && !w.terminated);
const drain = () => {
  for (let w = busy()[0]; w; w = busy()[0]) w.finish();
};
const fresh = () => {
  storage.clear();
  FakeWorker.all = [];
  return new PuzzleStock();
};
const square = (size, level) => ({ kind: 'square', rows: size, cols: size, level });
const STOCK = 'slitherlink:stock';
const stored = () => JSON.parse(storage.get(STOCK)).ready;

// ---- board sizes and daily puzzles --------------------------------------------

test('Cairo presets count roughly one pentagon per displayed position', () => {
  assert.deepEqual(SIZES.cairo, [7, 10, 15]);
  for (const [size, rows] of [[7, 5], [10, 7], [15, 11]]) {
    assert.deepEqual(puzzleSpec('cairo', size, 3), { kind: 'cairo', rows, cols: rows, level: 3 });
    assert.equal(displaySize('cairo', rows), size);
    assert.ok(isPuzzleSize('cairo', rows));
  }
  assert.equal(displaySize('cairo', 10), 14);
  assert.equal(displaySize('cairo', 15), 21);
  assert.ok(isPuzzleSize('cairo', 10));
  assert.ok(isPuzzleSize('cairo', 15));
  assert.equal(isPuzzleSize('cairo', 20), false);
  for (const kind of ['square', 'hex']) {
    assert.deepEqual(puzzleSpec(kind, 15, 3), { kind, rows: 15, cols: 15, level: 3 });
    assert.equal(displaySize(kind, 15), 15);
  }
});

test('daily seeds depend only on the date, shape, size and level', () => {
  // Pinned: changing them changes everyone's daily puzzles (and loses the day's progress).
  assert.equal(dailySeed('2026-12-10', square(10, 3)), 9840103);
  assert.equal(dailySeed('2026-12-10', { kind: 'hex', rows: 7, cols: 7, level: 3 }), 9840373);
  assert.equal(dailySeed('2026-12-10', { kind: 'cairo', rows: 7, cols: 7, level: 3 }), 9840673);
  assert.equal(dailySeed('2026-12-11', square(10, 3)), 9841103);
  const seeds = [];
  for (const kind of SHAPES) {
    for (const size of SIZES[kind]) {
      for (let level = 1; level <= 5; level++) seeds.push(dailySeed('2026-12-10', puzzleSpec(kind, size, level)));
    }
  }
  assert.equal(new Set(seeds).size, 55);
  assert.ok(Math.max(...seeds) < Math.min(dailySeed('2026-12-11', square(7, 1))), 'days do not overlap');
});

test('today is the date on the local calendar', () => {
  assert.equal(today(new Date(2026, 11, 10, 23, 59)), '2026-12-10');
  assert.equal(today(new Date(2026, 11, 11, 0, 1)), '2026-12-11');
  assert.equal(today(new Date(2027, 0, 5)), '2027-01-05');
});

test('a daily mark names a daily, or nothing', () => {
  for (const rows of [5, 7, 10, 11, 15]) {
    const spec = { kind: 'cairo', rows, cols: rows, level: 5 };
    assert.deepEqual(dailyFromMark(`daily:${dailyKey(spec)}`), spec);
  }
  for (const bad of [null, '', 'practice', 'daily:10-3', 'daily:cairo-20-3', 'daily:square-10-6', 'daily:octagon-10-3']) {
    assert.equal(dailyFromMark(bad), null, String(bad));
  }
});

test('the stock keeps every daily, one practice puzzle per size and level, two of the selected one', () => {
  const key = (t) => `${t.settings.kind}-${t.settings.rows}-${t.settings.level}`;
  const selection = { kind: 'hex', size: 15, level: 4, mode: 'practice' };
  const targets = stockTargets(selection, {}, '2026-12-10');
  assert.deepEqual(targets[0], { settings: { kind: 'hex', rows: 15, cols: 15, level: 4 }, seed: null, count: 2 });
  const dailies = targets.filter((t) => t.seed !== null);
  const practice = targets.filter((t) => t.seed === null);
  assert.equal(new Set(dailies.map(key)).size, 55);
  assert.ok(dailies.every((t) => t.seed === dailySeed('2026-12-10', t.settings)));
  assert.equal(new Set(practice.map(key)).size, 20);
  assert.ok(practice.every((t) => t.settings.kind === 'hex'), 'practice puzzles of the selected shape only');

  // Quick puzzles first (smallest first), then the slow ones (slowest first).
  const at = (kind, size, level) => {
    const spec = puzzleSpec(kind, size, level);
    return targets.findIndex((t) => t.seed !== null && dailyKey(t.settings) === dailyKey(spec));
  };
  assert.equal(key(targets[1]), 'square-7-1');
  assert.ok(at('square', 7, 1) < at('square', 10, 1));
  assert.ok(at('square', 20, 3) < at('cairo', 15, 5), 'quick before slow');
  assert.ok(at('cairo', 15, 5) < at('square', 20, 4), 'slowest first');

  // On Daily the selected daily comes first; dailies already played are left out.
  const onDaily = stockTargets({ ...selection, mode: 'daily' }, { 'square-10-3': {} }, '2026-12-10');
  assert.equal(key(onDaily[0]), 'hex-15-4');
  assert.notEqual(onDaily[0].seed, null);
  const left = new Set(onDaily.filter((t) => t.seed !== null).map(key));
  assert.equal(left.size, 54);
  assert.ok(!left.has('square-10-3'));
});

test('Cairo stock generates the three new presets and recognizes a saved daily by grid size', () => {
  const date = '2026-12-10';
  const selection = { kind: 'cairo', size: 10, level: 3, mode: 'daily' };
  const played = { 'cairo-7-3': {} };
  const targets = stockTargets(selection, played, date);
  assert.deepEqual(targets[0], { settings: puzzleSpec('cairo', 10, 3), seed: null, count: 2 });
  const cairo = targets.filter((t) => t.settings.kind === 'cairo');
  assert.ok(cairo.every((t) => t.settings.rows === t.settings.cols));
  assert.deepEqual([...new Set(cairo.map((t) => t.settings.rows))].sort((a, b) => a - b), [5, 7, 11]);
  assert.ok(cairo.some((t) => t.seed !== null));
  assert.ok(!cairo.some((t) => t.seed !== null && played[dailyKey(t.settings)]));
});

// ---- the puzzle stock ------------------------------------------------------------

test('a stocked puzzle is handed out at once, without its solution, and replaced', async () => {
  const stock = fresh();
  stock.want([{ settings: square(7, 1), seed: null, count: 1 }]);
  assert.equal(busy().length, 1);
  busy()[0].finish();
  const puzzle = await stock.take(square(7, 1));
  assert.equal(puzzle.clues, '..');
  assert.ok(!('solution' in puzzle));
  assert.equal(busy().length, 1, 'a replacement is being made');
});

test('a daily handed out is not made again', async () => {
  const seed = 9840103;
  let stock = fresh();
  stock.want([{ settings: square(10, 3), seed, count: 1 }]);
  drain();
  await stock.take(square(10, 3), seed); // from the stock
  assert.equal(busy().length, 0);

  stock = fresh(); // made on demand, while it is still a target
  const waiting = stock.take(square(10, 3), seed);
  stock.want([{ settings: square(10, 3), seed, count: 1 }]);
  assert.equal(busy().length, 1, 'one job serves both');
  busy()[0].finish();
  assert.equal((await waiting).seed, seed);
  assert.equal(busy().length, 0);
});

test('Cancel stops the wait, and the puzzle still goes into the stock', async () => {
  const stock = fresh();
  const waiting = stock.take(square(15, 4));
  stock.stopWaiting();
  await assert.rejects(waiting, /cancelled/);
  busy()[0].finish();
  assert.equal((await stock.take(square(15, 4))).rows, 15);
  assert.equal(busy().length, 0);
});

test('a player kept waiting gets an extra worker when all are busy', async () => {
  const stock = fresh();
  stock.want(Array.from({ length: 8 }, (_, i) => ({ settings: square(20, 5), seed: 1000 + i, count: 1 })));
  const regular = FakeWorker.all.length;
  assert.equal(busy().length, regular);
  const waiting = stock.take(square(7, 1));
  assert.equal(FakeWorker.all.length, regular + 1);
  const extra = FakeWorker.all.at(-1);
  assert.equal(extra.job.rows, 7);
  extra.finish();
  assert.equal((await waiting).rows, 7);
  assert.ok(extra.terminated, 'an extra worker does one job');
});

test('an empty random result is tried again; an empty seeded one is not', async () => {
  const stock = fresh();
  const random = stock.take(square(20, 5));
  busy()[0].finish(null);
  assert.equal(busy().length, 1, 'tried again for the waiting player');
  busy()[0].finish();
  assert.equal((await random).rows, 20);

  const seeded = stock.take(square(20, 5), 42);
  busy()[0].finish(null);
  await assert.rejects(seeded, /no puzzle/);
  assert.equal(await stock.take(square(20, 5), 42), null);
  assert.equal(busy().length, 0, 'not tried again');
});

test('the stock is kept in localStorage', async () => {
  let stock = fresh();
  stock.want([{ settings: square(7, 2), seed: null, count: 2 }, { settings: square(7, 3), seed: 111, count: 1 }]);
  drain();
  assert.deepEqual(Object.keys(stored()).sort(), [stockKey(square(7, 2)), stockKey(square(7, 3), 111)].sort());

  FakeWorker.all = []; // a new page finds the stock and hands out from it
  stock = new PuzzleStock();
  assert.equal((await stock.take(square(7, 2))).level, 2);
  assert.equal(stored()[stockKey(square(7, 2))].length, 1, 'taking is saved at once');

  stock.want([]); // seeded puzzles nobody wants (yesterday's dailies) go; random ones stay
  assert.deepEqual(Object.keys(stored()), [stockKey(square(7, 2))]);

  // A stock saved by an older generator (another STORE_VERSION) is ignored.
  storage.set(STOCK, JSON.stringify({ version: 1, ready: { [stockKey(square(7, 2))]: [{ clues: 'old' }] } }));
  FakeWorker.all = [];
  stock = new PuzzleStock();
  const waiting = stock.take(square(7, 2));
  assert.equal(busy().length, 1, 'made anew');
  drain();
  assert.equal((await waiting).clues, '..');
});

// ---- page text -------------------------------------------------------------------

test('every page text exists in every supported language', () => {
  const keys = Object.keys(STRINGS.en).sort();
  assert.deepEqual(Object.keys(STRINGS).sort(), ['en', 'it', 'ja', 'nl']);
  for (const [lang, strings] of Object.entries(STRINGS)) {
    assert.deepEqual(Object.keys(strings).sort(), keys, lang);
  }
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const used = [...html.matchAll(/data-i18n(?:-html|-aria)?="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 20);
  assert.deepEqual(used.filter((k) => !(k in STRINGS.en)), [], 'keys used by index.html');
});
