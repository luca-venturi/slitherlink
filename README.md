# Slitherlink

A clean, static website to play Slitherlink, with a puzzle generator and a graded
solver. The algorithms are written in **Python** (`python/`, the readable reference
you can test locally) and ported line by line to **JavaScript** (`js/engine/`),
which the website runs in a Web Worker. Tests check that both produce the same
puzzles for the same seed.

## Play locally

The site has no build step, but it uses ES modules and a Web Worker, so it must be
served over HTTP (opening `index.html` as a file will not work):

```bash
cd slitherlink-website
python3 -m http.server 8000
```

Open <http://localhost:8000>. From VS Code (remote): the *Ports* panel will offer to
forward port 8000; open the forwarded address in your browser.

## Put it online

Any static host works; the site is just files. Recommended: **GitHub Pages** (free).

1. Create a GitHub repository and push this folder to it.
2. Repository *Settings → Pages → Build and deployment*: "Deploy from a branch",
   branch `main`, folder `/ (root)`.
3. After a minute the game is live at `https://<user>.github.io/<repo>/`.

Alternatives: Cloudflare Pages or Netlify (no build command, publish directory = the
repository root). The empty `.nojekyll` file tells GitHub Pages to serve files as-is.

## How to play

* **Click** an edge: empty → line → × → empty. **Right-click** cycles backwards.
* After clicking, **arrow keys** move the selected edge like a pen along the grid
  (the small ring shows the end it moves from). **Q** draws a line, **W** marks ×
  (press again to erase), **Backspace/Delete** erases, **Ctrl/⌘+Z** undoes.
* Only lines count: the puzzle is solved when the lines form one loop matching
  every number. Crosses are notes for yourself.
* **Hint** briefly previews a missing line using the lowest tier that can prove
  one at the puzzle's difficulty. Your marks stay in place, and the same board
  position gives the same hint. On Very Hard, Tier 10 can prove a line by ruling
  out every valid completion with an × on that edge. If the search reaches its
  limit, the game gives no move. The solved screen counts each hinted line once.
* Two kinds of puzzle:
  * **Daily**: one per shape, size and difficulty, generated when the site opens.
    Its seed depends only on the local date, so everyone gets the same puzzle on the
    same day; it changes at local midnight. The site opens on today's 10×10 Medium
    daily.
  * **Practice**: a random puzzle generated on the fly.
* Reloading the page (or coming back from the Difficulty page) shows the game you
  were playing, with its progress.
* In **New game**, choose Daily or Practice, a size, a difficulty from 1 to 5,
  and a shape (Squares, Hexagons, or Cairo pentagons). The Cairo sizes 7×7,
  10×10 and 15×15 contain 50, 98 and 242 pentagons, respectively. Squares and
  Hexagons also come in 20×20. Practice links record the underlying grid size
  (for example, `#cairo-7x7-3-123456` opens a 98-pentagon Cairo puzzle).
* Every board has the cell size of a 10×10 board fitted to the window, so bigger
  boards scroll between the header and the buttons (the keyboard pen keeps the
  selected edge in view).
* The top-right menu opens the Rules, Commands, Difficulty page, and theme
  picker. Light and Dark use English. The artwork themes change the page language
  to Japanese (Kanagawa), Italian (Roma), or Dutch (Tuin).
* Progress (today's dailies and the practice game, kept separately), settings,
  theme and the stock of ready puzzles are kept in the browser (localStorage).

## Project layout

```
index.html, css/style.css     the page (themes are CSS custom properties)
css/art-themes.css            artwork backgrounds and palettes shared with the Difficulty page
js/app.js                     page controller: buttons, menu, overlays, daily/practice, storage, links
js/daily.js                   daily seeds, and which puzzles the stock keeps ready (no page code)
js/i18n.js                    game text in English, Japanese, Italian, and Dutch
docs/difficulty.html          the difficulty tiers, with examples checked by the solver
img/                          background artwork
favicon.svg                   tab icon: 輪 (wa, "ring, loop"), outlined from Noto Sans CJK JP Bold
js/board.js                   SVG board: drawing, mouse/touch/keyboard input
js/game.js                    a game: marks, undo history, solved check
js/generator-client.js        a stock of ready puzzles, made by a few workers in the background
js/worker.js                  generates puzzles off the main thread
js/puzzles.js                 10 prebuilt puzzles, a fallback if no puzzle can be generated
js/engine/                    JS port of the Python engine (grids, rng, loops, solver, generator)
python/slitherlink/           the engine (reference implementation)
python/tests/                 unit tests, brute-force cross-check, Python/JS parity
tools/engine-cli.mjs          runs the JS engine from Node (used by the parity tests)
tools/check-tiers.mjs         checks the examples of docs/difficulty.html against the solver
tools/web.test.mjs            tests of the browser code that need no browser (node --test)
```

## The Python engine

Requires Python 3.8+ and nothing else. From `python/`:

```bash
python3 -m slitherlink generate --size 7 --level 3 --seed 42 --solution   # print a puzzle
python3 -m slitherlink grade "square:5x5:.23..2...11.1..023.1.0..0"         # its difficulty
python3 -m slitherlink solve "square:5x5:.23..2...11.1..023.1.0..0" --level 1
python3 -m slitherlink bank 5x5:1 7x7:2 10x10:3 --out puzzles.json          # many puzzles
python3 -m unittest discover -s tests -v       # ~10 s, all tests (JS ones too, via Node)
```

```python
from slitherlink import generate, grade
p = generate("square", 10, 10, level=4, seed=7)
print(p.render())             # the puzzle as text
print(p.render(p.solution))   # its solution
grade(p.grid, p.clues)        # -> 4
```

Where to start reading: `grids.py` (boards as planar graphs: dots, edges, cells,
corners), `solver.py` (one documented method per technique), `generator.py`.

### Difficulty levels (proposal; levels 4 and 5 follow your definition)

Each level uses all techniques of the levels below. The *difficulty of a puzzle*
is the smallest level whose techniques solve it, and the generator only keeps a
puzzle if the level below fails on it.

| Level | Techniques added | In the code |
|---|---|---|
| 1 Very easy | Counting, one clue or one dot at a time: a satisfied number crosses its other sides, a number with exactly enough open sides fills them, a dot has 0 or 2 lines. | `_count_face`, `_count_dot` |
| 2 Easy | Corner patterns: what the two edges meeting at a dot can be ("both or neither", "exactly one", ...), passed between a number and the dots around it. This covers 3/1/2 in a corner, lines entering a 3 or a 1, diagonal 3s, chains of 2s. Plus: never close a small loop (at most 12 edges, `SMALL_LOOP`) early. | `_complete`, `_no_premature_loops` |
| 3 Medium | Inside/outside shading: cells across a line differ, across a × match, the border is outside, and a number counts its neighbours of the other shade. | `_shade_edge`, `_shade_face` |
| 4 Hard | (1) Chains of implications of any length mixing lines, shading and loop closure (two edges that would together close the loop early cannot both be lines) ("if this edge is a line, then that cell is inside, then ...; contradiction"), computed as 2-SAT reasoning. (2) Global loop tracking: no loop of any length closes early, the loop never uses a dead-end corridor, all lines must connect, the inside and the outside must each stay in one piece. | `_chains`, `_global_rules`, `_no_premature_loops` |
| 5 Very hard | Trial and error: logic (levels 1–4) gets stuck, and backtracking is needed. | `search` |

These definitions live in `solver.py`, so they are easy to adjust. `docs/difficulty.html`
shows them as tiers, with small examples that the page checks against the solver.

### How a puzzle is generated

1. Grow a random loop (the hidden solution): colour cells inside/outside while
   keeping the inside connected, the outside connected to the border, and no dot
   touched twice. Loops that leave a big empty area are discarded.
2. Start with no numbers; run the solver of the target level; whenever it is stuck,
   reveal the number of a random cell next to an undecided edge.
3. Hide every number that the target level does not need (random order).
4. Keep the puzzle only if the level below cannot solve it; otherwise retry.
5. Very hard: from a minimal Hard puzzle, hide a few more numbers while a
   backtracking search proves the solution is still unique.

Every deduction is sound, so a puzzle solved by the solver has exactly one solution.
The tests also confirm uniqueness on small boards with an independent brute-force
solver.

### Browser engine = Python engine

`js/engine/*.js` mirrors `python/slitherlink/*.py` function by function and uses the
same random number generator (Mulberry32, integer arithmetic only), so the same seed
gives the same puzzle in both languages. `python/tests/test_parity.py` runs the JS
engine through Node.js (skipped if `node` is not installed) and compares random
numbers, board structures, solver marks at every level, grades and generated
puzzles.

The browser code is tested too, without a browser: `tools/web.test.mjs` (run by
`python/tests/test_web.py`) checks the daily seeds, the stock targets, the puzzle
stock with fake workers, and that every interface string exists in all four languages.
A fingerprint test fails when the generator's output changes, as a reminder to bump
`STORE_VERSION`.

To run the web tests and the Chromium regression test, install the test
dependencies with `npm ci`, run `npx playwright install chromium`, then run
`npm test`. The browser tests start Cairo games with pre-Cairo scripts available
at their old URLs and check that themes and languages apply across both pages.

When publishing changes to the game scripts, bump the `?v=` value on the app
script in `index.html`, its module imports and worker URL in `js/`, and the
corresponding script URLs on the Difficulty page. This keeps GitHub Pages
caches from mixing releases.

Most boards generate in under a second. The largest boards on Hard and Very
hard can take several seconds. To let players start a new game immediately, the
page keeps a stock of ready puzzles, made in the background by
up to 4 workers as soon as the site opens: all 55 of today's dailies, one practice
puzzle for every size and difficulty of the selected shape, and two for the
selected one (one to play now, one for later). Quick puzzles are made first, then
the slowest ones. A puzzle taken from the stock is replaced right away, and one
that is not ready yet is made at once by an extra worker. The stock is kept in the
browser, so only the first opening of the day makes the dailies, and a reload finds
everything ready. **When the generator changes, bump `STORE_VERSION` in
`js/generator-client.js`**, so that browsers drop puzzles made by the old one.

## Credits

- **Kanagawa** uses Katsushika Hokusai’s *Under the Wave off Kanagawa*, about
  1830–32, from *Thirty-six Views of Mount Fuji*. The Metropolitan Museum of Art
  scan is from the H. O. Havemeyer Collection, object 45434 (Open Access, CC0).
- **Roma** uses Giovanni Battista Piranesi’s *Parte di ampio magnifico Porto
  all’uso degli antichi Romani*, ca. 1749–50. The Metropolitan Museum of Art,
  object 338737 (Open Access, CC0).
  [The Met collection](https://www.metmuseum.org/art/collection/search/338737)
- **Tuin** uses a detail from the central panel of Hieronymus Bosch’s
  *The Garden of Earthly Delights* (ca. 1500), held by the Museo del Prado.
  [Public-domain reproduction](https://commons.wikimedia.org/wiki/File:The_Garden_of_Earthly_Delights_by_Bosch_High_Resolution.jpg)

Cormorant Garamond, Jost, Shippori Mincho and Zen Kaku Gothic New are from Google
Fonts (SIL Open Font License).
The tab icon's 輪 is outlined from Noto Sans CJK JP Bold (SIL Open Font License).
