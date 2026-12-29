import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';

const root = new URL('../', import.meta.url);
const projectPath = '/slitherlink/';
const contentTypes = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
};
const oldShapeModules = new Set(['js/daily.js', 'js/i18n.js', 'js/engine/grids.js']);
const oldImporters = new Set([
  'js/app.js', 'js/game.js', 'js/generator-client.js', 'js/worker.js', 'js/engine/generator.js',
]);

function previousModule(path, source) {
  // Emulate the browser carrying the pre-Cairo kind names and imports at the old URLs.
  if (oldShapeModules.has(path)) return source.toString().replaceAll('cairo', 'octagon');
  if (oldImporters.has(path)) return source.toString().replace(/\?v=[\w.-]+/g, '');
  return source;
}

async function serveProject(t) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const path = url.pathname.slice(projectPath.length) || 'index.html';
    const file = new URL(path, root);
    const contentType = contentTypes[extname(path)];
    if (!url.pathname.startsWith(projectPath) || !file.href.startsWith(root.href) || !contentType) {
      response.writeHead(404).end();
      return;
    }
    try {
      const source = await readFile(file);
      response.writeHead(200, { 'Content-Type': contentType });
      response.end(url.search ? source : previousModule(path, source));
    } catch {
      response.writeHead(404).end();
    }
  });
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${server.address().port}${projectPath}`;
}

async function checkBoard(page, size, corners, count, kind, daily) {
  const caption = page.locator('#caption');
  const shape = kind ? ` ${kind}` : '';
  await caption.filter({ hasText: new RegExp(`${size} × ${size}${shape} · Medium$`, 'i') }).waitFor();
  assert.equal((await caption.textContent()).startsWith('Daily · '), daily);
  const sides = await page.locator('#board .faces polygon').evaluateAll((faces) =>
    faces.map((face) => face.points.numberOfItems));
  assert.equal(sides.length, count);
  assert.deepEqual(new Set(sides), new Set([corners]));
}

test('Cairo Daily and Practice open after an upgrade on the GitHub Pages project path', { timeout: 45_000 }, async (t) => {
  const site = await serveProject(t);
  const browser = await chromium.launch({ executablePath: process.env.SLITHERLINK_TEST_CHROMIUM });
  t.after(() => browser.close());
  const context = await browser.newContext({ timezoneId: 'UTC' });
  await context.route('**/*', (route) => route.request().url().startsWith(site) ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 2 });
    Object.defineProperty(crypto, 'getRandomValues', { value: (values) => values.fill(123456) });
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(site);
  await checkBoard(page, 10, 4, 100, '', true);

  const newGame = page.getByRole('button', { name: /^new game$/i });
  const start = page.getByRole('button', { name: /^start$/i });
  const cairo = page.locator('#shape-choices [data-kind="cairo"]');
  await newGame.click();
  await cairo.click();
  assert.equal(await cairo.getAttribute('aria-checked'), 'true', errors.join('\n'));
  assert.equal(await cairo.textContent(), 'cairo');
  assert.equal(await page.getByRole('radio', { name: /^daily$/i }).getAttribute('aria-checked'), 'true');
  await start.click();
  await checkBoard(page, 10, 5, 98, 'cairo', true);
  const [width, height, referenceWidth, referenceHeight] = await page.locator('#board-wrap').evaluate((board) =>
    ['--w', '--h', '--rw', '--rh'].map((name) => board.style.getPropertyValue(name)));
  assert.ok(Number(width) > 0 && Number(height) > 0);
  assert.equal(width, referenceWidth);
  assert.equal(height, referenceHeight);

  await newGame.click();
  await page.getByRole('radio', { name: /^practice$/i }).click();
  await page.locator('[data-size="7"]').click();
  await start.click();
  await checkBoard(page, 7, 5, 50, 'cairo', false);
  assert.equal(new URL(page.url()).hash, '#cairo-5x5-3-123456');

  await newGame.click();
  await page.locator('[data-size="15"]').click();
  await start.click();
  await checkBoard(page, 15, 5, 242, 'cairo', false);
  assert.equal(new URL(page.url()).hash, '#cairo-11x11-3-123456');

  const legacyHash = '#cairo-15x15-3-123456';
  await page.goto(site + legacyHash);
  await checkBoard(page, 21, 5, 450, 'cairo', false);
  await page.keyboard.press('q');
  const marked = page.locator('#board .edge.on');
  assert.equal(await marked.count(), 1);
  await page.reload();
  await checkBoard(page, 21, 5, 450, 'cairo', false);
  assert.equal(await marked.count(), 1);
  assert.equal(new URL(page.url()).hash, legacyHash);
  assert.deepEqual(errors, []);
});

test('Clue ink stays centered with an alphabetic SVG baseline on a phone', { timeout: 45_000 }, async (t) => {
  const site = await serveProject(t);
  const browser = await chromium.launch({ executablePath: process.env.SLITHERLINK_TEST_CHROMIUM });
  t.after(() => browser.close());
  const context = await browser.newContext({
    colorScheme: 'light', viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 3, hasTouch: true,
  });
  await context.route('**/*', (route) => route.request().url().startsWith(site) ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 2 });
    if (sessionStorage.getItem('slitherlink:playing')) return;
    const puzzle = { kind: 'square', rows: 5, cols: 5, clues: '3' + '.'.repeat(24), level: 1 };
    const marks = '1101' + '0'.repeat(56);
    localStorage.setItem('slitherlink:game', JSON.stringify({ puzzle, marks, history: [] }));
    sessionStorage.setItem('slitherlink:playing', 'practice');
  });
  await page.goto(site);
  await page.locator('#board .clue.done').filter({ hasText: '3' }).waitFor();
  assert.equal(await page.locator('#board .edge.on').count(), 3);
  await page.addStyleTag({ content: '#board .clue { dominant-baseline: alphabetic !important; }' });

  const cell = await page.locator('#board .faces polygon').first().boundingBox();
  assert.ok(cell);
  // Sample inside the cell to exclude the three marked borders and their dots.
  const x = Math.ceil(cell.x + 0.12 * cell.width);
  const y = Math.ceil(cell.y + 0.12 * cell.height);
  const clip = {
    x, y, width: Math.floor(cell.x + 0.88 * cell.width) - x, height: Math.floor(cell.y + 0.88 * cell.height) - y,
  };
  const screenshot = await page.screenshot({ clip, scale: 'css' });
  const inkCenter = await page.evaluate(async (png) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const rowsWithInk = [];
    for (let row = 0; row < canvas.height; row++) {
      for (let col = 0; col < canvas.width; col++) {
        const offset = 4 * (row * canvas.width + col);
        if (data[offset] < 215 && data[offset + 1] < 215 && data[offset + 2] < 215) {
          rowsWithInk.push(row);
          break;
        }
      }
    }
    return rowsWithInk.length ? (rowsWithInk[0] + rowsWithInk.at(-1) + 1) / 2 : null;
  }, screenshot.toString('base64'));
  assert.notEqual(inkCenter, null, 'the clue should render visible ink inside its cell');
  const verticalOffset = (clip.y + inkCenter - (cell.y + cell.height / 2)) / cell.height;
  assert.ok(Math.abs(verticalOffset) < 0.06, 'expected centered clue ink, got offset of ' + verticalOffset + ' cells');
});

test('Hint precomputes and replays a proved line without a popup', { timeout: 45_000 }, async (t) => {
  const site = await serveProject(t);
  const browser = await chromium.launch({ executablePath: process.env.SLITHERLINK_TEST_CHROMIUM });
  t.after(() => browser.close());
  const context = await browser.newContext({ colorScheme: 'light' });
  await context.route('**/*', (route) => route.request().url().startsWith(site) ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 2 });
    if (sessionStorage.getItem('slitherlink:playing')) return;
    // This Hard puzzle has both lines and crosses deducible by counting.
    const puzzle = { kind: 'square', rows: 5, cols: 5, clues: '.0..1.20..2..1.......11..', level: 4 };
    localStorage.setItem('slitherlink:game', JSON.stringify({ puzzle, marks: '0'.repeat(60), history: [] }));
    sessionStorage.setItem('slitherlink:playing', 'practice');
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await Promise.all([
    page.waitForEvent('worker', (worker) => new URL(worker.url()).pathname.endsWith('/js/hint-worker.js')),
    page.goto(site),
  ]);

  const hint = page.getByRole('button', { name: 'Hint', exact: true });
  const undo = page.locator('#undo');
  const preview = page.locator('#board .hint-preview');
  const toast = page.locator('#toast');
  const placed = page.locator('#board .edge.on, #board .cross.on');
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('slitherlink:game')));
  const readHint = async () => {
    // A stroked horizontal SVG line can have a zero-height layout box.
    await preview.waitFor({ state: 'attached' });
    const shown = await preview.evaluate((group) => {
      const line = group.querySelector('.hint-line');
      return {
        edge: group.dataset.hintEdge,
        drewLine: Boolean(line && getComputedStyle(line).stroke !== 'none'),
        drewCross: Boolean(group.querySelector('.hint-cross, .cross')),
      };
    });
    assert.equal(shown.drewLine, true);
    assert.equal(shown.drewCross, false);
    return shown.edge;
  };
  const before = await saved();
  assert.deepEqual(before.hintedEdges, []);

  await hint.click();
  const first = await readHint();
  assert.equal(first, '20');
  assert.equal(await toast.isVisible(), false);
  await preview.waitFor({ state: 'detached' });
  assert.equal(await toast.isVisible(), false);
  await hint.click();
  assert.equal(await readHint(), first);
  assert.equal(await placed.count(), 0);
  assert.equal(await undo.isDisabled(), true);
  assert.deepEqual(await saved(), { ...before, hintedEdges: [Number(first)] });

  const point = await page.locator('#board .edge').nth(Number(first)).evaluate((line) => {
    const x = (line.x1.baseVal.value + line.x2.baseVal.value) / 2;
    const y = (line.y1.baseVal.value + line.y2.baseVal.value) / 2;
    return new DOMPoint(x, y).matrixTransform(line.getScreenCTM()).toJSON();
  });
  await page.mouse.click(point.x, point.y);
  assert.equal(await preview.count(), 0);
  assert.equal(await placed.count(), 1);
  assert.equal(await undo.isEnabled(), true);
  const afterMove = await saved();
  assert.equal(afterMove.marks[Number(first)], '1');
  assert.equal(afterMove.history.length, 1);
  assert.deepEqual(afterMove.hintedEdges, [Number(first)]);
  await hint.click();
  const second = await readHint();
  assert.notEqual(second, first);
  const hintedEdges = (await saved()).hintedEdges;
  assert.equal(hintedEdges.length, 2);
  assert.deepEqual(new Set(hintedEdges), new Set([Number(first), Number(second)]));

  // A Very Hard puzzle with its tier 1–9 deductions already marked.
  await page.evaluate(() => {
    const puzzle = { kind: 'square', rows: 5, cols: 5, clues: '.2..23.2.311.......1.2..3', level: 5 };
    const marks = '000000000010000000100000011220000000220000000212100000212111';
    localStorage.setItem('slitherlink:game', JSON.stringify({ puzzle, marks, history: [] }));
  });
  await page.reload();
  await page.locator('#caption').filter({ hasText: 'Very hard' }).waitFor();
  await hint.click();
  assert.equal(await readHint(), '0');
  assert.equal(await toast.isVisible(), false);
  await preview.waitFor({ state: 'detached' });
  assert.equal(await toast.isVisible(), false);
  assert.equal(await undo.isDisabled(), true);

  const almostSolved = await saved();
  assert.deepEqual(almostSolved.hintedEdges, [0]);
  // Carry forward the hint on this puzzle and leave only that line unplaced.
  almostSolved.marks = '022112112212111211112121211222121222222121112212121121212111';
  await page.evaluate((data) => {
    localStorage.setItem('slitherlink:game', JSON.stringify(data));
  }, almostSolved);
  await page.reload();
  await hint.click();
  assert.equal(await readHint(), '0');
  assert.deepEqual((await saved()).hintedEdges, [0]);
  await page.keyboard.press('q');
  await page.locator('#solved-hints').filter({ hasText: 'Hints used · 1' }).waitFor();
  assert.deepEqual(errors, []);
});

async function checkArtwork(page, filename) {
  const artwork = await page.evaluate(async () => {
    const style = getComputedStyle(document.body, '::before');
    const url = style.backgroundImage.match(/url\("([^"]+)"\)/)?.[1];
    const image = new Image();
    if (url) {
      image.src = url;
      await image.decode();
    }
    return {
      url,
      imageWidth: image.naturalWidth,
      bottom: style.bottom,
      width: parseFloat(style.width),
      viewportWidth: document.documentElement.clientWidth,
      backgroundSize: style.backgroundSize.split(',').at(-1).trim(),
      backgroundPosition: style.backgroundPosition.split(',').at(-1).trim(),
    };
  });
  assert.ok(artwork.url && artwork.imageWidth > 0, filename + ' loads');
  assert.equal(new URL(artwork.url).pathname, projectPath + 'img/' + filename);
  return artwork;
}

async function checkRomaArtwork(page) {
  const artwork = await checkArtwork(page, 'roma.jpg');
  assert.equal(artwork.backgroundSize, '100% auto');
  assert.equal(artwork.backgroundPosition, '50% 100%');
  assert.equal(artwork.bottom, '0px');
  assert.equal(artwork.width, artwork.viewportWidth);
}

test('the theme menu stacks vertically and artwork themes follow their preferences across pages', { timeout: 45_000 }, async (t) => {
  const site = await serveProject(t);
  const browser = await chromium.launch({ executablePath: process.env.SLITHERLINK_TEST_CHROMIUM });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 320, height: 740 }, colorScheme: 'light' });
  await context.route('**/*', (route) => route.request().url().startsWith(site) ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(site);

  async function saveTheme(theme) {
    await page.evaluate((choice) => {
      const prefs = JSON.parse(localStorage.getItem('slitherlink:prefs') || '{}');
      localStorage.setItem('slitherlink:prefs', JSON.stringify({ ...prefs, theme: choice }));
    }, theme);
  }

  await saveTheme('piazza');
  await page.reload();
  await page.locator('#new-game').filter({ hasText: 'Nuova partita' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'roma');
  assert.equal(await page.locator('html').getAttribute('lang'), 'it');

  await page.locator('#menu-button').click();
  const options = await page.getByRole('menuitemradio').evaluateAll((buttons) => buttons.map((button) => {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    return { theme: button.dataset.themeChoice, left, right, top, bottom };
  }));
  assert.deepEqual(options.map((option) => option.theme), ['light', 'dark', 'kanagawa', 'roma', 'garden']);
  for (let i = 0; i < options.length; i++) {
    const { left, right, top, bottom } = options[i];
    assert.equal(left, options[0].left);
    assert.ok(left >= 0 && right <= 320 && right > left && bottom > top);
    if (i > 0) assert.ok(top >= options[i - 1].bottom);
  }

  const roma = page.getByRole('menuitemradio', { name: 'Roma', exact: true });
  assert.equal(await roma.getAttribute('aria-checked'), 'true');
  await page.locator('[data-theme-choice="light"]').click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await roma.click();
  assert.equal(await page.locator('#new-game').textContent(), 'Nuova partita');
  await checkRomaArtwork(page);

  await page.locator('a[data-i18n="menu.difficulty"]').click();
  await page.locator('#stairs .stairs-row').first().waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'it');
  assert.notEqual(await page.locator('h1').textContent(), 'Difficulty tiers');
  await checkRomaArtwork(page);

  await page.locator('.back').click();
  await page.locator('#new-game').filter({ hasText: 'Nuova partita' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'it');

  await page.locator('#menu-button').click();
  const garden = page.getByRole('menuitemradio', { name: 'Tuin', exact: true });
  await garden.click();
  assert.equal(await garden.getAttribute('data-theme-choice'), 'garden');
  assert.equal(await garden.getAttribute('aria-checked'), 'true');
  assert.equal(await page.locator('html').getAttribute('lang'), 'nl');
  assert.equal(await page.locator('#new-game').textContent(), 'Nieuwe puzzel');
  await checkArtwork(page, 'garden.jpg');

  await page.locator('a[data-i18n="menu.difficulty"]').click();
  await page.locator('#stairs .stairs-row').first().waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'nl');
  assert.equal(await page.locator('h1').textContent(), 'Technieken per moeilijkheidsgraad');
  await checkArtwork(page, 'garden.jpg');

  await page.locator('.back').click();
  await page.locator('#new-game').filter({ hasText: 'Nieuwe puzzel' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'nl');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'garden');

  for (const [retiredTheme, colorScheme] of [['memory', 'light'], ['december', 'dark'], ['day-night', 'light']]) {
    await page.emulateMedia({ colorScheme });
    await saveTheme(retiredTheme);
    await page.reload();
    await page.locator('#new-game').filter({ hasText: 'New game' }).waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'), colorScheme);
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  }
  assert.deepEqual(errors, []);
});

test('Quick taps on a zoomed phone draw edges without triggering double-tap zoom', { timeout: 45_000 }, async (t) => {
  const site = await serveProject(t);
  const browser = await chromium.launch({ executablePath: process.env.SLITHERLINK_TEST_CHROMIUM });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await context.route('**/*', (route) => route.request().url().startsWith(site) ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.addInitScript(() => {
    const puzzle = { kind: 'square', rows: 5, cols: 5, clues: '3' + '.'.repeat(24), level: 1 };
    localStorage.setItem('slitherlink:game', JSON.stringify({ puzzle, marks: '0'.repeat(60), history: [] }));
    sessionStorage.setItem('slitherlink:playing', 'practice');
    window.touchEnds = [];
    window.addEventListener('touchend', (ev) => window.touchEnds.push(ev.defaultPrevented));
  });
  await page.goto(site);
  await page.locator('#board .clue').waitFor();

  const cdp = await context.newCDPSession(page);
  const scale = () => page.evaluate(() => visualViewport.scale);
  await cdp.send('Input.synthesizePinchGesture', { x: 195, y: 400, scaleFactor: 2 });
  const zoomed = await scale();
  assert.ok(zoomed > 1.5, 'pinching should still zoom, got ' + zoomed);
  assert.equal(await page.locator('#board .edge.on').count(), 0, 'pinching should not draw');

  // Two edges of the same cell, tapped quickly one after the other.
  await page.evaluate(() => { window.touchEnds = []; });
  const points = await page.locator('#board .edge').evaluateAll((edges) => {
    const view = visualViewport;
    return edges.map((edge) => {
      const a = edge.getBoundingClientRect();
      return { x: a.x + a.width / 2 - view.offsetLeft, y: a.y + a.height / 2 - view.offsetTop };
    }).filter((p) => p.x > 20 && p.y > 20 && p.x < view.width - 20 && p.y < view.height - 20).slice(0, 2);
  });
  assert.equal(points.length, 2);
  for (const point of points) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  assert.equal(await page.locator('#board .edge.on').count(), 2);
  assert.equal(await page.locator('#board .edge.on').count(), 2);
  assert.deepEqual(await page.evaluate(() => window.touchEnds), [true, true]);
  assert.equal(await scale(), zoomed);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction), 'manipulation');

  // Tapping the board still closes the menu although no click follows.
  await page.evaluate(() => document.querySelector('#menu-button').click());
  await page.evaluate(() => document.querySelector('#board').dispatchEvent(
    new Event('touchend', { bubbles: true, cancelable: true })));
  assert.equal(await page.locator('#menu-list').isHidden(), true);
});
