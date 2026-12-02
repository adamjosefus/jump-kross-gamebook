import { nodeType, sampleTeam, segmentsOf, startNode } from './engine.ts';
import {
  attempt,
  exploreTeams,
  MAX_VISITS,
  multipleStartsProblem,
  NO_START_PROBLEM,
  offeredTo,
  playingTeams,
  truncatedProblem,
  unreachableProblem,
  type Offered,
} from './explore.ts';
import {
  choiceName,
  type AnyNode,
  type Chapter,
  type Choice,
  type ScanChoice,
  type Story,
  type Team,
} from './story.ts';
import type { NodeType, State } from './types.ts';

export interface GraphChoice {
  /** Button text, or the code's name for a QR choice. */
  readonly label: string;
  /** Set on QR choices: the number of the code that takes the choice. */
  readonly code?: number;
  readonly target: string;
  /** The choice comes from a `choices` or `scans` function, so not every state offers it. */
  readonly conditional: boolean;
  /**
   * For a choice from a function: whether the function offers it to any team in the node's preview
   * state; unknown without one. A fixed choice is always offered.
   */
  readonly available?: boolean;
}

export interface NodePreview {
  /** State the team has on arrival, along the first path from the start. */
  readonly state?: State;
  /** Text of every segment, markdown; empty for a segment with only a picture. */
  readonly segments: readonly string[];
}

export interface GraphNode {
  readonly id: string;
  readonly type: NodeType;
  /** `segments` is a function of the state. */
  readonly dynamic: boolean;
  /** Reachable from the start. */
  readonly reached: boolean;
  /** The chapter the node belongs to, by id. */
  readonly chapter?: string;
  /** Missing for dynamic nodes the start never reaches, or when the segments throw. */
  readonly preview?: NodePreview;
  readonly choices: readonly GraphChoice[];
}

/** The shape of a story: serializable, for the admin. */
export interface GameGraph {
  /** The node anyone sees before scanning a team's code; the login leads from it to the start. */
  readonly introNode: string;
  /** The node the game ends at. */
  readonly outroNode: string;
  /** Node ids in definition order. */
  readonly order: readonly string[];
  /** The node every team starts at; the previews are computed from it. */
  readonly start?: string;
  /**
   * Set when some team's exploration hit its limit of (node, state) pairs: nodes, edges and
   * previews beyond it are missing, so a node that is not `reached` may still be reachable.
   */
  readonly truncated?: boolean;
  readonly nodes: Readonly<Record<string, GraphNode>>;
  /** In definition order, with whether their time counts towards the result. */
  readonly chapters: readonly Chapter[];
}

/** A button or a QR choice as an edge of the graph; `code` is set for a QR choice. */
interface Edge {
  readonly label: string;
  readonly code: number | undefined;
  readonly goto: string;
}

/** QR edges are labelled with the code's name, the team never sees a label for them. */
const scanEdge = (story: Story, scan: ScanChoice<State, string>): Edge => ({
  ...scan,
  label: story.codes.find((qrCode) => qrCode.id === scan.code)?.name ?? `Kód ${scan.code}`,
  code: scan.code,
});

const choiceEdge = (choice: Choice<State, string>): Edge => ({
  ...choice,
  label: choiceName(choice),
  code: undefined,
});

/** Fixed buttons and QR choices of a node, in definition order, as one list of edges. */
const transitionsOf = (story: Story, node: AnyNode): readonly Edge[] => [
  ...(typeof node.choices === 'function' ? [] : (node.choices ?? [])).map(choiceEdge),
  ...(typeof node.scans === 'function' ? [] : (node.scans ?? [])).map((scan) =>
    scanEdge(story, scan),
  ),
];

/**
 * Edges of a node's `choices` or `scans` functions among what it offers, each with its position in
 * its list; fixed lists are drawn by `transitionsOf`.
 */
const functionEdges = (
  story: Story,
  node: AnyNode,
  { choices, scans }: Offered,
): readonly { readonly edge: Edge; readonly index: number }[] => [
  ...(typeof node.choices === 'function'
    ? choices.map((choice, index) => ({ edge: choiceEdge(choice), index }))
    : []),
  ...(typeof node.scans === 'function'
    ? scans.map((scan, index) => ({ edge: scanEdge(story, scan), index }))
    : []),
];

/**
 * One edge per kind, position, code and target, so a label with the team's name draws one edge but
 * two codes leading to the same node stay two.
 */
const edgeKey = (edge: Edge, index: number) =>
  JSON.stringify([
    edge.code === undefined ? 'choice' : 'scan',
    index,
    edge.code ?? null,
    edge.goto,
  ]);

/**
 * Keys of the edges a node's functions offer to any team in `state`; a function that throws offers
 * none, the validation reports that.
 */
const offeredEdgeKeys = (
  story: Story,
  node: AnyNode,
  state: State,
  teams: readonly Team[],
): ReadonlySet<string> =>
  new Set(
    teams.flatMap((team) => {
      const offered = attempt(() => offeredTo(node, state, team));
      return offered.ok
        ? functionEdges(story, node, offered.value).map(({ edge, index }) => edgeKey(edge, index))
        : [];
    }),
  );

interface Exploration {
  /** State on arrival at every reachable node, from the first pair of any team that reaches it. */
  readonly states: ReadonlyMap<string, State>;
  /** Edges of `choices` and `scans` functions per node, over all states and teams, by `edgeKey`. */
  readonly edges: ReadonlyMap<string, ReadonlyMap<string, Edge>>;
  /** Some team's exploration hit `MAX_VISITS`, so the graph may miss nodes and edges. */
  readonly truncated: boolean;
}

/**
 * The union of what the teams reach, each on its own, because what a `choices` or `scans` function
 * gives can depend on the state and the team. The teams' pairs are taken in turns, each team's
 * breadth first, so states and edges come roughly in the order of their distance from the start.
 */
const explore = (story: Story, start: string): Exploration => {
  const explored = exploreTeams(story, start, MAX_VISITS);
  // The maps are filled in place, an immutable version would copy them on every pair.
  const states = new Map<string, State>();
  const edges = new Map<string, Map<string, Edge>>();
  const longest = Math.max(0, ...explored.map(({ played }) => played.length));
  const inTurns = Array.from({ length: longest }, (_unused, position) =>
    explored.flatMap(({ played }) => played.slice(position, position + 1)),
  ).flat();
  for (const { node: id, state, offered } of inTurns) {
    if (!states.has(id)) {
      states.set(id, state);
    }

    if (!offered.ok) {
      continue;
    }

    const known = edges.get(id) ?? new Map<string, Edge>();
    for (const { edge, index } of functionEdges(story, story.nodes[id]!, offered.value)) {
      const key = edgeKey(edge, index);
      if (!known.has(key)) {
        known.set(key, edge);
      }
    }

    edges.set(id, known);
  }

  return { states, edges, truncated: explored.some(({ truncated }) => truncated) };
};

const previewOf = (
  node: AnyNode,
  state: State | undefined,
  team: Team,
): NodePreview | undefined => {
  if (typeof node.segments === 'function' && state === undefined) {
    return undefined;
  }

  try {
    const segments = segmentsOf(node, state ?? {}, team);
    return {
      ...(state === undefined ? {} : { state }),
      segments: segments.map((segment) => segment.content),
    };
  } catch {
    return undefined;
  }
};

/** Graph with previews computed from the start. */
export const toGraph = (story: Story): GameGraph => {
  const from = startNode(story);
  const teams = playingTeams(story);
  const explored: Exploration =
    from === undefined
      ? { states: new Map(), edges: new Map(), truncated: false }
      : explore(story, from);
  const { states } = explored;
  return {
    introNode: story.introNode,
    outroNode: story.outroNode,
    order: story.order,
    ...(from === undefined ? {} : { start: from }),
    ...(explored.truncated ? { truncated: true } : {}),
    chapters: story.chapters,
    nodes: Object.fromEntries(
      story.order.map((id) => {
        const node = story.nodes[id]!;
        const state = states.get(id);
        const preview = previewOf(node, state, sampleTeam(story));
        const offered =
          state === undefined ? undefined : offeredEdgeKeys(story, node, state, teams);
        const graphNode: GraphNode = {
          id,
          type: nodeType(story, id),
          dynamic: typeof node.segments === 'function',
          // Everyone sees the intro, without a state.
          reached: id === story.introNode || state !== undefined,
          ...(node.chapter === undefined ? {} : { chapter: node.chapter }),
          ...(preview === undefined ? {} : { preview }),
          choices: [
            ...transitionsOf(story, node).map((edge) => graphChoice(edge, false)),
            ...[...(explored.edges.get(id) ?? [])].map(([key, edge]) => ({
              ...graphChoice(edge, true),
              ...(offered === undefined ? {} : { available: offered.has(key) }),
            })),
          ],
        };
        return [id, graphNode];
      }),
    ),
  };
};

const graphChoice = (edge: Edge, conditional: boolean): GraphChoice => ({
  label: edge.label,
  ...(edge.code === undefined ? {} : { code: edge.code }),
  target: edge.goto,
  conditional,
});

/**
 * Structural mistakes the type checker cannot see. When the exploration was cut short, a node it
 * did not reach may still be reachable, so unreachable nodes are not reported then.
 */
export const graphProblems = (graph: GameGraph): readonly string[] => {
  const starts = graph.order.filter((id) => graph.nodes[id]!.type === 'start');
  if (starts.length === 0) {
    return [NO_START_PROBLEM];
  }

  return [
    ...(starts.length > 1 ? [multipleStartsProblem(starts)] : []),
    ...(graph.truncated === true ? [truncatedProblem(MAX_VISITS)] : []),
    ...graph.order.flatMap((id) =>
      graph.nodes[id]!.choices.flatMap(({ target }) =>
        Object.hasOwn(graph.nodes, target) ? [] : [`Uzel ${id} vede na neexistující ${target}.`],
      ),
    ),
    ...(graph.truncated === true
      ? []
      : graph.order.flatMap((id) => (graph.nodes[id]!.reached ? [] : [unreachableProblem(id)]))),
  ];
};
