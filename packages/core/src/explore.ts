import {
  choicesOf,
  mergeState,
  nodeOf,
  sampleTeam,
  scansOf,
  stateKey,
  unsoundStateKeys,
} from './engine.ts';
import type { AnyNode, Choice, ScanChoice, Story, Team } from './story.ts';
import type { State } from './types.ts';

// Playing the story through, the way the validation and the graph both see it: every team on its
// own, from the start, over every (node, state) pair it can reach. Not part of the package's API.

/**
 * Upper bound on explored (node, state) pairs per team; stories with counters could otherwise
 * explode.
 */
export const MAX_VISITS = 10_000;

/** A team at a node with a state: one explored pair. */
export interface Visit {
  readonly node: string;
  readonly state: State;
}

export type Attempt<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: unknown };

/** Runs story code, which may throw, and keeps the error instead of propagating it. */
export const attempt = <T>(compute: () => T): Attempt<T> => {
  try {
    return { ok: true, value: compute() };
  } catch (error) {
    return { ok: false, error };
  }
};

export const visitKey = ({ node, state }: Visit) => JSON.stringify([node, stateKey(state)]);

type AnyChoice = Choice<State, string>;
type AnyScan = ScanChoice<State, string>;

/** The buttons and the QR choices a node gives a team in a state. */
export interface Offered {
  readonly choices: readonly AnyChoice[];
  readonly scans: readonly AnyScan[];
}

/** What `node` offers `team` in `state`; throws like the node's `choices` and `scans` functions. */
export const offeredTo = (node: AnyNode, state: State, team: Team): Offered => ({
  choices: choicesOf(node, state, team),
  scans: scansOf(node, state, team),
});

/** A button or a QR choice offered in a pair. */
export interface Move {
  readonly transition: AnyChoice | AnyScan;
  /** Its position in the node's `choices` or `scans` for this state and team. */
  readonly index: number;
  /** The state after taking it, or what `nextState` threw; missing when the target is no node. */
  readonly result?: Attempt<State>;
}

/** One (node, state) pair a team played. */
export interface PlayedVisit extends Visit {
  /** What the node offers here, or what its functions threw; nothing at the end. */
  readonly offered: Attempt<Offered>;
  /** Every offered button and QR choice, buttons first. */
  readonly moves: readonly Move[];
  /**
   * The pairs the moves lead to. A state with a bad value (see `unsoundStateKeys`) is not
   * followed: the validation would find it again at every step after it.
   */
  readonly next: readonly Visit[];
}

/** One team's way through the story. */
export interface TeamExploration {
  readonly team: Team;
  /** Every pair played, breadth first from the start, so a node's first pair is its nearest. */
  readonly played: readonly PlayedVisit[];
  /** The exploration hit its limit, so what was not played may still be reachable. */
  readonly truncated: boolean;
}

const NOTHING: Offered = { choices: [], scans: [] };

const play = (story: Story, team: Team, { node: id, state }: Visit): PlayedVisit => {
  // Only the start and targets that are nodes are ever visited.
  const node = nodeOf(story, id)!;
  const offered =
    id === story.outroNode
      ? { ok: true as const, value: NOTHING }
      : attempt(() => offeredTo(node, state, team));
  const transitions = offered.ok ? offered.value : NOTHING;
  const moves = [...transitions.choices, ...transitions.scans].map(
    (transition, position): Move => ({
      transition,
      index:
        position < transitions.choices.length ? position : position - transitions.choices.length,
      ...(Object.hasOwn(story.nodes, transition.goto)
        ? { result: attempt(() => mergeState(state, transition.nextState?.(state))) }
        : {}),
    }),
  );
  return {
    node: id,
    state,
    offered,
    moves,
    next: moves.flatMap(({ transition, result }) =>
      result?.ok === true && unsoundStateKeys(result.value).length === 0
        ? [{ node: transition.goto, state: result.value }]
        : [],
    ),
  };
};

/**
 * Plays every (node, state) pair `team` can reach from `start`, breadth first, at most
 * `maxVisits` of them.
 */
const exploreTeam = (
  story: Story,
  team: Team,
  start: Visit,
  maxVisits: number,
): TeamExploration => {
  // Breadth-first search: the queue, the seen keys and the played pairs are filled in place, an
  // immutable version would copy them on every step.
  const queue: Visit[] = [start];
  const seen = new Set([visitKey(start)]);
  const played: PlayedVisit[] = [];
  // for...of reads the array's length on every step, so pairs pushed while iterating are visited too.
  for (const [explored, visit] of queue.entries()) {
    if (explored >= maxVisits) {
      return { team, played, truncated: true };
    }

    const result = play(story, team, visit);
    played.push(result);
    for (const next of result.next) {
      const key = visitKey(next);
      if (seen.has(key)) {
        continue;
      }

      seen.add(key);
      queue.push(next);
    }
  }

  return { team, played, truncated: false };
};

/** The teams the story is played for; a story without teams is played for a sample one. */
export const playingTeams = (story: Story): readonly Team[] =>
  story.teams.length === 0 ? [sampleTeam(story)] : story.teams;

/**
 * Plays the story from the node `start` for every team on its own: content and conditions may
 * depend on the team, so a state one team reaches is never followed with another team's choices.
 * None when `start` is no start.
 */
export const exploreTeams = (
  story: Story,
  start: string,
  maxVisits: number,
): readonly TeamExploration[] => {
  const initial = nodeOf(story, start)?.initialState;
  return initial === undefined
    ? []
    : playingTeams(story).map((team) =>
        exploreTeam(story, team, { node: start, state: initial }, maxVisits),
      );
};

// Problems the validation and the graph both report, written once so they read the same.

export const NO_START_PROBLEM = 'Příběh nemá start (uzel s initialState).';

export const multipleStartsProblem = (starts: readonly string[]) =>
  `Příběh má víc startů (${starts.join(', ')}), smí mít jen jeden.`;

export const unreachableProblem = (id: string) => `Uzel ${id} je nedosažitelný ze startu.`;

export const truncatedProblem = (maxVisits: number) =>
  `Příběh má pro jeden tým víc než ${maxVisits} kombinací uzlu a stavu, kontrola prošla jen část.`;
