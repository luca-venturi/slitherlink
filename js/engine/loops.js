// Random loops (the hidden solutions). Port of python/slitherlink/loops.py.
//
// A face colouring inside/outside describes one valid loop exactly when the
// inside is connected, the outside reaches the border (no holes) and no dot is
// touched twice. We grow the inside one face at a time, keeping those rules,
// preferring faces that touch the region along a single edge (winding loops).
// Loops that leave a large area untouched are grown again.
import { OUTSIDE } from './grids.js?v=12';

export const GROWTH_WEIGHTS = [0, 20, 3, 1, 1, 1, 1, 1, 1];
export const MAX_GAP = 2;
const TRIES = 30;

export function randomLoop(grid, rng) {
  let best = null;
  let bestGap = null;
  for (let t = 0; t < TRIES; t++) {
    const inside = growRegion(grid, rng);
    const gap = largestGap(grid, loopEdges(grid, inside));
    if (gap <= MAX_GAP) return inside;
    if (best === null || gap < bestGap) {
      best = inside;
      bestGap = gap;
    }
  }
  return best;
}

export function largestGap(grid, onLoop) {
  const nf = grid.numFaces;
  const dist = new Int32Array(nf).fill(-1);
  const queue = [];
  for (let f = 0; f < nf; f++) {
    if (grid.faceEdges[f].some((e) => onLoop[e])) {
      dist[f] = 0;
      queue.push(f);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const f = queue[i];
    for (const h of grid.faceNeighbors[f]) {
      if (h !== OUTSIDE && dist[h] < 0) {
        dist[h] = dist[f] + 1;
        queue.push(h);
      }
    }
  }
  let max = 0;
  for (const d of dist) if (d > max) max = d;
  return max;
}

export function growRegion(grid, rng, fillPercent = null) {
  const nf = grid.numFaces;
  if (fillPercent === null) fillPercent = 50 + rng.below(21);
  const target = Math.max(1, Math.floor((nf * fillPercent) / 100));
  const border = [];
  for (let f = 0; f < nf; f++) if (grid.faceNeighbors[f].includes(OUTSIDE)) border.push(f);

  const inside = new Array(nf).fill(false);
  inside[rng.below(nf)] = true;
  let count = 1;
  while (count < target) {
    const candidates = [];
    const weights = [];
    for (let f = 0; f < nf; f++) {
      if (inside[f]) continue;
      let touching = 0;
      for (const h of grid.faceNeighbors[f]) if (h !== OUTSIDE && inside[h]) touching++;
      if (touching) {
        candidates.push(f);
        weights.push(GROWTH_WEIGHTS[Math.min(touching, GROWTH_WEIGHTS.length - 1)]);
      }
    }
    let grown = false;
    while (candidates.length) {
      const i = rng.weighted(weights);
      const f = candidates[i];
      if (canGrow(grid, inside, f, border, nf - count - 1)) {
        inside[f] = true;
        count++;
        grown = true;
        break;
      }
      candidates.splice(i, 1);
      weights.splice(i, 1);
    }
    if (!grown) break;
  }
  return inside;
}

function canGrow(grid, inside, f, border, outsideLeft) {
  const isIn = (x) => x === f || (x !== OUTSIDE && inside[x]);
  for (const v of grid.faceVertices[f]) {
    let degree = 0;
    for (const e of grid.vertexEdges[v]) {
      const [a, b] = grid.edgeFaces[e];
      if (isIn(a) !== isIn(b)) degree++;
    }
    if (degree > 2) return false;
  }
  const seen = new Uint8Array(grid.numFaces);
  const stack = [];
  for (const b of border) {
    if (b !== f && !inside[b]) {
      seen[b] = 1;
      stack.push(b);
    }
  }
  let reached = stack.length;
  while (stack.length) {
    const x = stack.pop();
    for (const h of grid.faceNeighbors[x]) {
      if (h !== OUTSIDE && h !== f && !seen[h] && !inside[h]) {
        seen[h] = 1;
        stack.push(h);
        reached++;
      }
    }
  }
  return reached === outsideLeft;
}

export function loopEdges(grid, inside) {
  return grid.edgeFaces.map(([a, b]) => (a !== OUTSIDE && inside[a]) !== (b !== OUTSIDE && inside[b]));
}

export function cluesFor(grid, onLoop) {
  return grid.faceEdges.map((edges) => edges.reduce((n, e) => n + (onLoop[e] ? 1 : 0), 0));
}
