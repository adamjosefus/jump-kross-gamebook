import { initialEdgeId } from '@/features/story/graph-layout';
import { czechPlural } from '@/lib/czech-plural';

import { NEXT_LABEL, startsOf, type Draft } from './draft';
import type { Removal } from './draft-edit';
import { indexOf } from './draft-layout';

/** The cards and edges selected, by flow id. */
export interface Selection {
  readonly nodes: readonly string[];
  readonly edges: readonly string[];
}

export const NO_SELECTION: Selection = { nodes: [], edges: [] };

/** The list with `item` added, or taken away when it is there. */
export const toggled = (items: readonly string[], item: string): readonly string[] =>
  items.includes(item)
    ? items.filter((other) => {
        return other !== item;
      })
    : [...items, item];

/** What a selectable edge stands for: a choice by its card and index, or the start's arrow. */
export type EdgePick =
  | { readonly kind: 'choice'; readonly source: string; readonly index: number }
  | { readonly kind: 'start'; readonly target: string };

/**
 * What of the selection still points at the same thing after the draft changed from `before` to
 * `after`, as by an undo or a node removed in the detail: the selection is by position, and a
 * position may hold another node now. A node just drawn out, at a position empty before, stays.
 */
export const keptSelection = (selection: Selection, before: Draft, after: Draft): Selection => {
  const sameNode = (key: string) => {
    const was = before.nodes[indexOf(key)];
    const is = after.nodes[indexOf(key)];
    return is !== undefined && (was === undefined || was.id === is.id);
  };

  const nodes = selection.nodes.filter(sameNode);
  const edges = selection.edges.filter((edge) => {
    const pick = pickOfEdge(edge);
    if (pick === undefined) {
      return false;
    }

    if (pick.kind === 'start') {
      const node = after.nodes[indexOf(pick.target)];
      return (
        sameNode(pick.target) &&
        node !== undefined &&
        startsOf(after).some((start) => {
          return start.id === node.id;
        })
      );
    }

    const was = before.nodes[indexOf(pick.source)]?.choices[pick.index];
    const is = after.nodes[indexOf(pick.source)]?.choices[pick.index];
    return sameNode(pick.source) && is !== undefined && was?.to === is.to;
  });
  if (nodes.length === selection.nodes.length && edges.length === selection.edges.length) {
    return selection;
  }

  return { nodes, edges };
};

/** What the edge `id` stands for; none for the ends' edges, which cannot be selected. */
export const pickOfEdge = (id: string): EdgePick | undefined => {
  const choice = /^(n\d+)-(\d+)$/.exec(id);
  if (choice !== null) {
    return { kind: 'choice', source: choice[1]!, index: Number(choice[2]) };
  }

  const start = /^(n\d+)$/.exec(id.slice(initialEdgeId('').length));
  if (id.startsWith(initialEdgeId('')) && start !== null) {
    return { kind: 'start', target: start[1]! };
  }

  return undefined;
};

/** How a choice is named to the author: the button's text, or „Další“ for the plain arrow. */
const edgeText = (label: string) => (label === '' ? NEXT_LABEL : label);

/** A removal of what was selected on the canvas, waiting for the author's yes. */
export interface RemovalQuestion {
  /** The question the dialog asks, naming what goes. */
  readonly question: string;
  /** What else goes with it, and that it can be undone. */
  readonly detail: string;
  /** What `removeAll` takes away on a yes. */
  readonly removal: Removal;
}

/**
 * The question to ask before `removing` goes from `draft`, and what then goes; nothing when none of
 * it is in the draft any more.
 */
export const removalOf = (draft: Draft, removing: Selection): RemovalQuestion | undefined => {
  const removedNodes = removing.nodes.flatMap((key) => {
    const node = draft.nodes[indexOf(key)];
    return node === undefined ? [] : [node];
  });
  const picks = removing.edges.flatMap((edge) => {
    const pick = pickOfEdge(edge);
    return pick === undefined ? [] : [pick];
  });
  const choices = picks.flatMap((pick) => {
    const node = pick.kind === 'choice' ? draft.nodes[indexOf(pick.source)] : undefined;
    const choice = pick.kind === 'choice' ? node?.choices[pick.index] : undefined;
    return node === undefined || choice === undefined || pick.kind !== 'choice'
      ? []
      : [{ node, choice, index: pick.index }];
  });
  const starts = picks.flatMap((pick) => {
    const node = pick.kind === 'start' ? draft.nodes[indexOf(pick.target)] : undefined;
    return node === undefined ? [] : [node];
  });
  const removal: Removal = {
    nodes: removedNodes.map((node) => node.id),
    choices: choices.map(({ node, index }) => ({ id: node.id, index })),
    starts: starts.map((node) => node.id),
  };

  const [node] = removedNodes;
  const [choice] = choices;
  const [start] = starts;
  const count = removedNodes.length + choices.length + starts.length;
  if (count === 0) {
    return undefined;
  }

  if (count === 1 && node !== undefined) {
    return {
      question: `Smazat uzel ${node.id}?`,
      detail: 'Volby, které do něj vedou, se smažou taky. Vrátit to jde tlačítkem Zpět.',
      removal,
    };
  }

  if (count === 1 && start !== undefined) {
    return {
      question: `Smazat šipku začátku do uzlu ${start.id}?`,
      detail: 'Uzel zůstane. Vrátit to jde tlačítkem Zpět.',
      removal,
    };
  }

  if (count === 1 && choice !== undefined) {
    return {
      question: `Smazat volbu „${edgeText(choice.choice.label)}“ uzlu ${choice.node.id}?`,
      detail: `Vede do uzlu ${choice.choice.to}; ten zůstane. Vrátit to jde tlačítkem Zpět.`,
      removal,
    };
  }

  const arrows = choices.length + starts.length;
  const parts = [
    ...(removedNodes.length > 0
      ? [`${removedNodes.length} ${czechPlural(removedNodes.length, 'uzel', 'uzly', 'uzlů')}`]
      : []),
    ...(arrows > 0 ? [`${arrows} ${czechPlural(arrows, 'šipku', 'šipky', 'šipek')}`] : []),
  ];
  return {
    question: `Smazat ${parts.join(' a ')}?`,
    detail:
      removedNodes.length > 0
        ? 'Volby, které do smazaných uzlů vedou, se smažou taky. Vrátit to jde tlačítkem Zpět.'
        : 'Uzly zůstanou. Vrátit to jde tlačítkem Zpět.',
    removal,
  };
};
