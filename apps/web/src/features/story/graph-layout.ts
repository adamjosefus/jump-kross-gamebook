import type { XYPosition } from '@xyflow/react';
import ELK, {
  type ELK as LayoutEngine,
  type ElkExtendedEdge,
  type ElkNode,
} from 'elkjs/lib/elk-api';
import elkWorkerUrl from 'elkjs/lib/elk-worker.min.js?url';

/** Filled dot with an arrow into the first nodes, like the initial state of a state machine. */
export const INITIAL_SIZE = 14;
/** Ringed dot the last nodes lead into, like the final state of a state machine. */
export const FINAL_SIZE = 20;

/** Ids of the start dot, the end rings and the edges to and from them, in the layout's results. */
export const INITIAL_ID = 'graph:initial';
export const initialEdgeId = (target: string) => `graph:initial:${target}`;
export const finalEdgeId = (source: string) => `graph:final:${source}`;
/** The end ring under one node; every end has its own. */
export const finalRingId = (source: string) => `graph:final-ring:${source}`;

/** Room in a group's frame around its nodes; a title, if any, goes outside. */
export const GROUP_PADDING = { top: 20, side: 20, bottom: 20 } as const;

export interface Box extends XYPosition {
  readonly width: number;
  readonly height: number;
}

/** Orthogonal route and label box of an edge, so parallel edges and labels do not overlap. */
export interface EdgeRoute {
  readonly points: readonly XYPosition[];
  readonly label?: Box;
}

export interface BoxLayout {
  /** Top left corners of the nodes, the start dot and the end ring included. */
  readonly nodes: ReadonlyMap<string, XYPosition>;
  readonly edges: ReadonlyMap<string, EdgeRoute>;
  /** Boxes of the groups that have any nodes, by group id. */
  readonly groups: ReadonlyMap<string, Box>;
}

/**
 * A point on a node's border where its edges start or end, e.g. at a choice's button. Without `x`
 * and `y`, ELK places it on its side itself, in the order that crosses the edges the least.
 */
export interface LayoutPort {
  /** Unique among all ports of the layout. */
  readonly id: string;
  /** From the node's top left corner; a node's ports have places all or none. */
  readonly x?: number;
  readonly y?: number;
  readonly side: 'NORTH' | 'EAST' | 'SOUTH' | 'WEST';
}

export interface LayoutNode {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /** Where the node's edges attach; without ports ELK picks the points itself. */
  readonly ports?: readonly LayoutPort[];
}

export interface LayoutEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  /** Text the edge reserves room for, broken into lines by `labelLines`. */
  readonly label?: string;
  /** Off, the label is drawn without an icon, so it takes less room. On by default. */
  readonly labelIcon?: boolean;
  /** Ports of `source` and `target` the edge attaches to. */
  readonly sourcePort?: string;
  readonly targetPort?: string;
}

/** Nodes laid out together inside a box of their own. */
export interface LayoutGroup {
  readonly id: string;
  /** Ids of the nodes inside, in order; a node belongs to one group at most. */
  readonly members: readonly string[];
}

export interface LayoutInput {
  readonly nodes: readonly LayoutNode[];
  /** An edge from or to a node that is not laid out is left out. */
  readonly edges: readonly LayoutEdge[];
  readonly groups?: readonly LayoutGroup[];
  /** Node ids the start dot points at; given, even empty, the dot is laid out. */
  readonly initial?: readonly string[];
  /** Node ids that end the story, each leading into a ring of its own (`finalRingId`). */
  readonly final?: readonly string[];
  /** Ports of the nodes the start dot's edges enter and the end ring's edges leave, by node id. */
  readonly initialPorts?: ReadonlyMap<string, string>;
  readonly finalPorts?: ReadonlyMap<string, string>;
  /**
   * The nodes that end the story all in the last layer, and their rings in one after it, so the
   * ends line up; off by default, when an end lies as early as the edges into it allow.
   */
  readonly alignEnds?: boolean;
  /**
   * The nodes of one level start on one line, whatever their sizes: side by side in a row when the
   * graph runs down. Off by default, when each lies in its level by its edges in and out.
   */
  readonly alignLevels?: boolean;
  /**
   * How many times as large the labels are drawn as `labelSize` says, so the layout keeps room
   * for them at that size; 1 by default.
   */
  readonly labelGrow?: number;
  /** Where the layers follow each other; down by default. */
  readonly direction?: 'DOWN' | 'RIGHT';
  /** ELK options of this layout over `LAYOUT_OPTIONS`. */
  readonly options?: Readonly<Record<string, string>>;
}

/**
 * The ELK layout engine, in a Web Worker of its own: the engine is about 1.5 MB of code and a large
 * story takes it a while, so it neither weighs on the page's bundle nor holds up the page. Made on
 * the first layout and kept for the next ones.
 */
let engine: LayoutEngine | undefined;

/**
 * Lays out with `next` from now on instead of the engine in a Web Worker. Tests run in Node, which
 * has no Web Workers, and give the engine running in their own thread.
 */
export const setLayoutEngine = (next: LayoutEngine): void => {
  engine = next;
};

const layoutEngine = (): LayoutEngine => {
  engine ??= new ELK({ workerUrl: elkWorkerUrl });
  return engine;
};

/** Longest line of a label, in characters; a longer word keeps its own line. */
const LABEL_LINE_LENGTH = 14;
export const LABEL_LINE_HEIGHT = 14;

/** Words of a label broken into lines, so a long choice stays compact. */
export const labelLines = (text: string): readonly string[] =>
  text.split(' ').reduce<readonly string[]>((lines, word) => {
    const last = lines.at(-1);
    if (last === undefined) {
      return [word];
    }

    return `${last} ${word}`.length <= LABEL_LINE_LENGTH
      ? [...lines.slice(0, -1), `${last} ${word}`]
      : [...lines, word];
  }, []);

/** Room of a label's padding, and of its icon with the padding. */
const LABEL_PADDING = 8;
const LABEL_ICON_ROOM = 22;

/**
 * Width of a character of a label, a little over the 5.5 pixels a Czech label takes on average,
 * so a line of wide letters still fits.
 */
const LABEL_CHAR_WIDTH = 6;

/** Rough size of a label, with its icon or without; ELK only needs it to reserve space. */
export const labelSize = (text: string, icon = true) => {
  const lines = labelLines(text);
  return {
    width:
      Math.ceil(Math.max(...lines.map((line) => line.length)) * LABEL_CHAR_WIDTH) +
      (icon ? LABEL_ICON_ROOM : LABEL_PADDING),
    height: LABEL_LINE_HEIGHT * lines.length,
  };
};

/** The side of a level its nodes start at, by the graph's direction. */
const LEVEL_START = { DOWN: 'TOP', RIGHT: 'LEFT' } as const;

/**
 * How nodes and edges are spaced and routed. ELK does not pass these down, so a group gets them
 * too; its nodes would otherwise sit closer together than those outside groups.
 */
export const LAYOUT_OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'DOWN',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.spacing.nodeNode': '48',
  'elk.spacing.edgeEdge': '16',
  'elk.spacing.edgeLabel': '4',
  'elk.layered.spacing.nodeNodeBetweenLayers': '64',
  'elk.layered.spacing.edgeNodeBetweenLayers': '24',
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.edgeLabels.inline': 'true',
} as const;

/** The gaps of `LAYOUT_OPTIONS` that grow with the spacing chosen in a graph's toolbar. */
const SPACED_GAPS = [
  'elk.spacing.nodeNode',
  'elk.layered.spacing.nodeNodeBetweenLayers',
  'elk.layered.spacing.edgeNodeBetweenLayers',
] as const;

/** ELK options with the gaps between nodes and layers `spacing` times as large. */
export const spacedGaps = (spacing: number): Readonly<Record<string, string>> =>
  Object.fromEntries(
    SPACED_GAPS.map((option) => [option, String(Number(LAYOUT_OPTIONS[option]) * spacing)]),
  );

/** Every node of the result, nested ones included; coordinates are absolute (`ROOT`). */
const flatten = (node: ElkNode): readonly ElkNode[] =>
  (node.children ?? []).flatMap((child) => [child, ...flatten(child)]);

/** Group boxes get ids of their own, so a group may share its id with a node. */
const groupBoxId = (id: string) => `group:${id}`;

/** Orthogonal route and label box ELK computed for an edge. */
const routeOf = (edge: ElkExtendedEdge): EdgeRoute => {
  const section = edge.sections?.[0];
  const label = edge.labels?.[0];
  return {
    points:
      section === undefined
        ? []
        : [section.startPoint, ...(section.bendPoints ?? []), section.endPoint],
    ...(label === undefined
      ? {}
      : {
          label: {
            x: label.x ?? 0,
            y: label.y ?? 0,
            width: label.width ?? 0,
            height: label.height ?? 0,
          },
        }),
  };
};

/**
 * Layered top-down layout of boxes with orthogonal edges; groups are laid out inside boxes of
 * their own, and the start dot and end ring are added around the nodes when asked for.
 */
export const layoutBoxes = async ({
  nodes,
  edges,
  groups = [],
  initial,
  final = [],
  initialPorts = new Map(),
  finalPorts = new Map(),
  direction = 'DOWN',
  alignEnds = false,
  alignLevels = false,
  labelGrow = 1,
  options: extra = {},
}: LayoutInput): Promise<BoxLayout> => {
  const known = new Map(nodes.map((node) => [node.id, node]));
  const grouped = new Set(groups.flatMap((group) => group.members));
  const options = { ...LAYOUT_OPTIONS, 'elk.direction': direction, ...extra };
  const lastLayer = new Set(alignEnds ? final : []);
  const layer = (id: string) => {
    return {
      ...(lastLayer.has(id) ? { 'elk.layered.layering.layerConstraint': 'LAST' } : {}),
      ...(alignLevels ? { 'elk.alignment': LEVEL_START[direction] } : {}),
    };
  };

  const box = ({ id, width, height, ports }: LayoutNode): ElkNode => {
    if (ports === undefined) {
      return { id, width, height, layoutOptions: layer(id) };
    }

    return {
      id,
      width,
      height,
      layoutOptions: {
        'elk.portConstraints': ports.every((port) => port.x !== undefined)
          ? 'FIXED_POS'
          : 'FIXED_SIDE',
        ...layer(id),
      },
      ports: ports.map((port) => {
        return {
          id: port.id,
          ...(port.x === undefined ? {} : { x: port.x }),
          ...(port.y === undefined ? {} : { y: port.y }),
          width: 0,
          height: 0,
          layoutOptions: { 'elk.port.side': port.side },
        };
      }),
    };
  };

  const members = (group: LayoutGroup) =>
    group.members.flatMap((id) => {
      const node = known.get(id);
      return node === undefined ? [] : [box(node)];
    });
  const boxes = groups.flatMap((group) => {
    const children = members(group);
    return children.length === 0 ? [] : [{ id: groupBoxId(group.id), group: group.id, children }];
  });
  const linked = (edge: LayoutEdge) => known.has(edge.source) && known.has(edge.target);
  const starts = (initial ?? []).filter((id) => known.has(id));
  const ends = final.filter((id) => known.has(id));
  const input: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.json.shapeCoords': 'ROOT',
      'elk.json.edgeCoords': 'ROOT',
      ...options,
    },
    children: [
      ...nodes.filter((node) => !grouped.has(node.id)).map(box),
      ...boxes.map(({ id, children }) => ({
        id,
        layoutOptions: {
          ...options,
          'elk.padding': `[top=${GROUP_PADDING.top},left=${GROUP_PADDING.side},bottom=${GROUP_PADDING.bottom},right=${GROUP_PADDING.side}]`,
        },
        children,
      })),
      ...(initial === undefined
        ? []
        : [{ id: INITIAL_ID, width: INITIAL_SIZE, height: INITIAL_SIZE }]),
      ...ends.map((id) => ({
        id: finalRingId(id),
        width: FINAL_SIZE,
        height: FINAL_SIZE,
        ...(alignEnds
          ? { layoutOptions: { 'elk.layered.layering.layerConstraint': 'LAST_SEPARATE' } }
          : {}),
      })),
    ],
    edges: [
      ...starts.map((id) => ({
        id: initialEdgeId(id),
        sources: [INITIAL_ID],
        targets: [initialPorts.get(id) ?? id],
      })),
      ...edges.filter(linked).map((edge) => ({
        id: edge.id,
        sources: [edge.sourcePort ?? edge.source],
        targets: [edge.targetPort ?? edge.target],
        ...(edge.label === undefined
          ? {}
          : {
              labels: [
                (({ width, height }) => ({
                  text: edge.label,
                  width: width * labelGrow,
                  height: height * labelGrow,
                }))(labelSize(edge.label, edge.labelIcon ?? true)),
              ],
            }),
      })),
      ...ends.map((id) => ({
        id: finalEdgeId(id),
        sources: [finalPorts.get(id) ?? id],
        targets: [finalRingId(id)],
      })),
    ],
  };
  const result = await layoutEngine().layout(input);
  const all = flatten(result);
  const groupOf = new Map(boxes.map(({ id, group }) => [id, group]));
  return {
    nodes: new Map(
      all
        .filter((child) => !groupOf.has(child.id))
        .map((child) => [child.id, { x: child.x ?? 0, y: child.y ?? 0 }]),
    ),
    groups: new Map(
      all.flatMap((child) => {
        const group = groupOf.get(child.id);
        return group === undefined
          ? []
          : [
              [
                group,
                {
                  x: child.x ?? 0,
                  y: child.y ?? 0,
                  width: child.width ?? 0,
                  height: child.height ?? 0,
                },
              ] as const,
            ];
      }),
    ),
    // With the edges of the nested nodes too: ELK may move an edge into the box it stays in.
    edges: new Map(
      [result, ...all].flatMap((node) => node.edges ?? []).map((edge) => [edge.id, routeOf(edge)]),
    ),
  };
};

/**
 * The routes with the edges into each card entering it in the order of where they start, from
 * the left, at the same points as before. An edge drawn as one curve straight from its start to
 * its end follows no route, so the order the routes came in by does not keep the curves apart:
 * one from far left entering right of others crosses them right above the card.
 */
export const inStartOrder = (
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
