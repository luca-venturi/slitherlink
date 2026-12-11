// Generates puzzles off the main thread so the page stays responsive.
// Message in:  { id, kind, rows, cols, level, seed }
// Message out: { id, puzzle } or { id, error }
import { generate } from './engine/generator.js?v=12';

self.onmessage = (event) => {
  const { id, kind, rows, cols, level, seed } = event.data;
  try {
    const puzzle = generate(kind, rows, cols, level, seed);
    self.postMessage({ id, puzzle });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
