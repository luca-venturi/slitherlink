// The state of one game: the puzzle, the player's marks, hints and undo history.
import { makeGrid, OUTSIDE } from './engine/grids.js?v=13';

export const EMPTY = 0;
export const LINE = 1;
export const CROSS = 2;

export function parseClues(text) {
  return Array.from(text, (ch) => (ch === '.' ? null : Number(ch)));
}

export class Game {
  // puzzle: { kind, rows, cols, clues: '..3.2..', level?, seed? }
  constructor(puzzle) {
    this.puzzle = puzzle;
    this.grid = makeGrid(puzzle.kind, puzzle.rows, puzzle.cols);
    this.clues = parseClues(puzzle.clues);
    if (this.clues.length !== this.grid.numFaces) throw new Error('clues do not match the board');
    this.marks = new Uint8Array(this.grid.numEdges);
    this.history = []; // [edge, before, after] or { reset: Uint8Array(before) }
    this.hintedEdges = new Set();
    this.solved = false;
  }

  // Change one edge. Returns true if something changed.
  set(e, value) {
    if (this.solved) return false;
    const before = this.marks[e];
    if (before === value) return false;
    this.marks[e] = value;
    this.history.push([e, before, value]);
    this.solved = this.checkSolved();
    return true;
  }

  // Clicking cycles empty -> line -> cross -> empty (dir = -1 goes backwards).
  cycle(e, dir = 1) {
    return this.set(e, (this.marks[e] + (dir > 0 ? 1 : 2)) % 3);
  }

  // Q / W: set a mark, or clear it if it is already there.
  toggle(e, value) {
    return this.set(e, this.marks[e] === value ? EMPTY : value);
  }

  undo() {
    if (this.solved || !this.history.length) return null;
    const action = this.history.pop();
    if (Array.isArray(action)) {
      this.marks[action[0]] = action[1];
      return [action[0]];
    }
    this.marks.set(action.reset);
    return null; // everything may have changed
  }

  reset() {
    if (this.solved || this.marks.every((m) => m === EMPTY)) return false;
    this.history.push({ reset: this.marks.slice() });
    this.marks.fill(EMPTY);
    return true;
  }

  get canUndo() {
    return !this.solved && this.history.length > 0;
  }

  get isEmpty() {
    return this.marks.every((m) => m === EMPTY);
  }

  // Each revealed edge counts once for this puzzle, including after undo or reset.
  recordHint(edge) {
    if (!Number.isInteger(edge) || edge < 0 || edge >= this.grid.numEdges || this.hintedEdges.has(edge)) return false;
    this.hintedEdges.add(edge);
    return true;
  }

  get hintsUsed() {
    return this.hintedEdges.size;
  }

  // One closed loop that satisfies every clue. Crosses play no role.
  checkSolved() {
    const { grid, marks } = this;
    for (let f = 0; f < grid.numFaces; f++) {
      const k = this.clues[f];
      if (k === null) continue;
      let n = 0;
      for (const e of grid.faceEdges[f]) if (marks[e] === LINE) n++;
      if (n !== k) return false;
    }
    let start = -1;
    let total = 0;
    for (let e = 0; e < grid.numEdges; e++) {
      if (marks[e] === LINE) {
        total++;
        if (start < 0) start = e;
      }
    }
    if (!total) return false;
    for (let v = 0; v < grid.numVertices; v++) {
      let d = 0;
      for (const e of grid.vertexEdges[v]) if (marks[e] === LINE) d++;
      if (d !== 0 && d !== 2) return false;
    }
    let length = 0;
    let e = start;
    let v = grid.edgeVertices[start][0];
    for (;;) {
      length++;
      const [a, b] = grid.edgeVertices[e];
      v = a === v ? b : a;
      const next = grid.vertexEdges[v].find((x) => x !== e && marks[x] === LINE);
      if (next === start) break;
      e = next;
    }
    return length === total;
  }

  // 'plain' | 'done' (exactly k lines) | 'error' (too many lines, or too many crosses)
  clueStatus(f) {
    const k = this.clues[f];
    if (k === null) return 'plain';
    let lines = 0;
    let open = 0;
    for (const e of this.grid.faceEdges[f]) {
      if (this.marks[e] === LINE) lines++;
      else if (this.marks[e] === EMPTY) open++;
    }
    if (lines > k || lines + open < k) return 'error';
    // A 0 only counts as done once all its sides are crossed out.
    return lines === k && (k > 0 || open === 0) ? 'done' : 'plain';
  }

  // A dot with more than two lines is an error (the loop cannot branch).
  dotError(v) {
    let d = 0;
    for (const e of this.grid.vertexEdges[v]) if (this.marks[e] === LINE) d++;
    return d > 2;
  }

  // Faces inside the loop: those that cannot reach the border without crossing a line.
  insideFaces() {
    const { grid, marks } = this;
    const outside = new Uint8Array(grid.numFaces);
    const stack = [];
    for (let e = 0; e < grid.numEdges; e++) {
      const [f, g] = grid.edgeFaces[e];
      if (g === OUTSIDE && marks[e] !== LINE && !outside[f]) {
        outside[f] = 1;
        stack.push(f);
      }
    }
    while (stack.length) {
      const f = stack.pop();
      grid.faceEdges[f].forEach((e, i) => {
        const h = grid.faceNeighbors[f][i];
        if (h !== OUTSIDE && marks[e] !== LINE && !outside[h]) {
          outside[h] = 1;
          stack.push(h);
        }
      });
    }
    return Array.from(outside, (o) => !o);
  }

  // ---- persistence -------------------------------------------------------
  toJSON() {
    return {
      puzzle: this.puzzle,
      marks: Array.from(this.marks).join(''),
      history: this.history.slice(-500).map((a) => (Array.isArray(a) ? a : { reset: Array.from(a.reset).join('') })),
      hintedEdges: [...this.hintedEdges],
    };
  }

  static fromJSON(data) {
    const game = new Game(data.puzzle);
    if (typeof data.marks === 'string' && data.marks.length === game.marks.length) {
      game.marks = Uint8Array.from(data.marks, Number);
    }
    if (Array.isArray(data.history)) {
      game.history = data.history
        .map((a) => (Array.isArray(a) ? a : { reset: Uint8Array.from(a.reset, Number) }))
        .filter((a) => (Array.isArray(a) ? a[0] < game.marks.length : a.reset.length === game.marks.length));
    }
    if (Array.isArray(data.hintedEdges)) {
      for (const edge of data.hintedEdges) game.recordHint(edge);
    }
    game.solved = game.checkSolved();
    return game;
  }
}
