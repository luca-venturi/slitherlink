// Search for a proved move away from the UI thread. The message contains only
// the clues and player marks, never the puzzle generator's solution.
import { makeGrid } from './engine/grids.js?v=15';
import { findHint } from './engine/hints.js?v=15';
import { parseClues } from './game.js?v=15';

self.onmessage = ({ data }) => {
  const { kind, rows, cols, clues, level, marks } = data;
  self.postMessage(findHint(makeGrid(kind, rows, cols), parseClues(clues), marks, level));
};
