// A stock of ready puzzles, filled in the background by a few workers, so that
// starting a puzzle is usually instant. The page says which puzzles to keep
// ready (want); take() hands one out: from the stock if it is there, otherwise
// generated before anything else. The stock is kept in localStorage, so a
// reload finds it full. Without module workers, puzzles are made on the main
// thread when asked for, and nothing is made in the background.
const workerUrl = new URL('./worker.js?v=15', import.meta.url);
// A few workers fill the stock in parallel, leaving a core for the page.
const WORKERS = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
const MAX_EXTRA = 2; // extra workers for a player kept waiting while all are busy
const MAX_MISSES = 3; // random puzzles that came out empty in a row: stop trying
const STORE_KEY = 'slitherlink:stock';
// Bump when the generator changes: puzzles kept from the old one are dropped.
const STORE_VERSION = 2;

export function randomSeed() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] & 0x7fffffff;
}

// Puzzles with the same key are interchangeable: same settings, and the same
// seed when there is one (a daily puzzle, or a shared link).
export const stockKey = (s, seed = null) =>
  `${s.kind}:${s.rows}x${s.cols}:${s.level}${seed === null ? '' : `:${seed}`}`;
const isSeeded = (key) => key.split(':').length > 3;

function generateHere(settings, seed) {
  return import('./engine/generator.js?v=15').then(({ generate }) =>
    generate(settings.kind, settings.rows, settings.cols, settings.level, seed === null ? randomSeed() : seed));
}

export class PuzzleStock {
  constructor() {
    this.ready = new Map(); // key -> puzzles ready to play
    this.targets = []; // { key, settings, seed, count }, most wanted first
    this.waiting = []; // take() calls without a puzzle yet: { key, settings, seed, resolve, reject }
    this.running = []; // jobs on a worker: { id, key, settings, seed, worker }
    this.idle = []; // workers with nothing to do
    this.workers = null; // null: not started yet; false: not available
    this.nextId = 1;
    this.misses = new Map(); // key -> empty results in a row
    this.failed = new Set(); // keys that give no puzzle: not tried again
    this.handedOut = new Set(); // seeded keys given out: the page keeps those puzzles
    this.load();
  }

  // The puzzles kept by earlier visits.
  load() {
    try {
      const data = JSON.parse(localStorage.getItem(STORE_KEY));
      if (!data || data.version !== STORE_VERSION) return;
      for (const [key, list] of Object.entries(data.ready || {})) {
        const puzzles = Array.isArray(list) ? list.filter((p) => p && typeof p.clues === 'string') : [];
        if (puzzles.length) this.ready.set(key, puzzles);
      }
    } catch (e) {
      /* nothing kept, or unreadable: start empty */
    }
  }

  // Keep the stock (a few kilobytes: saving takes about a millisecond).
  save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ version: STORE_VERSION, ready: Object.fromEntries(this.ready) }));
    } catch (e) {
      /* storage full or disabled: the stock is just not kept */
    }
  }

  // Keep these puzzles ready, most wanted first: [{ settings, seed, count }],
  // where seed is null for random puzzles. Puzzles with a seed that are no
  // longer wanted (yesterday's dailies) are dropped; random ones are kept.
  want(targets) {
    this.targets = targets.map((t) => {
      const seed = t.seed === undefined ? null : t.seed;
      return { settings: t.settings, seed, count: t.count, key: stockKey(t.settings, seed) };
    });
    const wanted = new Set(this.targets.map((t) => t.key));
    for (const key of [...this.ready.keys()]) {
      if (isSeeded(key) && !wanted.has(key)) this.ready.delete(key);
    }
    this.save();
    if (this.startWorkers()) this.pump();
  }

  // A puzzle for these settings (and seed), as a promise. A seeded puzzle is
  // always the same, so once given out it is not made again.
  take(settings, seed = null) {
    const key = stockKey(settings, seed);
    if (seed !== null) this.handedOut.add(key);
    const list = this.ready.get(key);
    if (list && list.length) {
      const puzzle = list.shift();
      if (!list.length) this.ready.delete(key);
      this.save();
      this.pump(); // make a replacement if one is wanted
      return Promise.resolve(puzzle);
    }
    if (this.failed.has(key)) return Promise.resolve(null);
    if (!this.startWorkers()) return generateHere(settings, seed);
    return new Promise((resolve, reject) => {
      this.waiting.push({ key, settings, seed, resolve, reject });
      this.pump();
    });
  }

  // The player stopped waiting. Puzzles being made still go into the stock.
  stopWaiting() {
    const waiting = this.waiting;
    this.waiting = [];
    for (const w of waiting) w.reject(new Error('cancelled'));
  }

  startWorkers() {
    if (this.workers !== null) return this.workers !== false;
    this.workers = [];
    try {
      for (let i = 0; i < WORKERS; i++) this.idle.push(this.spawn(false));
    } catch (e) {
      this.noWorkers();
    }
    return this.workers !== false;
  }

  // An extra worker does one job for a waiting player, then stops.
  spawn(extra) {
    const worker = new Worker(workerUrl, { type: 'module' });
    worker.extra = extra;
    worker.onmessage = (ev) => this.done(ev.data.id, ev.data.puzzle, ev.data.error);
    worker.onerror = (ev) => {
      ev.preventDefault();
      this.noWorkers();
    };
    this.workers.push(worker);
    return worker;
  }

  extraWorker() {
    if (this.workers.filter((w) => w.extra).length >= MAX_EXTRA) return null;
    try {
      return this.spawn(true);
    } catch (e) {
      return null;
    }
  }

  // Workers failed: whoever is waiting gets a puzzle made on the main thread.
  noWorkers() {
    if (this.workers === false) return;
    for (const worker of this.workers || []) worker.terminate();
    this.workers = false;
    this.idle = [];
    this.running = [];
    const waiting = this.waiting;
    this.waiting = [];
    for (const w of waiting) generateHere(w.settings, w.seed).then(w.resolve, w.reject);
  }

  // Start the next jobs: first what a player is waiting for (on an extra worker
  // if all are busy), then the targets, on idle workers.
  pump() {
    if (!this.workers) return;
    for (;;) {
      const urgent = this.nextUrgent();
      const job = urgent || (this.idle.length ? this.nextTarget() : null);
      if (!job) return;
      const worker = this.idle.pop() || this.extraWorker();
      if (!worker) return; // the player gets the next free worker
      const id = this.nextId++;
      this.running.push({ ...job, id, worker });
      const seed = job.seed === null ? randomSeed() : job.seed;
      worker.postMessage({ id, ...job.settings, seed });
    }
  }

  count(list, key) {
    return list.reduce((n, x) => n + (x.key === key), 0);
  }

  // What take() is waiting for and nobody is making yet. A seeded puzzle is
  // always the same, so one job serves everyone waiting for it.
  nextUrgent() {
    for (const w of this.waiting) {
      if (this.failed.has(w.key)) continue;
      const running = this.count(this.running, w.key);
      if (w.seed === null ? this.count(this.waiting, w.key) > running : running === 0) return w;
    }
    return null;
  }

  // The first target that is short of its count.
  nextTarget() {
    for (const t of this.targets) {
      if (this.failed.has(t.key) || this.handedOut.has(t.key)) continue;
      const waiting = t.seed === null ? this.count(this.waiting, t.key) : 0;
      const stocked = (this.ready.get(t.key) || []).length;
      if (stocked + this.count(this.running, t.key) - waiting < t.count) return t;
    }
    return null;
  }

  done(id, result, error) {
    const i = this.running.findIndex((j) => j.id === id);
    if (i < 0) return;
    let puzzle = null;
    if (result) {
      const { solution, ...rest } = result; // the game does not need it
      puzzle = rest;
    }
    const [job] = this.running.splice(i, 1);
    if (job.worker.extra) {
      job.worker.terminate();
      this.workers = this.workers.filter((w) => w !== job.worker);
    } else {
      this.idle.push(job.worker);
    }
    if (puzzle) {
      this.misses.delete(job.key);
    } else {
      const misses = (this.misses.get(job.key) || 0) + 1;
      this.misses.set(job.key, misses);
      if (job.seed !== null || misses >= MAX_MISSES) this.failed.add(job.key);
    }
    // A random puzzle goes to the first one waiting for it, a seeded one to all.
    // After an empty result they keep waiting for the next try, unless we gave up.
    if (puzzle || this.failed.has(job.key)) {
      const takers = this.waiting.filter((w) => w.key === job.key)
        .slice(0, puzzle && job.seed === null ? 1 : undefined);
      this.waiting = this.waiting.filter((w) => !takers.includes(w));
      for (const w of takers) {
        if (puzzle) w.resolve(puzzle);
        else w.reject(new Error(error || 'no puzzle found for these settings'));
      }
      if (puzzle && !takers.length) {
        if (!this.ready.has(job.key)) this.ready.set(job.key, []);
        this.ready.get(job.key).push(puzzle);
        this.save();
      }
    }
    this.pump();
  }
}
