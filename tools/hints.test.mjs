import { test } from 'node:test';
import assert from 'node:assert/strict';
import { square } from '../js/engine/grids.js?v=15';
import { findHint } from '../js/engine/hints.js?v=15';
import { Solver, search, HARD, VERY_HARD, EASY, VERY_EASY, UNKNOWN, LINE, CROSS } from '../js/engine/solver.js?v=15';
import { EXAMPLES, analyse } from '../docs/tiers.js?v=15';
import { Game } from '../js/game.js?v=15';

function exampleMarks(board, { lines, crosses }) {
  const marks = new Uint8Array(board.grid.numEdges);
  for (const edge of lines) marks[board.edge(edge)] = LINE;
  for (const edge of crosses) marks[board.edge(edge)] = CROSS;
  return marks;
}

test('hints repeat the first deduction and preserve the board', () => {
  const grid = square(1, 1);
  const clues = [4];
  const marks = new Uint8Array(grid.numEdges);
  const first = { status: 'move', edge: 0, tier: 1 };
  assert.deepEqual(findHint(grid, clues, marks, VERY_EASY), first);
  assert.deepEqual(findHint(grid, clues, marks, VERY_EASY), first);
  assert.deepEqual(marks, new Uint8Array(grid.numEdges));
  assert.deepEqual(clues, [4]);

  marks[first.edge] = LINE;
  assert.deepEqual(findHint(grid, clues, marks, VERY_EASY), { status: 'move', edge: 1, tier: 1 });
});

test('counting at a dot and corner patterns use their own tiers', () => {
  const cell = square(1, 1);
  const known = Uint8Array.of(LINE, UNKNOWN, UNKNOWN, UNKNOWN);
  assert.deepEqual(findHint(cell, [null], known, VERY_HARD), { status: 'move', edge: 1, tier: 2 });

  const grid = square(3, 3);
  const clues = [3, ...Array(8).fill(null)];
  const marks = new Uint8Array(grid.numEdges);
  assert.deepEqual(findHint(grid, clues, marks, VERY_EASY), { status: 'none' });
  assert.deepEqual(findHint(grid, clues, marks, EASY), { status: 'move', edge: 0, tier: 3 });
});

test('a hint uses crosses as premises and shows the resulting line', () => {
  const grid = square(3, 3);
  const clues = [null, null, null, null, 3, 0, null, null, null];
  const marks = new Uint8Array(grid.numEdges);
  assert.deepEqual(findHint(grid, clues, marks, VERY_HARD), { status: 'move', edge: grid.faceEdges[4][0], tier: 1 });
  assert.deepEqual(marks, new Uint8Array(grid.numEdges));

  // Ruling out the early small loop crosses v 2 2. With h 2 1 already
  // crossed, the upper endpoint can continue only up v 1 2.
  const { board, clues: loopClues, given } = analyse(EXAMPLES.find(({ title }) => title === 'No early loop'));
  const loopMarks = exampleMarks(board, { ...given, crosses: ['h 2 1'] });
  assert.deepEqual(findHint(board.grid, loopClues, loopMarks, VERY_EASY), { status: 'none' });
  assert.deepEqual(findHint(board.grid, loopClues, loopMarks, VERY_HARD), {
    status: 'move', edge: board.edge('v 1 2'), tier: 4,
  });
});

test('the first available line distinguishes the medium and hard techniques', () => {
  for (const [tier, title, line] of [
    [5, 'Following the colours', 'v 1 2'],
    [6, 'In a real puzzle', 'v 5 3'],
    [7, 'Closing the loop with two edges', 'h 0 0'],
    [8, 'A long loop', 'v 1 3'],
    [9, 'Real puzzle: cut off', 'h 1 5'],
  ]) {
    const example = EXAMPLES.find((entry) => entry.title === title && entry.tier === tier);
    const { board, clues, given } = analyse(example);
    assert.deepEqual(findHint(board.grid, clues, exampleMarks(board, given), VERY_HARD), {
      status: 'move', edge: board.edge(line), tier,
    }, title);
  }
});

test('a contradictory board does not receive a hint', () => {
  const grid = square(1, 1);
  const marks = new Uint8Array(grid.numEdges);
  marks[0] = CROSS;
  assert.deepEqual(findHint(grid, [4], marks, VERY_EASY), { status: 'conflict' });

  // Counting alone crosses the remaining edges, even though that leaves no loop.
  assert.deepEqual(findHint(grid, [0], marks, VERY_EASY), { status: 'conflict' });
});

test('Hard propagation can validate an easier hint without search', () => {
  const { board, clues } = analyse(EXAMPLES.find(({ title }) => title === 'Real puzzle: cut off'));
  const marks = new Uint8Array(board.grid.numEdges);
  const hint = findHint(board.grid, clues, marks, HARD, 0);
  assert.equal(hint.status, 'move');
  assert.equal(hint.tier, 3);
});

test('Very Hard proves a move by rejecting one assumption only after logic stalls', () => {
  const grid = square(4, 4);
  const clues = Array.from('.21.1..13..2....', (ch) => (ch === '.' ? null : Number(ch)));
  const empty = new Uint8Array(grid.numEdges);
  const logicalHint = findHint(grid, clues, empty, HARD);
  assert.equal(logicalHint.status, 'move');
  assert.deepEqual(findHint(grid, clues, empty, VERY_HARD), logicalHint);
  assert.deepEqual(findHint(grid, clues, empty, null), logicalHint);
  assert.deepEqual(findHint(grid, clues, empty), logicalHint);

  const stuck = new Solver(grid, clues, HARD).propagate();
  assert.equal(stuck.isSolved(), false);
  assert.deepEqual(findHint(grid, clues, stuck.edges, HARD), { status: 'none' });
  const hint = findHint(grid, clues, stuck.edges, VERY_HARD);
  assert.equal(hint.status, 'move');
  assert.equal(hint.tier, 10);
  assert.equal(stuck.edges[hint.edge], UNKNOWN);
  assert.deepEqual(findHint(grid, clues, stuck.edges, VERY_HARD), hint);

  const impossible = stuck.copy();
  impossible.assume(hint.edge, CROSS);
  assert.deepEqual(search(impossible, 1), []);
  const possible = stuck.copy();
  possible.assume(hint.edge, LINE);
  assert.equal(search(possible, 1).length, 1);
  assert.deepEqual(findHint(grid, clues, stuck.edges, VERY_HARD, 1), { status: 'limit' });
});

test('Very Hard does not suggest a mark when either trial value works', () => {
  const grid = square(2, 2);
  const clues = Array(grid.numFaces).fill(null);
  const marks = new Uint8Array(grid.numEdges);
  assert.deepEqual(findHint(grid, clues, marks, VERY_HARD), { status: 'none' });
});

test('unique hint counts persist per puzzle through resets and older saves', () => {
  const puzzle = { kind: 'square', rows: 1, cols: 1, clues: '4' };
  const game = new Game(puzzle);
  assert.equal(game.hintsUsed, 0);
  assert.equal(game.recordHint(0), true);
  assert.equal(game.recordHint(0), false);
  assert.equal(game.recordHint(2), true);
  assert.equal(game.recordHint(4), false);

  game.set(0, LINE);
  game.reset();
  game.undo();
  assert.equal(game.hintsUsed, 2);

  const saved = JSON.parse(JSON.stringify(game));
  assert.deepEqual(saved.hintedEdges, [0, 2]);
  const restored = Game.fromJSON({ ...saved, hintedEdges: [0, 2, 0, '1', -1, 1.5, 4] });
  assert.deepEqual(restored.hintedEdges, new Set([0, 2]));
  assert.equal(restored.hintsUsed, 2);
  assert.equal(restored.marks[0], LINE);

  delete saved.hintedEdges;
  const old = Game.fromJSON(saved);
  assert.equal(old.hintsUsed, 0);
  assert.equal(old.marks[0], LINE);
});
