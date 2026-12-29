// Slitherlink - page controller: wires the board, the buttons, the menu and
// the overlays together, generates puzzles, and remembers the games.
//
// Two kinds of puzzle: the daily ones (one per shape, size and level, the same
// for everyone on the same day) and practice ones (random, made on the fly). Opening the site shows today's 10 x 10 Medium daily; a reload (or
// coming back from the Difficulty page) shows the game being played, with its
// progress. Each kind keeps its own saved progress.
import { PREBUILT } from './puzzles.js?v=16';
import { Game, LINE, CROSS, EMPTY } from './game.js?v=16';
import { setLanguage, t, language } from './i18n.js?v=16';
import { BoardView, extent } from './board.js?v=16';
import { makeGrid } from './engine/grids.js?v=16';
import { PuzzleStock } from './generator-client.js?v=16';
import { SIZES, SHAPES, puzzleSpec, displaySize, isPuzzleSize, today, dailySeed, dailyKey, dailyFromMark, stockTargets } from './daily.js?v=16';

const PRACTICE_KEY = 'slitherlink:game'; // the practice game (named before dailies existed)
const DAILY_KEY = 'slitherlink:daily'; // today's daily games, by shape, size and level
const PREFS_KEY = 'slitherlink:prefs';
// sessionStorage: what this tab is playing ('practice' or 'daily:square-10-3'). It
// survives reloads and visits to the Difficulty page, but not a new visit.
const PLAYING_KEY = 'slitherlink:playing';
const OPENING_DAILY = { kind: 'square', rows: 10, cols: 10, level: 3 };
const EXAMPLE = { kind: 'square', rows: 3, cols: 3, clues: '..2..3101', solution: '100110111011110110000000' };
const JP_FONTS = 'https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@500&family=Zen+Kaku+Gothic+New:wght@300;400;500&display=swap';

const $ = (selector) => document.querySelector(selector);

const ui = {
  caption: $('#caption'),
  stage: $('.stage'),
  wrap: $('#board-wrap'),
  solved: $('#solved'),
  solvedHints: $('#solved-hints'),
  busy: $('#busy'),
  toast: $('#toast'),
  undo: $('#undo'),
  reset: $('#reset'),
  hint: $('#hint'),
  newGame: $('#new-game'),
  menuButton: $('#menu-button'),
  menu: $('#menu-list'),
  panel: $('#new-game-panel'),
};

let game = null;
let prefs = loadJSON(PREFS_KEY) || {};
const settings = {
  kind: SHAPES.includes(prefs.kind) ? prefs.kind : 'square',
  size: Number(prefs.size) || 10, // snapped to an offered size in renderPanel()
  level: clamp(Number(prefs.level) || 3, 1, 5), // Medium, like the opening daily
  mode: 'practice', // 'daily' or 'practice': chosen each time the panel opens
};
const stock = new PuzzleStock();

const view = new BoardView($('#board'), {
  onCycle: (edge, dir) => apply(() => game.cycle(edge, dir), [edge]),
});

function clamp(x, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.round(x)));
}

// The offered size closest to `size` for this shape.
function snapSize(kind, size) {
  return SIZES[kind].reduce((best, s) => (Math.abs(s - size) < Math.abs(best - size) ? s : best));
}

function boardSettings() {
  return puzzleSpec(settings.kind, settings.size, settings.level);
}

// ---- daily puzzles -------------------------------------------------------------

// Today's daily games by shape, size and level. A new day starts with no games.
function loadDaily() {
  const store = loadJSON(DAILY_KEY) || {};
  const date = today();
  return { date, games: store.date === date && store.games ? store.games : {} };
}

function savedDaily(spec) {
  return restoreGame(loadDaily().games[dailyKey(spec)]);
}

// Play today's daily for these settings: the saved game, or a new one.
function playDaily(spec) {
  const saved = savedDaily(spec);
  if (!saved) {
    const date = today();
    playGenerated(spec, dailySeed(date, spec), { daily: date });
    return;
  }
  closeOverlays();
  start(saved);
}

function formatDay(date) {
  const [y, m, d] = date.split('-').map(Number);
  const locale = language() === 'en' ? 'en-GB' : language();
  return new Date(y, m - 1, d).toLocaleDateString(locale,
    { weekday: 'short', day: 'numeric', month: 'short' });
}

// ---- game flow ---------------------------------------------------------------

function describe(puzzle) {
  const { kind, rows, cols, daily, level } = puzzle;
  const day = daily ? `${t('caption.daily')} · ${formatDay(daily)} · ` : '';
  const shape = kind === 'square' ? '' : ` ${t(`caption.${kind}`)}`;
  const difficulty = level ? ` · ${t(`level.${level}`)}` : '';
  return `${day}${displaySize(kind, rows)} × ${displaySize(kind, cols)}${shape}${difficulty}`;
}

function start(newGame) {
  clearHint();
  game = newGame;
  view.load(game);
  sizeBoard(game.puzzle.kind, game.puzzle.rows);
  ui.stage.scrollTo(0, 0);
  showCaption();
  ui.solved.hidden = true;
  clearTimeout(solvedTimer);
  setHash(game.puzzle);
  if (game.solved) showSolved(false);
  update(0);
  refreshStock(); // replace what was taken; a daily once played needs no copy
}

// Fit the 10 x 10 preset of each shape to the viewport and use its cell size for
// that shape's other presets. Older, larger Cairo puzzles keep their scale.
const REFERENCE = {};

function sizeBoard(kind, rows) {
  const size = SIZES[kind].includes(displaySize(kind, rows)) ? puzzleSpec(kind, 10).rows : 10;
  const key = `${kind}:${size}`;
  const ref = REFERENCE[key] || (REFERENCE[key] = extent(makeGrid(kind, size, size)));
  const style = ui.wrap.style;
  style.setProperty('--w', view.width.toFixed(3));
  style.setProperty('--h', view.height.toFixed(3));
  style.setProperty('--rw', ref.w.toFixed(3));
  style.setProperty('--rh', ref.h.toFixed(3));
}

function randomPrebuilt() {
  const current = game ? game.puzzle.clues : null;
  const choices = PREBUILT.filter((p) => p.clues !== current);
  const { solution, ...puzzle } = choices[Math.floor(Math.random() * choices.length)];
  return new Game(puzzle);
}

// What to show when there is nothing else: the practice game, or a prebuilt one.
function fallbackGame() {
  return restoreGame(loadJSON(PRACTICE_KEY)) || randomPrebuilt();
}

let busyTimer = 0;
let generating = false;

function setBusy(on) {
  generating = on;
  clearTimeout(busyTimer);
  // Short generations finish before the indicator would even show up.
  if (on) busyTimer = setTimeout(() => { ui.busy.hidden = false; }, 180);
  else ui.busy.hidden = true;
  ui.newGame.disabled = on;
  if (on) {
    clearHint();
    ui.undo.disabled = true;
    ui.reset.disabled = true;
    ui.hint.disabled = true;
  } else if (game) {
    update();
  }
}

// Play a puzzle from the stock (random, or with this seed), waiting if it is
// not ready yet.
// `extra` is added to the puzzle (a daily puzzle carries its date).
async function playGenerated(spec, seed = null, extra = null) {
  if (generating) return;
  closeOverlays();
  ui.solved.hidden = true;
  clearTimeout(solvedTimer);
  setBusy(true);
  try {
    const result = await stock.take(spec, seed);
    if (!result) throw new Error('no puzzle found for these settings');
    const { solution, ...puzzle } = result;
    puzzle.requested = spec.level; // links must regenerate with the level that was asked for
    Object.assign(puzzle, extra);
    setBusy(false);
    start(new Game(puzzle));
  } catch (err) {
    setBusy(false);
    if (err && err.message !== 'cancelled') {
      console.error(err);
      toast(t('toast.failed'));
      if (!game) start(fallbackGame());
    }
  }
}

let toastTimer = 0;

function toast(text, kind = '') {
  ui.toast.textContent = text;
  ui.toast.dataset.kind = kind;
  ui.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 4000);
}

// Run a change on the game; redraw the given edges (or everything) if it worked.
function apply(change, edges = null) {
  if (!game || game.solved || generating) return;
  const result = change();
  if (!result) return;
  clearHint();
  view.refreshEdges(Array.isArray(result) ? result : edges);
  update();
  if (game.solved) showSolved(true);
}

function update(hintDelay = 160) {
  ui.undo.disabled = !game.canUndo;
  ui.reset.disabled = game.solved || game.isEmpty;
  ui.hint.disabled = game.solved || generating;
  view.setLocked(game.solved);
  saveGame(game);
  prepareHint(hintDelay);
}

function saveGame(g) {
  const { daily, kind, rows, requested, level } = g.puzzle;
  if (!daily) {
    saveJSON(PRACTICE_KEY, g.toJSON());
    sessionSet(PLAYING_KEY, 'practice');
    return;
  }
  const store = loadDaily();
  if (daily !== store.date) return; // past midnight: that day is over
  const key = dailyKey({ kind, rows, level: requested || level });
  store.games[key] = g.toJSON();
  saveJSON(DAILY_KEY, store);
  sessionSet(PLAYING_KEY, `daily:${key}`);
}

let solvedTimer = 0;

// Fresh solves first let the finished loop show for a moment, then the banner.
function showSolved(fresh) {
  view.clearSelection();
  view.setLocked(true);
  showCaption();
  showHintsUsed();
  const question = $('#solved-question');
  question.dataset.i18n = game.puzzle.daily ? 'solved.daily' : 'solved.question';
  question.textContent = t(question.dataset.i18n);
  clearTimeout(solvedTimer);
  const shownGame = game;
  solvedTimer = setTimeout(() => {
    if (game !== shownGame) return;
    ui.solved.hidden = false;
    if (fresh) $('#solved-new').focus({ preventScroll: true });
  }, fresh ? 900 : 0);
}

// ---- shareable address: #square-10x10-4-123456 ---------------------------------
// Practice puzzles only: a daily puzzle is found by its date.

const HASH = /^#([a-z]+)-(\d{1,2})x(\d{1,2})-([1-5])-(\d{1,10})$/;

function setHash(puzzle) {
  const hash = puzzle.daily || puzzle.seed === undefined || puzzle.seed === null ? ''
    : `#${puzzle.kind}-${puzzle.rows}x${puzzle.cols}-${puzzle.requested || puzzle.level}-${puzzle.seed}`;
  if (location.hash !== hash) history.replaceState(null, '', hash || location.pathname + location.search);
}

function specFromHash() {
  const m = HASH.exec(location.hash);
  if (!m) return null;
  const rows = Number(m[2]);
  const cols = Number(m[3]);
  if (rows !== cols || !isPuzzleSize(m[1], rows)) return null;
  return { kind: m[1], rows, cols, level: Number(m[4]), seed: Number(m[5]) };
}

function samePuzzle(puzzle, spec) {
  return puzzle && spec && puzzle.kind === spec.kind && puzzle.rows === spec.rows && puzzle.cols === spec.cols
    && puzzle.seed === spec.seed && (puzzle.requested || puzzle.level) === spec.level;
}

window.addEventListener('hashchange', () => {
  const spec = specFromHash();
  if (spec && !samePuzzle(game && game.puzzle, spec)) playGenerated(spec, spec.seed);
});

// ---- keyboard ----------------------------------------------------------------

const ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

document.addEventListener('keydown', (ev) => {
  if (openOverlay()) {
    if (ev.key === 'Escape') closeOverlays();
    else if (ev.key === 'Enter' && !ui.panel.hidden && ev.target.tagName !== 'BUTTON') startFromPanel();
    return;
  }
  if (!ui.menu.hidden) {
    if (ev.key === 'Escape') closeMenu(true);
    return;
  }
  if (!game || generating) {
    if (ev.key === 'Escape' && generating) cancelGeneration();
    return;
  }
  const mod = ev.ctrlKey || ev.metaKey;
  if (mod && ev.key.toLowerCase() === 'z' && !ev.shiftKey) {
    ev.preventDefault();
    if (game.canUndo) apply(() => game.undo() || true);
    return;
  }
  if (mod || ev.altKey) return;
  if (ev.key === 'Escape') {
    if (!ui.solved.hidden) ui.solved.hidden = true;
    view.clearSelection();
    return;
  }
  if (game.solved) return;
  if (ARROWS[ev.key]) {
    ev.preventDefault();
    view.move(...ARROWS[ev.key]);
    view.revealSelected();
    return;
  }
  const key = ev.key.toLowerCase();
  const edit = key === 'q' ? LINE : key === 'w' ? CROSS : (key === 'backspace' || key === 'delete') ? EMPTY : null;
  if (edit === null) return;
  ev.preventDefault();
  if (view.selected < 0) {
    view.select(0);
    view.revealSelected();
  }
  const e = view.selected;
  apply(() => (edit === EMPTY ? game.set(e, EMPTY) : game.toggle(e, edit)), [e]);
});

// ---- buttons -----------------------------------------------------------------

ui.undo.addEventListener('click', () => apply(() => game.undo() || true));
ui.reset.addEventListener('click', () => apply(() => game.reset()));
ui.hint.addEventListener('click', () => requestHint(true));
ui.newGame.addEventListener('click', () => openPanel());
$('#solved-new').addEventListener('click', () => openPanel());
$('#solved-close').addEventListener('click', () => { ui.solved.hidden = true; });
$('#busy-cancel').addEventListener('click', () => cancelGeneration());

function cancelGeneration() {
  stock.stopWaiting();
  setBusy(false);
  if (!game) start(fallbackGame()); // cancelled the daily on opening
}

// ---- hints -------------------------------------------------------------------

let hintWorker = null;
let hintResult = null;
let hintRequest = null;
let hintTimer = 0;

function stopHintSearch() {
  hintWorker?.terminate();
  hintWorker = null;
  hintRequest = null;
  ui.hint.removeAttribute('aria-busy');
}

function hideHintToast() {
  if (ui.toast.dataset.kind !== 'hint') return;
  ui.toast.hidden = true;
  clearTimeout(toastTimer);
}

function clearHint() {
  clearTimeout(hintTimer);
  if (hintRequest) stopHintSearch();
  hintResult = null;
  view.clearHint();
  hideHintToast();
}

// Prepare the first hint when a board loads. After edits, wait for the player
// to pause so a run of quick marks doesn't launch a search for every position.
function prepareHint(delay) {
  if (game.solved || generating || hintResult || hintRequest) return;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => requestHint(false), delay);
}

function showHint(result) {
  if (openOverlay()) return;
  if (result.status !== 'move') {
    toast(t(`hint.${result.status}`), 'hint');
    return;
  }
  hideHintToast();
  if (view.showHint(result.edge) && game.recordHint(result.edge)) saveGame(game);
}

function requestHint(reveal) {
  if (!game || game.solved || generating) return;
  clearTimeout(hintTimer);
  if (hintResult) {
    if (reveal) showHint(hintResult);
    return;
  }
  if (reveal) ui.hint.setAttribute('aria-busy', 'true');
  if (hintRequest) {
    if (reveal) hintRequest.reveal = true;
    return;
  }

  const request = { reveal };
  hintRequest = request;
  const fail = () => {
    stopHintSearch();
    if (request.reveal) showHint({ status: 'unavailable' });
  };
  try {
    const worker = hintWorker ??= new Worker(new URL('./hint-worker.js?v=16', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (hintRequest !== request) return;
      hintRequest = null;
      ui.hint.removeAttribute('aria-busy');
      hintResult = data;
      if (request.reveal) showHint(data);
    };
    worker.onerror = (event) => {
      if (worker !== hintWorker) return;
      event.preventDefault();
      if (hintRequest === request) fail();
      else stopHintSearch();
    };
    const { kind, rows, cols, clues, level } = game.puzzle;
    worker.postMessage({ kind, rows, cols, clues, level, marks: game.marks });
  } catch {
    fail();
  }
}

// ---- new game panel ------------------------------------------------------------

function renderPanel() {
  settings.size = snapSize(settings.kind, settings.size);
  document.querySelectorAll('#type-choices [data-mode]').forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.mode === settings.mode));
  });
  document.querySelectorAll('#size-choices [data-size]').forEach((b) => {
    const size = Number(b.dataset.size);
    b.hidden = !SIZES[settings.kind].includes(size);
    b.setAttribute('aria-checked', String(size === settings.size));
  });
  document.querySelectorAll('#level-choices [data-level]').forEach((b) => {
    b.setAttribute('aria-checked', String(Number(b.dataset.level) === settings.level));
  });
  document.querySelectorAll('#shape-choices [data-kind]').forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.kind === settings.kind));
  });
}

function saveSettings() {
  prefs = { ...prefs, kind: settings.kind, size: settings.size, level: settings.level };
  saveJSON(PREFS_KEY, prefs);
  renderPanel();
  refreshStock(); // the new selection comes first
}

// Tell the stock what to keep ready (see stockTargets in daily.js).
function refreshStock() {
  stock.want(stockTargets(settings, loadDaily().games, today()));
}

function openPanel() {
  if (generating) return;
  closeOverlays();
  clearTimeout(solvedTimer); // a banner still to come would land behind the panel
  // During an unsolved daily the panel offers dailies, otherwise practice.
  settings.mode = game && game.puzzle.daily && !game.solved ? 'daily' : 'practice';
  renderPanel();
  ui.panel.hidden = false;
  $('#start').focus({ preventScroll: true });
  refreshStock();
}

function startFromPanel() {
  if (settings.mode === 'daily') playDaily(boardSettings());
  else playGenerated(boardSettings());
}

document.querySelectorAll('#type-choices [data-mode]').forEach((b) => {
  b.addEventListener('click', () => {
    settings.mode = b.dataset.mode;
    saveSettings();
  });
});

document.querySelectorAll('#size-choices [data-size]').forEach((b) => {
  b.addEventListener('click', () => {
    settings.size = Number(b.dataset.size);
    saveSettings();
  });
});

document.querySelectorAll('#level-choices [data-level]').forEach((b) => {
  b.addEventListener('click', () => {
    settings.level = Number(b.dataset.level);
    saveSettings();
  });
});

document.querySelectorAll('#shape-choices [data-kind]').forEach((b) => {
  b.addEventListener('click', () => {
    settings.kind = b.dataset.kind;
    saveSettings();
  });
});

$('#start').addEventListener('click', startFromPanel);

// ---- menu and overlays -------------------------------------------------------

function openMenu() {
  ui.menu.hidden = false;
  ui.menuButton.setAttribute('aria-expanded', 'true');
  ui.menu.querySelector('button').focus({ preventScroll: true });
}

function closeMenu(focusButton = false) {
  ui.menu.hidden = true;
  ui.menuButton.setAttribute('aria-expanded', 'false');
  if (focusButton) ui.menuButton.focus({ preventScroll: true });
}

ui.menuButton.addEventListener('click', (ev) => {
  ev.stopPropagation();
  if (ui.menu.hidden) openMenu();
  else closeMenu();
});

document.addEventListener('click', (ev) => {
  if (!ui.menu.hidden && !ui.menu.contains(ev.target)) closeMenu();
});
// The board cancels touchend, so tapping it sends no click.
$('#board').addEventListener('touchend', () => {
  if (!ui.menu.hidden) closeMenu();
});

ui.menu.addEventListener('click', (ev) => {
  const item = ev.target.closest('[data-view]');
  if (!item) return;
  closeMenu();
  showView(item.dataset.view);
});

function openOverlay() {
  return document.querySelector('.overlay:not([hidden])');
}

// Rules and Commands open over the game; closing them goes back to playing.
function showView(name) {
  closeOverlays();
  const overlay = document.getElementById(name);
  overlay.hidden = false;
  overlay.querySelector('[data-close]').focus({ preventScroll: true });
}

function closeOverlays() {
  document.querySelectorAll('.overlay').forEach((o) => { o.hidden = true; });
}

document.querySelectorAll('.overlay').forEach((overlay) => {
  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay || ev.target.closest('[data-close]')) closeOverlays();
  });
});

// ---- theme -------------------------------------------------------------------

const themeChoices = Array.from(document.querySelectorAll('[data-theme-choice]'));

function applyTheme(theme) {
  const root = document.documentElement;
  const selected = themeChoices.find((choice) => choice.dataset.themeChoice === theme) || themeChoices[0];
  const { themeChoice, lang = themeChoice === 'kanagawa' ? 'ja' : 'en' } = selected.dataset;
  root.dataset.theme = themeChoice;
  if (lang === 'ja' && !document.getElementById('jp-fonts')) {
    const link = document.createElement('link');
    link.id = 'jp-fonts';
    link.rel = 'stylesheet';
    link.href = JP_FONTS;
    document.head.appendChild(link);
  }
  setLanguage(lang);
  root.classList.remove('i18n-pending');
  themeChoices.forEach((b) => {
    b.setAttribute('aria-checked', String(b === selected));
  });
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim();
  if (game) {
    showCaption();
    if (game.solved) showHintsUsed();
  }
}

function showCaption() {
  ui.caption.textContent = describe(game.puzzle) + (game.solved ? ` · ${t('caption.solved')}` : '');
}

function showHintsUsed() {
  ui.solvedHints.textContent = t('solved.hints').replace('{count}', game.hintsUsed);
}

themeChoices.forEach((b) => {
  b.addEventListener('click', () => {
    prefs.theme = b.dataset.themeChoice;
    saveJSON(PREFS_KEY, prefs);
    applyTheme(prefs.theme);
  });
});

// ---- rules example -----------------------------------------------------------

function drawExample() {
  const puzzle = new Game(EXAMPLE);
  new BoardView($('#example-puzzle'), { interactive: false, statuses: false }).load(puzzle);
  const solved = new Game(EXAMPLE);
  solved.marks = Uint8Array.from(EXAMPLE.solution, Number);
  solved.solved = true;
  new BoardView($('#example-solution'), { interactive: false, statuses: false }).load(solved);
}

// ---- storage -----------------------------------------------------------------

function restoreGame(data) {
  try {
    return data && data.puzzle ? Game.fromJSON(data) : null;
  } catch (e) {
    return null;
  }
}

function loadJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch (e) {
    return null;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    /* storage full or disabled: the game still works, it just is not remembered */
  }
}

function sessionGet(key) {
  try {
    return sessionStorage.getItem(key);
  } catch (e) {
    return null;
  }
}

function sessionSet(key, value) {
  try {
    sessionStorage.setItem(key, value);
  } catch (e) {
    /* disabled: a reload then opens on the daily */
  }
}

// ---- boot ----------------------------------------------------------------------

applyTheme(document.documentElement.dataset.theme);
drawExample();
closeOverlays();
renderPanel();

const linked = specFromHash(); // a shared link is a practice puzzle
const practice = restoreGame(loadJSON(PRACTICE_KEY));
const playing = sessionGet(PLAYING_KEY); // null when the site is opened anew
if (linked && !samePuzzle(practice && practice.puzzle, linked)) {
  playGenerated(linked, linked.seed);
} else if (linked || (playing === 'practice' && practice)) {
  start(practice);
} else {
  // The daily being played (after a reload), or else today's 10 x 10 Medium
  // daily, even if already solved. Generated now if not played yet today.
  playDaily(dailyFromMark(playing) || OPENING_DAILY);
}
refreshStock(); // all of today's dailies and the practice stock, in the background
