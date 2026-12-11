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

async function checkRomaArtwork(page) {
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
  assert.ok(artwork.url && artwork.imageWidth > 0, 'the Roma print loads');
  assert.equal(new URL(artwork.url).pathname, projectPath + 'img/roma.jpg');
  assert.equal(artwork.backgroundSize, '100% auto');
  assert.equal(artwork.backgroundPosition, '50% 100%');
  assert.equal(artwork.bottom, '0px');
  assert.equal(artwork.width, artwork.viewportWidth);
}

test('the theme menu stacks vertically and Roma follows its saved preference across pages', { timeout: 45_000 }, async (t) => {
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
  assert.deepEqual(options.map((option) => option.theme), ['light', 'dark', 'kanagawa', 'roma']);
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
