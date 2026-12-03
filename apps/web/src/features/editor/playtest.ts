import type { Draft, DraftNode } from './draft';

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

/**
 * The choice of the node `walk` reached that the key with `code` takes: the keys 1–9 by where
 * they are, not by what they write, as a Czech keyboard writes letters with them. None for
 * another key, a choice the node has not, or one leading to no node of the draft.
 */
export const choiceOfKey = (draft: Draft, walk: PlayWalk, code: string): number | undefined => {
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1];
  if (digit === undefined) {
    return undefined;
  }

  const index = Number(digit) - 1;
  const to = walk.nodes.at(-1)?.choices[index]?.to;
  return draft.nodes.some((node) => node.id === to) ? index : undefined;
};

/** The play back at the `step`-th node of `walk`, the start being 0. */
export const backTo = (play: Play, walk: PlayWalk, step: number): Play => ({
  ...play,
  start: walk.nodes[0]?.id ?? play.start,
  choices: walk.choices.slice(0, Math.max(0, step)),
});

/**
 * Whether `play` goes along `other`: from the same start, by the first of `other`'s choices, so
 * that it stands on `other`'s way or where `other` stands.
 */
export const isAlong = (play: Play, other: Play): boolean =>
  play.start === other.start &&
  play.choices.length <= other.choices.length &&
  play.choices.every((index, step) => other.choices[step] === index);

/**
 * Where the reading was, kept when it moves from `previous` to `next`, so it can go back there:
 * `left`, the place kept so far, or else `previous`. A move along the place keeps it, and reaching
 * it lets it go. A step on by a choice of the reader's own, off the place's way, lets it go too;
 * a jump (`how` is `'jump'`, a node picked on the graph or found) keeps it wherever it leads.
 */
export const placeKept = (
  previous: Play,
  next: Play,
  left: Play | undefined,
  how: 'read' | 'jump',
): Play | undefined => {
  const place = left ?? previous;
  if (isAlong(next, place)) {
    return next.choices.length < place.choices.length ? place : undefined;
  }

  if (how === 'read' && isAlong(previous, next) && isAlong(previous, place)) {
    return undefined;
  }

  return place;
};

/**
 * The indexes of the choices along the shortest way from `from` to `to` in `draft`: empty when
 * they are the same node, undefined when `to` cannot be reached from `from`.
 */
const shortestWay = (draft: Draft, from: string, to: string): readonly number[] | undefined => {
  const byId = new Map(draft.nodes.map((node) => [node.id, node]));
  // How each node was first reached: from which node, by which choice.
  const reachedBy = new Map<string, readonly [string, number] | undefined>([[from, undefined]]);
  const queue = [from];
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    if (at === to) {
      const way: number[] = [];
      for (let step = reachedBy.get(at); step !== undefined; step = reachedBy.get(step[0])) {
        way.unshift(step[1]);
      }

      return way;
    }

    byId.get(at)?.choices.forEach((choice, index) => {
      if (byId.has(choice.to) && !reachedBy.has(choice.to)) {
        reachedBy.set(choice.to, [at, index]);
        queue.push(choice.to);
      }
    });
  }

  return undefined;
};

/**
 * The play moved to the node `id`, picked on the graph, keeping as much of its way as it can: back
 * to it when it is on the way, on from the node the play stands on when the story leads there, or
 * anew from the play's start along the shortest way. A node the start does not lead to starts a
 * play of its own. Undefined when the draft has no node `id`.
 */
export const playTo = (draft: Draft, play: Play, walk: PlayWalk, id: string): Play | undefined => {
  const step = walk.nodes.findLastIndex((node) => node.id === id);
  if (step >= 0) {
    return backTo(play, walk, step);
  }

  const first = walk.nodes[0];
  const last = walk.nodes.at(-1);
  const onwards = last === undefined ? undefined : shortestWay(draft, last.id, id);
  if (onwards !== undefined) {
    return { ...play, start: first?.id ?? play.start, choices: [...walk.choices, ...onwards] };
  }

  const anew = first === undefined ? undefined : shortestWay(draft, first.id, id);
  if (first !== undefined && anew !== undefined) {
    return { ...play, start: first.id, choices: anew };
  }

  return startPlay(draft, id);
};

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
