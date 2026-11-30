import type { PlayerView } from '@gamebook/api';

import { NEXT_LABEL, type Draft, type DraftNode } from './draft';

/**
 * A play through the draft, as the players would go: where it started and the choices taken, by
 * their place among the buttons. The nodes are found anew in the draft at each step, so a play
 * goes on after the nodes on its way are renamed or written in.
 */
export interface Play {
  /** The id of the node the play started at. */
  readonly start: string;
  /** Where that node was among the nodes, to find it again when it is renamed. */
  readonly startIndex: number;
  /** The index of the choice taken in each node, in order. */
  readonly choices: readonly number[];
}

/** The way a play went in the draft as it is now. */
export interface PlayWalk {
  /** The nodes on the way, the one the play stands on last; empty when the start is gone. */
  readonly nodes: readonly DraftNode[];
  /** The choices that still lead along it: one fewer than the nodes. */
  readonly choices: readonly number[];
}

/** A play starting at the node `id`, or undefined when the draft has no such node. */
export const startPlay = (draft: Draft, id: string): Play | undefined => {
  const startIndex = draft.nodes.findIndex((node) => {
    return node.id === id;
  });
  if (startIndex < 0) {
    return undefined;
  }

  return { start: id, startIndex, choices: [] };
};

/**
 * The way of `play` in `draft`: it starts at the node of its start's id, or at its place when the
 * id is gone (it was renamed), and follows the choices taken while they lead to a node. Where a
 * choice is gone or leads nowhere, the way ends at the node before it.
 */
export const walkPlay = (draft: Draft, play: Play): PlayWalk => {
  const byId = new Map(draft.nodes.map((node) => [node.id, node]));
  const first = byId.get(play.start) ?? draft.nodes[play.startIndex];
  if (first === undefined) {
    return { nodes: [], choices: [] };
  }

  const nodes = [first];
  const choices: number[] = [];
  let at = first;
  for (const index of play.choices) {
    const choice = at.choices[index];
    const next = choice === undefined ? undefined : byId.get(choice.to);
    if (next === undefined) {
      break;
    }

    nodes.push(next);
    choices.push(index);
    at = next;
  }

  return { nodes, choices };
};

/** The play with the choice `index` taken in the node it stands on, along `walk`. */
export const choose = (play: Play, walk: PlayWalk, index: number): Play => {
  const last = walk.nodes.at(-1);
  return {
    // The start as the draft has it now, so a renamed start is found by its id again.
    start: walk.nodes[0]?.id ?? play.start,
    startIndex: play.startIndex,
    choices: last === undefined ? walk.choices : [...walk.choices, index],
  };
};

/** The play back at the `step`-th node of `walk`, the start being 0. */
export const backTo = (play: Play, walk: PlayWalk, step: number): Play => ({
  ...play,
  start: walk.nodes[0]?.id ?? play.start,
  choices: walk.choices.slice(0, Math.max(0, step)),
});

/** The choices taken along `walk`, as the id of their node and their index in it. */
export const walkEdges = (walk: PlayWalk): readonly (readonly [string, number])[] =>
  walk.choices.flatMap((index, step) => {
    const from = walk.nodes[step];
    return from === undefined ? [] : [[from.id, index] as const];
  });

/** How many characters of segment text the nodes of `walk` have, as the players read them. */
export const walkCharacters = (walk: PlayWalk): number =>
  walk.nodes.reduce(
    (sum, node) => sum + node.segments.reduce((inNode, segment) => inNode + segment.text.length, 0),
    0,
  );

type PlayerNode = NonNullable<PlayerView['node']>;

/**
 * A node of the draft as the player shows it: its segments, or its summary while none has a text
 * yet, and its choices in their order. A
 * choice without a text is „Další“ among others, and the plain arrow when it is the only one, as
 * in the game. A node without choices is an end.
 */
export const playerNode = (node: DraftNode): PlayerNode => ({
  id: node.id,
  type: node.choices.length === 0 ? 'end' : 'passage',
  segments: node.segments.every((segment) => segment.text.trim() === '')
    ? // A node not written yet is read by its summary, so the play can go through it already.
      [{ theme: node.segments[0]?.theme ?? 'default', content: node.summary }]
    : node.segments.map((segment) => ({
        theme: segment.theme ?? 'default',
        content: segment.text,
      })),
  choices: node.choices.map((choice, index) => {
    const label = choice.label.trim();
    return {
      index,
      label: label === '' && node.choices.length > 1 ? NEXT_LABEL : label,
    };
  }),
  scan: false,
  timeStops: false,
});
