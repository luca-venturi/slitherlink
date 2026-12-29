// SVG view of a board: draws dots, clues and marks, and turns pointer input
// into actions. Works for any planar grid.
import { EMPTY, LINE, CROSS } from './game.js?v=16';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PAD = 0.6; // margin around the board, in edge lengths
const CROSS_SIZE = 0.08;
const DOT_RADIUS = 0.045;
const CLUE_SIZE = 0.46;
const HINT_DURATION = 1200;

// The board's extent in edge lengths, margin included: { minX, minY, w, h }.
export function extent(grid) {
  const xs = grid.coords.map((p) => p[0]);
  const ys = grid.coords.map((p) => p[1]);
  const minX = Math.min(...xs) - PAD;
  const minY = Math.min(...ys) - PAD;
  return { minX, minY, w: Math.max(...xs) - minX + PAD, h: Math.max(...ys) - minY + PAD };
}

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

function crossPath(x, y, size) {
  return `M${x - size} ${y - size}L${x + size} ${y + size}M${x - size} ${y + size}L${x + size} ${y - size}`;
}

function distanceToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export class BoardView {
  // options.interactive: listen to the pointer; options.onCycle(edge, dir);
  // options.statuses: dim satisfied clues and flag errors (default true).
  constructor(svg, options = {}) {
    this.svg = svg;
    this.interactive = options.interactive !== false;
    this.statuses = options.statuses !== false;
    this.onCycle = options.onCycle || (() => {});
    this.game = null;
    this.selected = -1; // selected edge
    this.head = -1; // the end of the selected edge that arrow keys move from
    this.locked = false;
    this.hintEl = null;
    this.hintTimer = null;
    this.touches = new Set(); // active touch pointers
    this.tap = null; // { id, x, y } for a touch that may become a tap
    if (this.interactive) {
      svg.addEventListener('pointerup', (ev) => this.pointerUp(ev));
      svg.addEventListener('pointercancel', (ev) => this.pointerUp(ev, true));
      svg.addEventListener('pointerdown', (ev) => this.pointerDown(ev));
      svg.addEventListener('pointermove', (ev) => this.pointerMove(ev));
      // On a zoomed page iOS Safari takes two quick taps for a double tap and zooms
      // out, and it does not always honour touch-action. Cancelling touchend stops
      // that; pinching and scrolling are untouched. No click event follows a tap.
      svg.addEventListener('touchend', (ev) => {
        if (ev.cancelable) ev.preventDefault();
      }, { passive: false });
      svg.addEventListener('pointerleave', () => this.setHover(-1));
      svg.addEventListener('contextmenu', (ev) => ev.preventDefault());
    }
  }

  // ---- drawing -------------------------------------------------------------
  load(game) {
    this.clearHint();
    this.game = game;
    this.selected = -1;
    this.head = -1;
    const g = game.grid;
    const svg = this.svg;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const { minX, minY, w, h } = extent(g);
    svg.setAttribute('viewBox', `${minX} ${minY} ${w} ${h}`);
    this.width = w; // in edge lengths
    this.height = h;

    const layer = (cls) => el('g', { class: cls }, svg);
    const faces = layer('faces');
    // Squares read well with dots only; other shapes need faint cell outlines.
    if (g.kind !== 'square') {
      const d = g.edgeVertices.map(([a, b]) => `M${g.coords[a].join(' ')}L${g.coords[b].join(' ')}`).join('');
      el('path', { class: 'guide', d }, layer('guides'));
    }
    const cursor = layer('cursor');
    const edges = layer('edges');
    const crosses = layer('crosses');
    const dots = layer('dots');
    const clues = layer('clues');
    const top = layer('cursor-top');

    this.faceEls = g.faceVertices.map((cycle) => el('polygon', {
      class: 'face',
      points: cycle.map((v) => g.coords[v].join(',')).join(' '),
    }, faces));

    this.hoverEl = el('line', { class: 'hover' }, cursor);
    this.selectEl = el('line', { class: 'select' }, cursor);
    this.headEl = el('circle', { class: 'head', r: 0.11 }, top);
    this.setHover(-1);

    this.edgeEls = [];
    this.crossEls = [];
    g.edgeVertices.forEach(([a, b]) => {
      const [x1, y1] = g.coords[a];
      const [x2, y2] = g.coords[b];
      this.edgeEls.push(el('line', { class: 'edge', x1, y1, x2, y2 }, edges));
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      this.crossEls.push(el('path', {
        class: 'cross',
        d: crossPath(mx, my, CROSS_SIZE),
      }, crosses));
    });

    this.dotEls = g.coords.map(([cx, cy]) => el('circle', { class: 'dot', cx, cy, r: DOT_RADIUS }, dots));

    this.clueEls = game.clues.map((k, f) => {
      if (k === null) return null;
      const [x, y] = g.faceCenter(f);
      // Lining digits rise about 0.7 em above their alphabetic baseline.
      const text = el('text', { class: 'clue', x, y, dy: '0.35em', 'font-size': CLUE_SIZE }, clues);
      text.textContent = String(k);
      return text;
    });

    this.locked = game.solved;
    this.refresh();
  }

  refresh() {
    const g = this.game.grid;
    for (let e = 0; e < g.numEdges; e++) this.drawEdge(e);
    for (let f = 0; f < g.numFaces; f++) this.drawClue(f);
    for (let v = 0; v < g.numVertices; v++) this.drawDot(v);
    this.showInside(this.game.solved);
    this.drawSelection();
  }

  // Redraw some edges and everything that depends on them.
  refreshEdges(list) {
    if (!list) return this.refresh();
    const g = this.game.grid;
    for (const e of list) {
      this.drawEdge(e);
      for (const f of g.edgeFaces[e]) if (f >= 0) this.drawClue(f);
      for (const v of g.edgeVertices[e]) this.drawDot(v);
    }
    this.showInside(this.game.solved);
    return undefined;
  }

  drawEdge(e) {
    const m = this.game.marks[e];
    this.edgeEls[e].classList.toggle('on', m === LINE);
    this.crossEls[e].classList.toggle('on', m === CROSS);
  }

  drawClue(f) {
    const text = this.clueEls[f];
    if (!text || !this.statuses) return;
    const status = this.game.clueStatus(f);
    text.classList.toggle('done', status === 'done');
    text.classList.toggle('error', status === 'error');
  }

  drawDot(v) {
    this.dotEls[v].classList.toggle('error', this.game.dotError(v));
  }

  showInside(on) {
    const inside = on ? this.game.insideFaces() : null;
    this.faceEls.forEach((poly, f) => poly.classList.toggle('inside', !!(inside && inside[f])));
    this.svg.classList.toggle('is-solved', !!on);
  }

  setLocked(locked) {
    this.locked = locked;
    if (locked) {
      this.clearHint();
      this.setHover(-1);
    }
    this.drawSelection();
  }

  // ---- hint preview --------------------------------------------------------
  clearHint() {
    clearTimeout(this.hintTimer);
    this.hintTimer = null;
    this.hintEl?.remove();
    this.hintEl = null;
  }

  showHint(edge) {
    this.clearHint();
    if (this.locked || this.game?.marks[edge] !== EMPTY) return false;

    // A fresh group restarts the preview even when the hinted edge is the same.
    const hint = el('g', {
      class: 'hint-preview', 'aria-hidden': 'true', 'data-hint-edge': edge,
    }, this.svg);
    hint.style.setProperty('--hint-duration', `${HINT_DURATION}ms`);
    this.placeLine(el('line', { class: 'hint-highlight' }, hint), edge);
    this.placeLine(el('line', { class: 'hint-line' }, hint), edge);

    this.hintEl = hint;
    hint.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.hintTimer = setTimeout(() => this.clearHint(), HINT_DURATION);
    return true;
  }

  // ---- selection -----------------------------------------------------------
  placeLine(line, e) {
    if (e < 0) {
      line.setAttribute('visibility', 'hidden');
      return;
    }
    const g = this.game.grid;
    const [a, b] = g.edgeVertices[e];
    line.setAttribute('x1', g.coords[a][0]);
    line.setAttribute('y1', g.coords[a][1]);
    line.setAttribute('x2', g.coords[b][0]);
    line.setAttribute('y2', g.coords[b][1]);
    line.setAttribute('visibility', 'visible');
  }

  setHover(e) {
    this.hovered = e;
    this.placeLine(this.hoverEl, this.locked ? -1 : e);
  }

  select(e, head = -1) {
    const g = this.game.grid;
    this.selected = e;
    this.head = e < 0 ? -1 : (head >= 0 ? head : g.edgeVertices[e][1]);
    this.drawSelection();
  }

  clearSelection() {
    this.select(-1);
  }

  // Scroll the selected edge into view (keyboard play on a board bigger than the window).
  revealSelected() {
    if (this.selected >= 0) this.selectEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  drawSelection() {
    const e = this.locked ? -1 : this.selected;
    this.placeLine(this.selectEl, e);
    if (e < 0) {
      this.headEl.setAttribute('visibility', 'hidden');
    } else {
      const [x, y] = this.game.grid.coords[this.head];
      this.headEl.setAttribute('cx', x);
      this.headEl.setAttribute('cy', y);
      this.headEl.setAttribute('visibility', 'visible');
    }
  }

  // Arrow keys move the selection like a pen along the grid: to the edge that
  // leaves the head in direction (dx, dy); going backwards continues past the
  // other end of the edge.
  move(dx, dy) {
    const g = this.game.grid;
    if (this.selected < 0) {
      this.select(0);
      return;
    }
    const e = this.selected;
    const [a, b] = g.edgeVertices[e];
    const head = this.head;
    const tail = head === a ? b : a;
    const unit = (from, to) => {
      const x = g.coords[to][0] - g.coords[from][0];
      const y = g.coords[to][1] - g.coords[from][1];
      const n = Math.hypot(x, y) || 1;
      return [x / n, y / n];
    };
    const [ex, ey] = unit(tail, head);
    // Best edge leaving v in the arrow's direction; ties (hexagons) are broken
    // in favour of the current direction of travel.
    const pick = (v) => {
      let best = -1;
      let bestScore = -Infinity;
      for (const x of g.vertexEdges[v]) {
        if (x === e) continue;
        const [p, q] = g.edgeVertices[x];
        const [ux, uy] = unit(v, p === v ? q : p);
        const dot = ux * dx + uy * dy;
        const score = dot + 0.05 * (ux * ex + uy * ey);
        if (dot > 0.3 && score > bestScore + 1e-9) {
          bestScore = score;
          best = x;
        }
      }
      return best;
    };
    let from = ex * dx + ey * dy < -0.5 ? tail : head;
    let next = pick(from);
    if (next < 0) {
      from = from === head ? tail : head;
      next = pick(from);
    }
    if (next >= 0) {
      const [p, q] = g.edgeVertices[next];
      this.select(next, p === from ? q : p);
    }
  }

  // ---- pointer -------------------------------------------------------------
  toBoard(ev) {
    const matrix = this.svg.getScreenCTM();
    if (!matrix) return null;
    const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(matrix.inverse());
    return [pt.x, pt.y];
  }

  nearestEdge(ev) {
    const p = this.toBoard(ev);
    if (!p || !this.game) return { edge: -1 };
    const g = this.game.grid;
    const limit = ev.pointerType === 'touch' ? 0.48 : 0.42;
    let best = -1;
    let bestDist = limit;
    for (let e = 0; e < g.numEdges; e++) {
      const [a, b] = g.edgeVertices[e];
      const d = distanceToSegment(p[0], p[1], g.coords[a], g.coords[b]);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    if (best < 0) return { edge: -1 };
    const [a, b] = g.edgeVertices[best];
    const da = Math.hypot(p[0] - g.coords[a][0], p[1] - g.coords[a][1]);
    const db = Math.hypot(p[0] - g.coords[b][0], p[1] - g.coords[b][1]);
    return { edge: best, head: da < db ? a : b };
  }

  pointerDown(ev) {
    if (ev.pointerType === 'touch') {
      // Wait for the finger to lift: a second finger (pinch) or a move cancels.
      this.touches.add(ev.pointerId);
      this.tap = this.touches.size === 1 ? { id: ev.pointerId, x: ev.clientX, y: ev.clientY } : null;
      return;
    }
    if (ev.button !== 0 && ev.button !== 2) return;
    this.activate(ev, ev.button === 2 ? -1 : 1);
  }

  pointerUp(ev, cancelled = false) {
    if (ev.pointerType !== 'touch') return;
    this.touches.delete(ev.pointerId);
    const tap = this.tap;
    if (!tap || tap.id !== ev.pointerId) return;
    this.tap = null;
    if (cancelled || Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) > 10) return;
    this.activate({ clientX: tap.x, clientY: tap.y, pointerType: 'touch', preventDefault: () => ev.preventDefault() }, 1);
  }

  activate(ev, dir) {
    if (this.locked || !this.game) return;
    const { edge, head } = this.nearestEdge(ev);
    if (edge < 0) return;
    ev.preventDefault();
    this.select(edge, head);
    this.onCycle(edge, dir);
  }

  pointerMove(ev) {
    if (ev.pointerType !== 'mouse' || this.locked || !this.game) return;
    const { edge } = this.nearestEdge(ev);
    if (edge !== this.hovered) this.setHover(edge);
  }
}
