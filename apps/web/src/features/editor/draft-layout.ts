import {
  initialEdgeId,
  layoutBoxes,
  spacedGaps,
  type BoxLayout,
} from '@/features/story/graph-layout';

import { endsOf, startsOf, type Draft } from './draft';
import { dotPlaces, widthOf, type DotKey } from './draft-node-card';

/**
 * How the story editor's canvas lays out a draft: the cards by flow ids, which stay with a node's
 * position while it is renamed, and the points where the edges leave and enter them.
 */

/** Below this zoom the cards show only their summaries. */
export const FAR_ZOOM = 0.7;

/** The flow id of the edge of the choice `index` of the card `source`. */
export const edgeId = (source: string, index: number) => `${source}-${index}`;

/** The id of the port a choice's edge leaves its card at, by the choice's dot. */
const portId = (source: string, key: DotKey) => `port:${source}:${key}`;

/** Every edge enters its card at a point of its own, so the arrows never end on each other. */
const entryId = (edge: string) => `entry:${edge}`;

/** What the layout depends on: the nodes, their heights, and where and with what text they lead. */
export const structureOf = (draft: Draft, heights: ReadonlyMap<string, number>) =>
  JSON.stringify([
    draft.starts,
    draft.nodes.map((node) => [
      node.id,
      widthOf(node),
      heights.get(node.id),
      node.choices.map((choice) => [choice.to, choice.label]),
    ]),
  ]);

/** The flow id of the node at `index`: by position, so a node keeps its card while renamed. */
export const keyOf = (index: number) => `n${index}`;

/** The index of the node with the flow id `key`. */
export const indexOf = (key: string) => Number(key.slice(1));

/**
 * Where a choice to no node of the draft leads in the keyed draft: nowhere, though it keeps its
 * place among the choices, so its edge id and dot stay those of its index.
 */
export const NOWHERE = '';

/** The draft with the flow ids for node ids; a choice to no node leads `NOWHERE`. */
export const keyedDraft = (draft: Draft): Draft => {
  const keys = new Map(draft.nodes.map((node, index) => [node.id, keyOf(index)]));
  return {
    ...draft,
    starts: startsOf(draft).map((node) => keys.get(node.id)!),
    nodes: draft.nodes.map((node, index) => {
      return {
        ...node,
        id: keyOf(index),
        choices: node.choices.map((choice) => {
          return { ...choice, to: keys.get(choice.to) ?? NOWHERE };
        }),
      };
    }),
  };
};

/**
 * How much larger the labels are drawn than `labelSize` says, at the most while every label
 * shows: the `--edge-label-scale` of 1.4 over the zoom, just before zooming out (`FAR_ZOOM`). The
 * layout keeps room for them at that size, so they stay apart closer up too.
 */
export const LABEL_GROW = 1.4 / FAR_ZOOM;

/**
 * The ids of the choices' edges that run between the same two cards, each with all of its group,
 * itself included, in the order of the choices.
 */
export const parallelEdges = (draft: Draft): ReadonlyMap<string, readonly string[]> =>
  new Map(
    draft.nodes.flatMap((node) => {
      const byTarget = new Map<string, string[]>();
      for (const [index, choice] of node.choices.entries()) {
        if (choice.to !== NOWHERE) {
          byTarget.set(choice.to, [...(byTarget.get(choice.to) ?? []), edgeId(node.id, index)]);
        }
      }

      return [...byTarget.values()].flatMap((group) => group.map((id) => [id, group] as const));
    }),
  );

/** Room between the points where the edges enter a card; less when many lead in. */
const ENTRY_GAP = 16;

/**
 * The ids of the edges into each node: the start dot's first, then the choices' in the order of
 * the nodes and their choices.
 */
export const incomingEdges = (draft: Draft) => {
  const into = new Map<string, string[]>(
    startsOf(draft).map((node) => [node.id, [initialEdgeId(node.id)]]),
  );
  for (const node of draft.nodes) {
    for (const [index, choice] of node.choices.entries()) {
      if (choice.to !== NOWHERE) {
        into.set(choice.to, [...(into.get(choice.to) ?? []), edgeId(node.id, index)]);
      }
    }
  }

  return into;
};

/** Where the edges into a card enter its top, from the left: side by side around its middle. */
export const entryXs = (count: number, width: number): readonly number[] => {
  const gap = Math.min(ENTRY_GAP, (width - 2 * ENTRY_GAP) / Math.max(1, count - 1));
  return Array.from({ length: count }, (_, index) => {
    return width / 2 + (index - (count - 1) / 2) * gap;
  });
};

/** What a layout of the draft is made with besides the draft. */
export interface LayoutRequest {
  readonly heights: ReadonlyMap<string, number>;
  /** How many times the gaps grow. */
  readonly spacing: number;
  /**
   * The edges are drawn as one curve each, straight from their dot to the card they lead to, not
   * along their routes: see `inStartOrder`.
   */
  readonly smooth?: boolean;
}

/**
 * Top to bottom, with the edges leaving at the choices' dots on the bottom edge and entering the
 * next card's top edge, each at a point of its own; `into` gives their order from the left. A
 * node is laid out as early as the nodes leading to it allow.
 */
const layoutPass = (
  draft: Draft,
  { heights, spacing }: LayoutRequest,
  into: ReadonlyMap<string, readonly string[]>,
  out: ReadonlyMap<string, readonly string[]>,
) =>
  layoutBoxes({
    direction: 'DOWN',
    // Every end on one level, so the story's ends read side by side.
    alignEnds: true,
    // The labels are drawn larger than laid out; the room kept for them is that large too.
    labelGrow: LABEL_GROW,
    options: {
      'elk.layered.layering.strategy': 'LONGEST_PATH_SOURCE',
      // Each card over the middle of what it leads to, so the graph spreads to both sides; the
      // default placement keeps the cards to the left of their branches, and it grows to the right.
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      ...spacedGaps(spacing),
    },
    nodes: draft.nodes.map((node) => {
      const height = heights.get(node.id) ?? 0;
      const entries = into.get(node.id) ?? [];
      const width = widthOf(node);
      const places = dotPlaces(node.choices, width, out.get(node.id));
      const xs = entryXs(entries.length, width);
      return {
        id: node.id,
        width,
        height,
        ports: [
          ...entries.map((edge, index) => {
            return { id: entryId(edge), x: xs[index]!, y: 0, side: 'NORTH' as const };
          }),
          // The edge to the end ring leaves an end node in the middle of its bottom edge.
          ...[...node.choices.keys(), 'new' as const].map((key) => {
            return {
              id: portId(node.id, key),
              x: key === 'new' ? places.end : places.choices[key]!,
              y: height,
              side: 'SOUTH' as const,
            };
          }),
        ],
      };
    }),
    edges: draft.nodes.flatMap((node) =>
      node.choices.flatMap((choice, index) => {
        if (choice.to === NOWHERE) {
          return [];
        }

        const id = edgeId(node.id, index);
        return [
          {
            id,
            source: node.id,
            target: choice.to,
            sourcePort: portId(node.id, index),
            targetPort: entryId(id),
            // The plain arrow has no label, nor room laid out for one.
            ...(choice.label === '' ? {} : { label: choice.label }),
            // What a choice becomes, a button or a QR code, is decided later: no icon yet.
            labelIcon: false,
          },
        ];
      }),
    ),
    // A loose node hangs with no edge in: the start dot leads only to the starts.
    initial: startsOf(draft).map((node) => node.id),
    final: endsOf(draft).map((node) => node.id),
    initialPorts: new Map(
      startsOf(draft).map((node) => [node.id, entryId(initialEdgeId(node.id))]),
    ),
    finalPorts: new Map(endsOf(draft).map((node) => [node.id, portId(node.id, 'new')])),
    // Every end has its own ring: a story can end in several places, and they need not meet.
  });

/**
 * The routes with the edges into each card entering it in the order of where they start, from
 * the left, at the same points as before. An edge drawn as one curve straight from its start to
 * its end follows no route, so the order the routes came in by does not keep the curves apart:
 * one from far left entering right of others crosses them right above the card.
 */
const inStartOrder = (
  edges: BoxLayout['edges'],
  into: ReadonlyMap<string, readonly string[]>,
): BoxLayout['edges'] => {
  const moved = new Map(edges);
  for (const ids of into.values()) {
    const routes = ids.flatMap((id) => {
      const route = edges.get(id);
      return route === undefined || route.points.length < 2 ? [] : [{ id, route }];
    });
    const ends = routes
      .map(({ route }) => route.points.at(-1)!)
      .toSorted((left, right) => left.x - right.x);
    const byStart = routes.toSorted(
      (left, right) => left.route.points[0]!.x - right.route.points[0]!.x,
    );
    for (const [order, { id, route }] of byStart.entries()) {
      const end = ends[order]!;
      const [start, ...rest] = route.points;
      const before = rest.at(-2);
      // A point before the end stays straight above it, as the curve comes in upright.
      moved.set(id, {
        ...route,
        points: [
          start!,
          ...rest.slice(0, -2),
          ...(before === undefined ? [] : [{ x: end.x, y: before.y }]),
          end,
        ],
      });
    }
  }

  return moved;
};

/**
 * Laid out twice: the second time the edges enter each card in the order their routes came in
 * the first time, from the left, and leave it in the order their nodes lay the first time, from
 * the left, so they are short and do not cross right above or below the card. The order of the
 * choices is the story's, not the drawing's: the dots go where the edges cross the least. The
 * order of the dots comes back with the layout, by flow id, for the cards to draw them there.
 * Smooth edges then enter in the order of where they start; see `inStartOrder`.
 */
export const layoutDraft = async (draft: Draft, request: LayoutRequest) => {
  const into = incomingEdges(draft);
  const first = await layoutPass(draft, request, into, new Map());
  // Where a route comes from sideways: the last route ends straight down into the card, so the
  // point before its last bend; its start when it has no bends.
  const comesFrom = (edge: string) => {
    const points = first.edges.get(edge)?.points ?? [];
    return points.at(-3)?.x ?? points[0]?.x ?? 0;
  };

  const sorted = new Map(
    [...into].map(([target, edges]) => {
      return [
        target,
        edges.toSorted((left, right) => {
          return comesFrom(left) - comesFrom(right);
        }),
      ] as const;
    }),
  );
  // Where a node lies across: the middle of its card.
  const across = (id: string) => {
    const node = draft.nodes.find((candidate) => {
      return candidate.id === id;
    });
    return (first.nodes.get(id)?.x ?? 0) + (node === undefined ? 0 : widthOf(node) / 2);
  };

  const out = new Map(
    draft.nodes.map((node) => {
      // A choice to no node has no place to lie in: its dot comes last.
      const targets = [
        ...new Set(
          node.choices.flatMap((choice) => {
            return choice.to === NOWHERE ? [] : [choice.to];
          }),
        ),
      ];
      return [node.id, targets.toSorted((left, right) => across(left) - across(right))] as const;
    }),
  );
  const layout = await layoutPass(draft, request, sorted, out);
  return {
    layout:
      request.smooth === true ? { ...layout, edges: inStartOrder(layout.edges, sorted) } : layout,
    out,
  };
};
