// A hint is the first new line proved at the simplest available tier.
import {
  Solver, search, CONTRADICTION, SEARCH_LIMIT, VERY_EASY, EASY, MEDIUM, HARD, VERY_HARD, UNKNOWN, LINE, CROSS,
} from './solver.js?v=12';

const MAX_HINT_NODES = 1500;
const LAST_LOGIC_TIER = [0, 2, 4, 6, 9, 9];
const LEVEL_FOR_TIER = [0, VERY_EASY, VERY_EASY, EASY, EASY, MEDIUM, MEDIUM, HARD, HARD, HARD];
const skip = () => false;

class HintSolver extends Solver {
  constructor(grid, clues, tier) {
    super(grid, clues, LEVEL_FOR_TIER[tier]);
    // Each difficulty groups several tiers. Turn off its later rules while
    // leaving the lower tiers enabled and the solver's rule order intact.
    if (tier === 1) this.countDot = skip;
    if (tier === 3) this.noPrematureLoops = skip;
    if (tier === 5) this.shadeFace = skip;
    if (tier === 7) {
      this.noPrematureLoops = () => super.noPrematureLoops(false);
      this.globalRules = skip;
    }
    if (tier === 8) this.regionConnectivity = skip;
  }

  setEdge(edge, mark, level) {
    const firstLine = level > 0 && mark === LINE && this.line === undefined && this.edges[edge] === UNKNOWN;
    super.setEdge(edge, mark, level);
    if (firstLine) this.line = edge;
  }
}

function assumeMarks(solver, marks) {
  for (let edge = 0; edge < marks.length; edge++) {
    if (marks[edge] !== UNKNOWN) solver.assume(edge, marks[edge]);
  }
}

export function findHint(grid, clues, marks, level, maxNodes = MAX_HINT_NODES) {
  const difficulty = level ?? HARD;
  try {
    let logic;
    let hint;
    let tier = 1;
    for (; tier <= LAST_LOGIC_TIER[difficulty]; tier++) {
      logic = new HintSolver(grid, clues, tier);
      assumeMarks(logic, marks);
      logic.propagate();
      if (logic.line !== undefined) hint = { status: 'move', edge: logic.line, tier };
      if (logic.isSolved()) return hint ?? { status: 'none' };
      if (hint) break;
    }

    // Confirm the current marks admit a complete loop before showing a hint.
    // The hint keeps the tier that proved it, regardless of this check.
    let state = logic;
    if (tier < LAST_LOGIC_TIER[HARD]) {
      state = logic.level === HARD ? logic.copy() : new Solver(grid, clues, HARD);
      if (logic.level < HARD) assumeMarks(state, logic.edges);
      // Search disables implication chains in its branches. Give the full
      // solver one pass at the root before taking that more expensive route.
      state.propagate();
      if (state.isSolved()) return hint ?? { status: 'none' };
    }
    const [witness] = search(state, 1, maxNodes);
    if (!witness) return { status: 'conflict' };
    if (hint) return hint;
    if (difficulty !== VERY_HARD) return { status: 'none' };

    // A line from one valid completion becomes a hint only if crossing it
    // makes the puzzle impossible in every continuation of that branch.
    const edge = witness.findIndex((line, index) => line && state.edges[index] === UNKNOWN);
    if (edge < 0) return { status: 'none' };
    const trial = state.copy();
    trial.assume(edge, CROSS);
    if (search(trial, 1, maxNodes).length) return { status: 'none' };
    return { status: 'move', edge, tier: 10 };
  } catch (error) {
    if (error === CONTRADICTION) return { status: 'conflict' };
    if (error === SEARCH_LIMIT) return { status: 'limit' };
    throw error;
  }
}
