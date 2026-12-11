// Slitherlink solver with graded techniques. Line-by-line port of
// python/slitherlink/solver.py - read that file for the full explanations.
//
//   1 very easy  counting (clues, dots)
//   2 easy       corners + no premature small loops (at most SMALL_LOOP edges)
//   3 medium     inside/outside shading
//   4 hard       chains of implications (lines + shading + loop closure) + global
//                loop rules (including no premature loop of any length)
//   5 very hard  backtracking search
import { OUTSIDE } from './grids.js?v=12';

export const UNKNOWN = 0;
export const LINE = 1;
export const CROSS = 2;
export const IN = 1;
export const OUT = 2;
const ANY = 0b111;

export const VERY_EASY = 1;
export const EASY = 2;
export const MEDIUM = 3;
export const HARD = 4;
export const VERY_HARD = 5;
export const LEVEL_NAMES = ['', 'very easy', 'easy', 'medium', 'hard', 'very hard'];
export const SMALL_LOOP = 12; // levels 2-3 only stop loops of at most this many edges from closing

const POPCOUNT = new Uint8Array(256);
for (let i = 1; i < 256; i++) POPCOUNT[i] = POPCOUNT[i >> 1] + (i & 1);
const DOT_TOTALS = (1 << 0) | (1 << 2);

// Thrown (as unique objects, cheap: no stack traces) by the solver.
export const CONTRADICTION = { name: 'Contradiction' };
export const SEARCH_LIMIT = { name: 'SearchLimit' };

class Queue {
  constructor(size) {
    this.items = [];
    this.queued = new Uint8Array(size);
  }

  push(i) {
    if (!this.queued[i]) {
      this.queued[i] = 1;
      this.items.push(i);
    }
  }

  pop() {
    const i = this.items.pop();
    this.queued[i] = 0;
    return i;
  }

  copy() {
    const other = Object.create(Queue.prototype);
    other.items = this.items.slice();
    other.queued = this.queued.slice();
    return other;
  }
}

const QUEUES = ['qCountFaces', 'qCountDots', 'qCornerFaces', 'qCornerDots', 'qShadeEdges', 'qShadeFaces'];

export class Solver {
  constructor(grid, clues, level = HARD) {
    if (!(level >= VERY_EASY && level <= HARD)) throw new Error('solver levels are 1-4 (level 5 is search())');
    this.grid = grid;
    this.level = level;
    this.clues = clues.slice();
    this.edges = new Uint8Array(grid.numEdges);
    this.corner = new Uint8Array(grid.numCorners).fill(ANY);
    this.shade = new Uint8Array(grid.numFaces);
    this.deductions = [0, 0, 0, 0, 0];
    this.changes = 0;
    this.useChains = true; // search() turns the (costly) chains off
    const nf = grid.numFaces;
    const nv = grid.numVertices;
    const ne = grid.numEdges;
    this.qCountFaces = new Queue(nf);
    this.qCountDots = new Queue(nv);
    this.qCornerFaces = new Queue(nf);
    this.qCornerDots = new Queue(nv);
    this.qShadeEdges = new Queue(ne);
    this.qShadeFaces = new Queue(nf);
    for (let f = 0; f < nf; f++) if (this.clues[f] !== null) this.wakeClue(f);
    for (let v = 0; v < nv; v++) {
      this.qCountDots.push(v);
      if (level >= EASY) this.qCornerDots.push(v);
    }
    if (level >= MEDIUM) for (let e = 0; e < ne; e++) this.qShadeEdges.push(e);
  }

  // ---------------------------------------------------------------- marks
  copy() {
    const other = Object.create(Solver.prototype);
    other.grid = this.grid;
    other.level = this.level;
    other.clues = this.clues.slice();
    other.edges = this.edges.slice();
    other.corner = this.corner.slice();
    other.shade = this.shade.slice();
    other.deductions = this.deductions.slice();
    other.changes = this.changes;
    other.useChains = this.useChains;
    for (const name of QUEUES) other[name] = this[name].copy();
    return other;
  }

  addClue(f, k) {
    this.clues[f] = k;
    this.wakeClue(f);
    if (this.level >= EASY) for (const v of this.grid.faceVertices[f]) this.qCornerDots.push(v);
  }

  assume(e, value) {
    this.setEdge(e, value, 0);
  }

  wakeClue(f) {
    this.qCountFaces.push(f);
    if (this.level >= EASY) this.qCornerFaces.push(f);
    if (this.level >= MEDIUM) this.qShadeFaces.push(f);
  }

  setEdge(e, value, level) {
    const old = this.edges[e];
    if (old === value) return;
    if (old !== UNKNOWN) throw CONTRADICTION;
    this.edges[e] = value;
    this.deductions[level]++;
    this.changes++;
    const g = this.grid;
    const lv = this.level;
    for (const f of g.edgeFaces[e]) {
      if (f !== OUTSIDE && this.clues[f] !== null) {
        this.qCountFaces.push(f);
        if (lv >= EASY) this.qCornerFaces.push(f);
      }
    }
    for (const v of g.edgeVertices[e]) {
      this.qCountDots.push(v);
      if (lv >= EASY) this.qCornerDots.push(v);
    }
    if (lv >= MEDIUM) this.qShadeEdges.push(e);
  }

  setShade(f, value, level) {
    const old = this.shade[f];
    if (old === value) return;
    if (old !== UNKNOWN) throw CONTRADICTION;
    this.shade[f] = value;
    this.deductions[level]++;
    this.changes++;
    const g = this.grid;
    for (const e of g.faceEdges[f]) this.qShadeEdges.push(e);
    if (this.clues[f] !== null) this.qShadeFaces.push(f);
    for (const h of g.faceNeighbors[f]) {
      if (h !== OUTSIDE && this.clues[h] !== null) this.qShadeFaces.push(h);
    }
  }

  narrowCorner(c, allowed) {
    const old = this.corner[c];
    const now = old & allowed;
    if (now === old) return;
    if (!now) throw CONTRADICTION;
    this.corner[c] = now;
    this.changes++;
    const [f, v] = this.grid.corners[c];
    if (this.clues[f] !== null) this.qCornerFaces.push(f);
    this.qCornerDots.push(v);
  }

  // ------------------------------------------------------------ main loop
  propagate() {
    for (;;) {
      this.runQueues();
      if (this.level >= EASY && this.noPrematureLoops()) continue;
      if (this.level >= HARD && (this.globalRules() || (this.useChains && this.chains()))) continue;
      return this;
    }
  }

  runQueues() {
    const q1f = this.qCountFaces;
    const q1v = this.qCountDots;
    const q2f = this.qCornerFaces;
    const q2v = this.qCornerDots;
    const q3e = this.qShadeEdges;
    const q3f = this.qShadeFaces;
    for (;;) {
      if (q1f.items.length) this.countFace(q1f.pop());
      else if (q1v.items.length) this.countDot(q1v.pop());
      else if (q2v.items.length) this.cornerDot(q2v.pop());
      else if (q2f.items.length) this.cornerFace(q2f.pop());
      else if (q3e.items.length) this.shadeEdge(q3e.pop());
      else if (q3f.items.length) this.shadeFace(q3f.pop());
      else return;
    }
  }

  // ------------------------------------------------- level 1: counting
  countFace(f) {
    const k = this.clues[f];
    const edges = this.edges;
    const faceEdges = this.grid.faceEdges[f];
    let lines = 0;
    let unknown = 0;
    for (const e of faceEdges) {
      const s = edges[e];
      if (s === LINE) lines++;
      else if (s === UNKNOWN) unknown++;
    }
    if (lines > k || lines + unknown < k) throw CONTRADICTION;
    if (!unknown) return;
    let fill;
    if (lines === k) fill = CROSS;
    else if (lines + unknown === k) fill = LINE;
    else return;
    for (const e of faceEdges) if (edges[e] === UNKNOWN) this.setEdge(e, fill, VERY_EASY);
  }

  countDot(v) {
    const edges = this.edges;
    const vertexEdges = this.grid.vertexEdges[v];
    let lines = 0;
    let unknown = 0;
    for (const e of vertexEdges) {
      const s = edges[e];
      if (s === LINE) lines++;
      else if (s === UNKNOWN) unknown++;
    }
    if (lines > 2 || (lines === 1 && unknown === 0)) throw CONTRADICTION;
    if (!unknown) return;
    let fill;
    if (lines === 2) fill = CROSS;
    else if (unknown === 1) fill = lines === 1 ? LINE : CROSS;
    else return;
    for (const e of vertexEdges) if (edges[e] === UNKNOWN) this.setEdge(e, fill, VERY_EASY);
  }

  // ------------------------------------------------- level 2: corners, loops
  clueCornersAt(v) {
    const g = this.grid;
    return g.vertexCorners[v].filter((item) => this.clues[g.corners[item[0]][0]] !== null);
  }

  cornerDot(v) {
    this.complete(this.grid.vertexEdges[v], this.clueCornersAt(v), DOT_TOTALS);
  }

  cornerFace(f) {
    this.complete(this.grid.faceEdges[f], this.grid.faceCorners[f], 1 << this.clues[f]);
  }

  // Returns [free slots, completions (bitmasks over positions in edgeIds)].
  completions(edgeIds, corners, totals) {
    const edges = this.edges;
    const corner = this.corner;
    let known = 0;
    const free = [];
    for (let slot = 0; slot < edgeIds.length; slot++) {
      const s = edges[edgeIds[slot]];
      if (s === LINE) known |= 1 << slot;
      else if (s === UNKNOWN) free.push(slot);
    }
    const n = free.length;
    const result = [];
    for (let bits = 0; bits < 1 << n; bits++) {
      let full = known;
      for (let i = 0; i < n; i++) if ((bits >> i) & 1) full |= 1 << free[i];
      if (!((totals >> POPCOUNT[full]) & 1)) continue;
      let ok = true;
      for (const [c, sa, sb] of corners) {
        if (!((corner[c] >> (((full >> sa) & 1) + ((full >> sb) & 1))) & 1)) {
          ok = false;
          break;
        }
      }
      if (ok) result.push(full);
    }
    return [free, result];
  }

  complete(edgeIds, corners, totals) {
    const [free, completions] = this.completions(edgeIds, corners, totals);
    if (!completions.length) throw CONTRADICTION;
    let seenLine = 0;
    let seenCross = 0;
    const seenCorner = new Array(corners.length).fill(0);
    for (const full of completions) {
      seenLine |= full;
      seenCross |= ~full;
      for (let j = 0; j < corners.length; j++) {
        const [, sa, sb] = corners[j];
        seenCorner[j] |= 1 << (((full >> sa) & 1) + ((full >> sb) & 1));
      }
    }
    for (const slot of free) {
      if (!((seenLine >> slot) & 1)) this.setEdge(edgeIds[slot], CROSS, EASY);
      else if (!((seenCross >> slot) & 1)) this.setEdge(edgeIds[slot], LINE, EASY);
    }
    for (let j = 0; j < corners.length; j++) this.narrowCorner(corners[j][0], seenCorner[j]);
  }

  noPrematureLoops(includeLong = this.level >= HARD) {
    const g = this.grid;
    const edges = this.edges;
    const parent = new Int32Array(g.numVertices);
    for (let i = 0; i < parent.length; i++) parent[i] = i;
    const find = (x) => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    let total = 0;
    for (let e = 0; e < g.numEdges; e++) {
      if (edges[e] === LINE) {
        const [a, b] = g.edgeVertices[e];
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[ra] = rb;
        total++;
      }
    }
    if (!total) return false;
    const size = new Int32Array(g.numVertices);
    for (let e = 0; e < g.numEdges; e++) if (edges[e] === LINE) size[find(g.edgeVertices[e][0])]++;
    let progress = false;
    for (let e = 0; e < g.numEdges; e++) {
      if (edges[e] !== UNKNOWN) continue;
      const [a, b] = g.edgeVertices[e];
      const root = find(a);
      if (root !== find(b)) continue;
      const small = size[root] + 1 <= SMALL_LOOP;
      if (!small && !includeLong) continue;
      if (size[root] === total && this.closingSolves(e)) continue;
      this.setEdge(e, CROSS, small ? EASY : HARD);
      progress = true;
    }
    return progress;
  }

  closingSolves(...extra) {
    const g = this.grid;
    const edges = this.edges;
    for (let f = 0; f < g.numFaces; f++) {
      const k = this.clues[f];
      if (k === null) continue;
      let n = 0;
      for (const x of g.faceEdges[f]) if (extra.includes(x) || edges[x] === LINE) n++;
      if (n !== k) return false;
    }
    return true;
  }

  // ------------------------------------------------- level 3: shading
  shadeEdge(e) {
    const [f, h] = this.grid.edgeFaces[e];
    const sf = this.shade[f];
    const sh = h === OUTSIDE ? OUT : this.shade[h];
    const s = this.edges[e];
    if (s === UNKNOWN) {
      if (sf && sh) this.setEdge(e, sf !== sh ? LINE : CROSS, MEDIUM);
      return;
    }
    if (sf && sh) {
      if ((sf !== sh) !== (s === LINE)) throw CONTRADICTION;
    } else if (sf) {
      this.setShade(h, s === CROSS ? sf : 3 - sf, MEDIUM);
    } else if (sh) {
      this.setShade(f, s === CROSS ? sh : 3 - sh, MEDIUM);
    }
  }

  shadeFace(f) {
    if (this.shade[f] !== UNKNOWN) return;
    const k = this.clues[f];
    let nIn = 0;
    let nOut = 0;
    const neighbours = this.grid.faceNeighbors[f];
    for (const h of neighbours) {
      const s = h === OUTSIDE ? OUT : this.shade[h];
      if (s === IN) nIn++;
      else if (s === OUT) nOut++;
    }
    const m = neighbours.length;
    const canBeIn = nOut <= k && k <= m - nIn;
    const canBeOut = nIn <= k && k <= m - nOut;
    if (!canBeIn && !canBeOut) throw CONTRADICTION;
    if (!canBeIn) this.setShade(f, OUT, MEDIUM);
    else if (!canBeOut) this.setShade(f, IN, MEDIUM);
  }

  // ------------------------------------------------- level 4: global rules
  globalRules() {
    const before = this.changes;
    this.loopConnectivity();
    this.regionConnectivity(IN);
    this.regionConnectivity(OUT);
    return this.changes !== before;
  }

  loopConnectivity() {
    const g = this.grid;
    const edges = this.edges;
    const nv = g.numVertices;
    const disc = new Int32Array(nv).fill(-1);
    const low = new Int32Array(nv);
    const comp = new Int32Array(nv).fill(-1);
    const bridges = [];
    let time = 0;
    const stackV = [];
    const stackE = [];
    const stackI = [];
    for (let root = 0; root < nv; root++) {
      if (disc[root] !== -1) continue;
      disc[root] = low[root] = time++;
      comp[root] = root;
      stackV.push(root);
      stackE.push(-1);
      stackI.push(0);
      while (stackV.length) {
        const top = stackV.length - 1;
        const v = stackV[top];
        const parentEdge = stackE[top];
        const i = stackI[top];
        const incident = g.vertexEdges[v];
        if (i < incident.length) {
          stackI[top] = i + 1;
          const e = incident[i];
          if (e === parentEdge || edges[e] === CROSS) continue;
          const [a, b] = g.edgeVertices[e];
          const w = a === v ? b : a;
          if (disc[w] === -1) {
            disc[w] = low[w] = time++;
            comp[w] = root;
            stackV.push(w);
            stackE.push(e);
            stackI.push(0);
          } else if (disc[w] < low[v]) {
            low[v] = disc[w];
          }
        } else {
          stackV.pop();
          stackE.pop();
          stackI.pop();
          if (stackV.length) {
            const u = stackV[stackV.length - 1];
            if (low[v] < low[u]) low[u] = low[v];
            if (low[v] > disc[u]) bridges.push(parentEdge);
          }
        }
      }
    }
    let linePiece = -1;
    for (let e = 0; e < g.numEdges; e++) {
      if (edges[e] === LINE) {
        const piece = comp[g.edgeVertices[e][0]];
        if (linePiece === -1) linePiece = piece;
        else if (piece !== linePiece) throw CONTRADICTION;
      }
    }
    for (const e of bridges) this.setEdge(e, CROSS, HARD);
    if (linePiece !== -1) {
      for (let e = 0; e < g.numEdges; e++) {
        if (edges[e] === UNKNOWN && comp[g.edgeVertices[e][0]] !== linePiece) this.setEdge(e, CROSS, HARD);
      }
    }
  }

  regionConnectivity(color) {
    const g = this.grid;
    const edges = this.edges;
    const shade = this.shade;
    const nf = g.numFaces;
    const other = 3 - color;
    const beyond = nf;
    const usable = (x) => (x === beyond ? color === OUT : shade[x] !== other);

    let root;
    if (color === OUT) {
      root = beyond;
    } else {
      root = -1;
      for (let f = 0; f < nf; f++) {
        if (shade[f] === IN) {
          root = f;
          break;
        }
      }
      if (root === -1) return;
    }

    const adjacency = Array.from({ length: nf + 1 }, () => []);
    for (let e = 0; e < g.numEdges; e++) {
      if (edges[e] === LINE) continue;
      const f = g.edgeFaces[e][0];
      let h = g.edgeFaces[e][1];
      if (h === OUTSIDE) h = beyond;
      if (usable(f) && usable(h)) {
        adjacency[f].push(e, h);
        adjacency[h].push(e, f);
      }
    }

    const disc = new Int32Array(nf + 1).fill(-1);
    const low = new Int32Array(nf + 1);
    const terminals = new Int32Array(nf + 1);
    const mustJoin = [];
    const mustCross = [];
    disc[root] = low[root] = 0;
    let time = 1;
    const stackX = [root];
    const stackE = [-1];
    const stackI = [0];
    while (stackX.length) {
      const top = stackX.length - 1;
      const x = stackX[top];
      const parentEdge = stackE[top];
      const i = stackI[top];
      const adj = adjacency[x];
      if (i < adj.length) {
        stackI[top] = i + 2;
        const e = adj[i];
        const y = adj[i + 1];
        if (e === parentEdge) continue;
        if (disc[y] === -1) {
          disc[y] = low[y] = time++;
          stackX.push(y);
          stackE.push(e);
          stackI.push(0);
        } else if (disc[y] < low[x]) {
          low[x] = disc[y];
        }
      } else {
        stackX.pop();
        stackE.pop();
        stackI.pop();
        if (x === beyond || shade[x] === color) terminals[x]++;
        if (stackX.length) {
          const u = stackX[stackX.length - 1];
          terminals[u] += terminals[x];
          if (low[x] < low[u]) low[u] = low[x];
          if (terminals[x]) {
            if (low[x] >= disc[u] && u !== root) mustJoin.push(u);
            if (low[x] > disc[u]) {
              mustJoin.push(x);
              mustCross.push(parentEdge);
            }
          }
        }
      }
    }
    for (let f = 0; f < nf; f++) {
      if (disc[f] === -1) {
        if (shade[f] === color) throw CONTRADICTION;
        if (shade[f] === UNKNOWN) this.setShade(f, other, HARD);
      }
    }
    for (const f of mustJoin) if (f !== beyond) this.setShade(f, color, HARD);
    for (const e of mustCross) this.setEdge(e, CROSS, HARD);
  }

  // ------------------------------------------------- level 4: chains
  chains() {
    const g = this.grid;
    const ne = g.numEdges;
    const edges = this.edges;
    const shade = this.shade;
    const nlit = 2 * (ne + g.numFaces);
    const implications = Array.from({ length: nlit }, () => []);
    const either = (a, b) => {
      implications[a ^ 1].push(b);
      implications[b ^ 1].push(a);
    };
    const same = (a, b) => {
      either(a ^ 1, b);
      either(a, b ^ 1);
    };
    const different = (a, b) => {
      either(a, b);
      either(a ^ 1, b ^ 1);
    };

    for (let v = 0; v < g.numVertices; v++) {
      this.pairClauses(g.vertexEdges[v], this.clueCornersAt(v), DOT_TOTALS, either);
    }
    for (let f = 0; f < g.numFaces; f++) {
      const k = this.clues[f];
      if (k !== null) this.pairClauses(g.faceEdges[f], g.faceCorners[f], 1 << k, either);
    }
    for (let e = 0; e < ne; e++) {
      const [f, h] = g.edgeFaces[e];
      const s = edges[e];
      const sf = shade[f];
      const sh = h === OUTSIDE ? OUT : shade[h];
      if (s === UNKNOWN) {
        if (sf === UNKNOWN && sh !== UNKNOWN) (sh === OUT ? same : different)(2 * e, 2 * (ne + f));
        else if (sh === UNKNOWN && sf !== UNKNOWN) (sf === OUT ? same : different)(2 * e, 2 * (ne + h));
      } else if (sf === UNKNOWN && sh === UNKNOWN) {
        (s === CROSS ? same : different)(2 * (ne + f), 2 * (ne + h));
      }
    }
    this.loopClauses(either);

    const [comp, count] = stronglyConnected(implications);
    // Bucket literals by component.
    const start = new Int32Array(count + 1);
    for (let lit = 0; lit < nlit; lit++) start[comp[lit] + 1]++;
    for (let c = 0; c < count; c++) start[c + 1] += start[c];
    const members = new Int32Array(nlit);
    const fill = start.slice(0, count);
    for (let lit = 0; lit < nlit; lit++) members[fill[comp[lit]]++] = lit;
    // reach[c] = bitset of components reachable from c (successors have lower numbers).
    const words = (count + 31) >>> 5;
    const reach = new Uint32Array(count * words);
    for (let c = 0; c < count; c++) {
      const base = c * words;
      reach[base + (c >>> 5)] |= 1 << (c & 31);
      for (let m = start[c]; m < start[c + 1]; m++) {
        for (const nxt of implications[members[m]]) {
          const d = comp[nxt];
          if (d !== c) {
            const other = d * words;
            for (let w = 0; w < words; w++) reach[base + w] |= reach[other + w];
          }
        }
      }
    }
    const reaches = (a, b) => (reach[a * words + (b >>> 5)] >>> (b & 31)) & 1;

    const found = [];
    for (let x = 0; x < ne + g.numFaces; x++) {
      if ((x < ne ? edges[x] : shade[x - ne]) !== UNKNOWN) continue;
      const ct = comp[2 * x];
      const cf = comp[2 * x + 1];
      if (ct === cf) throw CONTRADICTION;
      if (reaches(ct, cf)) found.push(x, 0);
      else if (reaches(cf, ct)) found.push(x, 1);
    }
    for (let i = 0; i < found.length; i += 2) {
      const x = found[i];
      const value = found[i + 1];
      if (x < ne) this.setEdge(x, value ? LINE : CROSS, HARD);
      else this.setShade(x - ne, value ? IN : OUT, HARD);
    }
    return found.length > 0;
  }

  pairClauses(edgeIds, corners, totals, either) {
    const [free, completions] = this.completions(edgeIds, corners, totals);
    if (!completions.length) throw CONTRADICTION;
    const n = free.length;
    for (let i = 0; i < n; i++) {
      const si = free[i];
      for (let j = i + 1; j < n; j++) {
        const sj = free[j];
        let seen = 0;
        for (const full of completions) seen |= 1 << (((full >> si) & 1) * 2 + ((full >> sj) & 1));
        if (seen === 0b1111) continue;
        const ei = edgeIds[si];
        const ej = edgeIds[sj];
        for (let bi = 0; bi < 2; bi++) {
          for (let bj = 0; bj < 2; bj++) {
            if (!((seen >> (bi * 2 + bj)) & 1)) either(2 * ei + bi, 2 * ej + bj);
          }
        }
      }
    }
  }

  // Loop links for the chains: two undecided edges that would together close a
  // loop cannot both be lines, unless that loop would be the solution. Two edges
  // close a loop together exactly when both join the same two pieces of the
  // current lines (a path, or a dot with no line).
  loopClauses(either) {
    const g = this.grid;
    const edges = this.edges;
    const nv = g.numVertices;
    const parent = new Int32Array(nv);
    for (let i = 0; i < nv; i++) parent[i] = i;
    const find = (x) => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    let total = 0;
    for (let e = 0; e < g.numEdges; e++) {
      if (edges[e] === LINE) {
        const [a, b] = g.edgeVertices[e];
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[ra] = rb;
        total++;
      }
    }
    const size = new Int32Array(nv); // lines in each piece
    for (let e = 0; e < g.numEdges; e++) if (edges[e] === LINE) size[find(g.edgeVertices[e][0])]++;
    const groups = new Map(); // piece * nv + piece -> the undecided edges joining them
    for (let e = 0; e < g.numEdges; e++) {
      if (edges[e] !== UNKNOWN) continue;
      const [a, b] = g.edgeVertices[e];
      const ra = find(a);
      const rb = find(b);
      if (ra === rb) continue;
      const key = Math.min(ra, rb) * nv + Math.max(ra, rb);
      const group = groups.get(key);
      if (group) group.push(e);
      else groups.set(key, [e]);
    }
    for (const [key, group] of groups) {
      const whole = size[Math.floor(key / nv)] + size[key % nv] === total;
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const x = group[i];
          const y = group[j];
          if (!(whole && this.closingSolves(x, y))) either(2 * x + 1, 2 * y + 1);
        }
      }
    }
  }

  // ------------------------------------------------------------- results
  isSolved() {
    const g = this.grid;
    const edges = this.edges;
    for (let f = 0; f < g.numFaces; f++) {
      const k = this.clues[f];
      if (k === null) continue;
      let n = 0;
      for (const e of g.faceEdges[f]) if (edges[e] === LINE) n++;
      if (n !== k) return false;
    }
    let start = -1;
    let total = 0;
    for (let e = 0; e < g.numEdges; e++) {
      if (edges[e] === LINE) {
        total++;
        if (start < 0) start = e;
      }
    }
    if (!total) return false;
    for (let v = 0; v < g.numVertices; v++) {
      let d = 0;
      for (const e of g.vertexEdges[v]) if (edges[e] === LINE) d++;
      if (d !== 0 && d !== 2) return false;
    }
    let length = 0;
    let e = start;
    let v = g.edgeVertices[start][0];
    for (;;) {
      length++;
      const [a, b] = g.edgeVertices[e];
      v = a === v ? b : a;
      let nxt = -1;
      for (const x of g.vertexEdges[v]) {
        if (x !== e && edges[x] === LINE) {
          nxt = x;
          break;
        }
      }
      if (nxt === start) break;
      e = nxt;
    }
    return length === total;
  }

  solution() {
    return Array.from(this.edges, (s) => (s === LINE ? 1 : 0));
  }

  branchEdge() {
    const g = this.grid;
    const edges = this.edges;
    let best = -1;
    let bestFree = 99;
    for (let v = 0; v < g.numVertices; v++) {
      let lines = 0;
      let free = 0;
      let first = -1;
      for (const e of g.vertexEdges[v]) {
        const s = edges[e];
        if (s === LINE) lines++;
        else if (s === UNKNOWN) {
          free++;
          if (first < 0) first = e;
        }
      }
      if (lines === 1 && free && free < bestFree) {
        best = first;
        bestFree = free;
        if (free === 2) break;
      }
    }
    if (best >= 0) return best;
    for (let e = 0; e < g.numEdges; e++) if (edges[e] === UNKNOWN) return e;
    return -1;
  }
}

// Tarjan (iterative). Components come out in reverse topological order: an
// arc u -> v between different components has comp[v] < comp[u].
export function stronglyConnected(graph) {
  const n = graph.length;
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const comp = new Int32Array(n).fill(-1);
  const stack = [];
  let counter = 0;
  let count = 0;
  const workV = [];
  const workI = [];
  for (let s = 0; s < n; s++) {
    if (index[s] !== -1) continue;
    index[s] = low[s] = counter++;
    stack.push(s);
    onStack[s] = 1;
    workV.push(s);
    workI.push(0);
    while (workV.length) {
      const top = workV.length - 1;
      const v = workV[top];
      const i = workI[top];
      const arcs = graph[v];
      if (i < arcs.length) {
        workI[top] = i + 1;
        const w = arcs[i];
        if (index[w] === -1) {
          index[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = 1;
          workV.push(w);
          workI.push(0);
        } else if (onStack[w] && index[w] < low[v]) {
          low[v] = index[w];
        }
      } else {
        workV.pop();
        workI.pop();
        if (workV.length) {
          const u = workV[workV.length - 1];
          if (low[v] < low[u]) low[u] = low[v];
        }
        if (low[v] === index[v]) {
          for (;;) {
            const w = stack.pop();
            onStack[w] = 0;
            comp[w] = count;
            if (w === v) break;
          }
          count++;
        }
      }
    }
  }
  return [comp, count];
}

// Level 5: depth-first search over guesses. Returns up to `limit` solutions.
// Chains are switched off inside the search (faster; the result is the same).
export function search(solver, limit = 2, maxNodes = 20000) {
  const solutions = [];
  let nodes = 0;
  const root = solver.copy();
  root.useChains = false;
  const stack = [root];
  while (stack.length) {
    const state = stack.pop();
    nodes++;
    if (nodes > maxNodes) throw SEARCH_LIMIT;
    try {
      state.propagate();
    } catch (err) {
      if (err === CONTRADICTION) continue;
      throw err;
    }
    if (state.isSolved()) {
      solutions.push(state.solution());
      if (solutions.length >= limit) break;
      continue;
    }
    const e = state.branchEdge();
    if (e < 0) continue;
    const other = state.copy();
    other.assume(e, CROSS);
    stack.push(other);
    state.assume(e, LINE);
    stack.push(state);
  }
  return solutions;
}

export function solvable(grid, clues, level) {
  const s = new Solver(grid, clues, level);
  try {
    s.propagate();
  } catch (err) {
    if (err === CONTRADICTION) return false;
    throw err;
  }
  return s.isSolved();
}

export function grade(grid, clues, maxNodes = 20000) {
  let s = null;
  for (const level of [VERY_EASY, EASY, MEDIUM, HARD]) {
    s = new Solver(grid, clues, level);
    try {
      s.propagate();
    } catch (err) {
      if (err === CONTRADICTION) return null;
      throw err;
    }
    if (s.isSolved()) return level;
  }
  return search(s, 2, maxNodes).length === 1 ? VERY_HARD : null;
}
