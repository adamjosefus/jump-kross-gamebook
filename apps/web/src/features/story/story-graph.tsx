import '@xyflow/react/dist/style.css';
import type { GameGraph, GraphNode } from '@gamebook/core';
import { IconWalk } from '@tabler/icons-react';
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  useReactFlow,
  useStore,
  type Node,
  type NodeProps,
  type XYPosition,
} from '@xyflow/react';
import * as React from 'react';
import Markdown from 'react-markdown';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { TeamAvatar } from '@/features/teams/team-avatar';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

import {
  ARROW_HEAD,
  FinalDot,
  InitialDot,
  labelsOnLines,
  RouteEdgeView,
  ScreenLines,
  SELECTED_OUTLINE,
  smoothLine,
  type FinalFlowNode,
  type InitialFlowNode,
  type RouteEdge,
} from './graph-edges';
import { EDGE_STYLE_ICON, SPACING_ICON } from './graph-glyphs';
import {
  finalEdgeId,
  finalRingId,
  INITIAL_ID,
  initialEdgeId,
  inStartOrder,
  layoutBoxes,
  spacedGaps,
  type BoxLayout,
} from './graph-layout';
import { ToolbarSegments, ToolbarSeparator } from './graph-toolbar';
import {
  DEFAULT_GRAPH_VIEW,
  EDGE_STYLE_TEXT,
  EDGE_STYLES,
  SPACING_FACTOR,
  SPACING_TEXT,
  SPACINGS,
  type GraphView,
} from './graph-view';
import { tagColor, type TagColor } from './tag-colors';

const NODE_WIDTH = 240;
const NODE_HEIGHT = 136;
/** Delay in ms, so moving the pointer across the graph does not flash a tooltip on every node. */
const STATE_TOOLTIP_DELAY = 300;

/** Hues of the chapters, in definition order; they repeat after the last one. */
const CHAPTER_HUES = [250, 150, 40, 320, 95, 200] as const;

const chapterHue = (graph: GameGraph, chapter: string | undefined) => {
  const index = graph.chapters.findIndex((known) => known.id === chapter);
  return index < 0 ? undefined : CHAPTER_HUES[index % CHAPTER_HUES.length]!;
};

const chapterFrameId = (id: string) => `chapter:${id}`;

/**
 * Layouts by graph structure, so choosing another start does not lay the graph out again. A
 * module-wide cache that fills up as graphs are shown; it is mutable by design.
 */
const layouts = new Map<string, Promise<BoxLayout>>();

const structureOf = (graph: GameGraph) =>
  graph.order
    .map((id) => {
      const node = graph.nodes[id]!;
      const choices = node.choices.map((choice) => `${choice.target}:${choice.label}`).join(',');
      return `${id}:${node.type}@${node.chapter ?? ''}>${choices}`;
    })
    .join(';')
    // The chapters' frames change the layout too.
    .concat(`|${graph.chapters.map((chapter) => chapter.id).join(',')}`);

const edgeId = (source: string, index: number) => `${source}-${index}`;
const loginEdgeId = (start: string) => `graph:login:${start}`;

/** Teams reach the start by scanning their login code after the intro. */
const LOGIN_LABEL = 'Kód týmu';
const startsOf = (graph: GameGraph) =>
  graph.order.filter((id) => graph.nodes[id]!.type === 'start');
const endsOf = (graph: GameGraph) => graph.order.filter((id) => graph.nodes[id]!.type === 'end');

/** Ports of a smooth graph's edges: each leaves its card's bottom and enters the next one's top. */
const exitPort = (edge: string) => `${edge}:out`;
const entryPort = (edge: string) => `${edge}:in`;

/**
 * Layered top-down layout; depends only on the nodes and edges, not on the previews. With
 * `grouped`, the nodes of each chapter are laid out inside a box of their own; `spacing` times
 * the gaps between the nodes. With `smooth`, every edge leaves its card's bottom and enters the
 * next one's top, an edge back up to an earlier card too, and the edges into a card enter it in
 * the order of where they start, as in the editor: they are drawn as one upright curve each.
 */
const layout = async (
  graph: GameGraph,
  grouped: boolean,
  spacing: number,
  smooth: boolean,
): Promise<BoxLayout> => {
  const hasIntro = Object.hasOwn(graph.nodes, graph.introNode);
  const edges = [
    ...graph.order.flatMap((id) =>
      graph.nodes[id]!.choices.map((choice, index) => ({
        id: edgeId(id, index),
        source: id,
        target: choice.target,
        label: choice.label,
      })),
    ),
    ...(hasIntro
      ? startsOf(graph).map((id) => ({
          id: loginEdgeId(id),
          source: graph.introNode,
          target: id,
          label: LOGIN_LABEL,
        }))
      : []),
  ].filter((edge) => Object.hasOwn(graph.nodes, edge.target));
  const ends = endsOf(graph);
  /** The edges into each node, the start dot's included. */
  const into = new Map(
    graph.order.map((id) => [
      id,
      [
        ...(hasIntro && id === graph.introNode ? [initialEdgeId(id)] : []),
        ...edges.filter((edge) => edge.target === id).map((edge) => edge.id),
      ],
    ]),
  );
  const result = await layoutBoxes({
    nodes: graph.order.map((id) => ({
      id,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      ...(smooth
        ? {
            ports: [
              ...(into.get(id) ?? []).map((edge) => ({
                id: entryPort(edge),
                side: 'NORTH' as const,
              })),
              ...[
                ...edges.filter((edge) => edge.source === id).map((edge) => edge.id),
                ...(ends.includes(id) ? [finalEdgeId(id)] : []),
              ].map((edge) => ({ id: exitPort(edge), side: 'SOUTH' as const })),
            ],
          }
        : {}),
    })),
    edges: smooth
      ? edges.map((edge) => ({
          ...edge,
          sourcePort: exitPort(edge.id),
          targetPort: entryPort(edge.id),
        }))
      : edges,
    ...(grouped
      ? {
          groups: graph.chapters.map((chapter) => ({
            id: chapter.id,
            members: graph.order.filter((id) => graph.nodes[id]!.chapter === chapter.id),
          })),
        }
      : {}),
    initial: hasIntro ? [graph.introNode] : [],
    // Every end has its own ring, as in the editor: a story can end in several places.
    final: ends,
    ...(smooth
      ? {
          initialPorts: new Map(
            hasIntro ? [[graph.introNode, entryPort(initialEdgeId(graph.introNode))]] : [],
          ),
          finalPorts: new Map(ends.map((id) => [id, exitPort(finalEdgeId(id))])),
        }
      : {}),
    options: spacedGaps(spacing),
  });
  return smooth ? { ...result, edges: inStartOrder(result.edges, into) } : result;
};

const edgeTypes = { route: RouteEdgeView } as const;

/** A clan standing on a node, shown as a colored avatar on its card. */
export interface GraphTeam {
  readonly id: number;
  readonly name: string;
  readonly node?: string;
}

type StoryFlowNode = Node<
  {
    readonly node: GraphNode;
    readonly teams: readonly GraphTeam[];
    readonly visits: number | undefined;
    readonly focused: boolean;
    /** Of the id tag, from the editor's palette by the node's order here; the same node may have
     * another color in a draft, whose order is the file's. */
    readonly color: TagColor;
  },
  'story'
>;

type ChapterFlowNode = Node<
  {
    readonly name: string;
    readonly hue: number;
    /** False for a chapter left out of the teams' results. */
    readonly counts: boolean;
    readonly width: number;
    readonly height: number;
  },
  'chapter'
>;

/**
 * A chapter around its nodes: an outline in the chapter's color on a faint fill, lighter in light
 * mode and darker in dark mode, and its name outside along the left edge, read from the bottom up.
 * The outline of a chapter that does not count towards the result is dashed, and its name says so.
 * ELK lays the nodes of a chapter out inside it, so frames never overlap.
 */
const ChapterFrame = ({
  data: { name, hue, counts, width, height },
}: NodeProps<ChapterFlowNode>) => (
  <div
    className={cn(
      'relative rounded-2xl border-2 bg-white/10 dark:bg-black/10',
      !counts && 'border-dashed',
    )}
    style={{
      width,
      height,
      borderColor: `oklch(0.65 0.14 ${hue} / 0.55)`,
    }}
  >
    <div
      // A name longer than the frame is cut short with an ellipsis; the whole one is in the title.
      className='absolute top-3 right-full mr-2 max-h-[calc(100%-1.5rem)] rotate-180 truncate text-sm font-semibold tracking-wide uppercase [writing-mode:vertical-rl]'
      style={{ color: `oklch(0.55 0.15 ${hue})` }}
      title={counts ? name : `${name}: čas se do výsledku nepočítá`}
    >
      {name}
      {!counts && <span className='font-normal normal-case'> · nepočítá se</span>}
    </div>
  </div>
);
/** All the segments as one text, for a card to shorten as a whole. */
const textOf = (segments: readonly string[]) =>
  segments.filter((block) => block.trim() !== '').join('\n\n');

const NO_PREVIEW = 'Obsah závisí na stavu a tento start sem nevede.';

/** Tells the edges taken by scanning a QR code from the ones taken by a button. */
const SCAN_EDGE_COLOR = {
  light: 'oklch(0.42 0.18 258)',
  dark: 'oklch(0.75 0.14 250)',
} as const;

/** A quiet tag on a card, as the editor's „začátek“ and „konec“. */
const CARD_TAG = 'rounded-md bg-muted px-1.5 py-0.5';

/** Above the nodes, so an arrow is drawn over the line around its target. */
const FOCUSED_EDGE_Z_INDEX = 1001;

/**
 * Node card, in the editor's look: id tag in the node's color, kind and the text of all its
 * segments, shortened as a whole. Its outline is a ring as wide on the screen at any zoom.
 */
const StoryNodeCard = ({
  data: { node, teams, visits, focused, color },
}: NodeProps<StoryFlowNode>) => {
  const preview = node.preview;
  const stateEntries = Object.entries(preview?.state ?? {});
  return (
    <div className='relative' style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}>
      <Handle type='target' position={Position.Top} className='opacity-0' />
      <Tooltip delayDuration={STATE_TOOLTIP_DELAY}>
        <TooltipTrigger asChild>
          <div
            className={cn(
              // The border only keeps its room; the outline is a ring around it.
              'flex size-full cursor-pointer flex-col gap-2.5 overflow-hidden rounded-lg border border-transparent bg-card/70 p-2.5 text-card-foreground shadow-xs ring-[length:var(--line,1px)] ring-border backdrop-blur-xs hover:ring-foreground',
              node.type !== 'passage' && 'ring-foreground/60',
              !node.reached && teams.length === 0 && 'opacity-40',
              teams.length > 0 && 'ring-[length:calc(2*var(--line,1px))] ring-foreground',
              // Where a test run stands: as the selected card in the editor.
              focused && `opacity-100 ${SELECTED_OUTLINE}`,
            )}
          >
            <div className='flex items-center gap-1 font-mono text-2xs leading-4 text-muted-foreground'>
              <span
                title='Id uzlu, jeho název ve skriptu'
                className={cn(
                  'mr-auto max-w-full truncate rounded-md px-2 py-0.5 font-semibold',
                  color.tag,
                )}
              >
                {node.id}
              </span>
              {node.type === 'intro' && <span className={CARD_TAG}>úvod</span>}
              {node.type === 'start' && <span className={CARD_TAG}>začátek</span>}
              {node.type === 'end' && <span className={CARD_TAG}>konec</span>}
              {visits !== undefined && (
                <span
                  className={cn(
                    CARD_TAG,
                    'flex items-center gap-0.5 tabular-nums',
                    visits > 0 && 'text-foreground',
                  )}
                  title={`Klany sem dorazily ${visits}×`}
                >
                  <IconWalk className='size-3' /> {visits}
                </span>
              )}
            </div>
            <div className='graph-preview line-clamp-4 px-2 text-xs leading-snug text-muted-foreground'>
              {preview === undefined ? (
                <em>{NO_PREVIEW}</em>
              ) : (
                <Markdown>{textOf(preview.segments)}</Markdown>
              )}
            </div>
          </div>
        </TooltipTrigger>
        {stateEntries.length > 0 && (
          <TooltipContent side='right' sideOffset={6}>
            <dl className='grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 font-mono'>
              {stateEntries.map(([key, value]) => (
                <div key={key} className='contents'>
                  <dt className='opacity-60'>{key}</dt>
                  <dd className='tabular-nums'>{String(value)}</dd>
                </div>
              ))}
            </dl>
          </TooltipContent>
        )}
      </Tooltip>
      {teams.length > 0 && (
        <div className='absolute right-2 bottom-full mb-1.5 flex -space-x-2'>
          {teams.map((team) => (
            <TeamAvatar key={team.id} id={team.id} name={team.name} className='size-8 text-xs' />
          ))}
        </div>
      )}
      <Handle type='source' position={Position.Bottom} className='opacity-0' />
    </div>
  );
};

/** The whole text of a clicked card, block by block. */
const BlocksDialog = ({
  graph,
  id,
  onClose,
}: {
  readonly graph: GameGraph;
  /** Missing: closed. */
  readonly id: string | undefined;
  readonly onClose: () => void;
}) => {
  const node = id === undefined ? undefined : graph.nodes[id];
  const segments = node?.preview?.segments;
  return (
    <Dialog open={id !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className='flex max-h-[85dvh] flex-col gap-0 sm:max-w-2xl'>
        <DialogHeader className='-mx-4 border-b px-4 pb-4'>
          <DialogTitle className='font-mono'>{node?.id}</DialogTitle>
          <DialogDescription>
            {node?.dynamic === true && segments !== undefined
              ? 'Text závisí na stavu a týmu. Tohle je ukázka pro první příchod a první tým.'
              : 'Všechny bloky v pořadí, v jakém je uvidí hráči.'}
          </DialogDescription>
        </DialogHeader>
        {/* Only the segments scroll, so the title and the close button stay in view. */}
        <div className='-mx-4 -mb-4 flex min-h-0 flex-col gap-4 overflow-y-auto p-4'>
          {segments === undefined ? (
            <em className='text-muted-foreground'>{NO_PREVIEW}</em>
          ) : (
            segments.map((block, index) => (
              <div key={index} className='graph-preview rounded-lg border p-3 leading-relaxed'>
                {block.trim() === '' ? (
                  <em className='text-muted-foreground'>Blok bez textu.</em>
                ) : (
                  <Markdown>{block}</Markdown>
                )}
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const nodeTypes = {
  story: StoryNodeCard,
  initial: InitialDot,
  final: FinalDot,
  chapter: ChapterFrame,
} as const;

/** Screen pixels covered by floating panels and bars at the edges of the graph. */
export interface GraphInset {
  readonly left: number;
  readonly right: number;
  /** Of the bars over the top, which the whole graph is fitted below; none by default. */
  readonly top?: number;
  /** Of the bars over the bottom, which the whole graph is fitted above; none by default. */
  readonly bottom?: number;
}

/** Room around the whole graph when the view fits it, in screen pixels, past the panels. */
const FIT_MARGIN = 24;

/** The view's padding when it fits the whole graph: the margin, past the panels and the bars. */
const fitPadding = (inset: GraphInset) =>
  ({
    top: `${(inset.top ?? 0) + FIT_MARGIN}px`,
    right: `${inset.right + FIT_MARGIN}px`,
    bottom: `${(inset.bottom ?? 0) + FIT_MARGIN}px`,
    left: `${inset.left + FIT_MARGIN}px`,
  }) as const;

const NO_INSET: GraphInset = { left: 0, right: 0 };

/**
 * Moves the view to the focused node whenever the focus changes, into the middle of the part not
 * covered by the panels; the zoom stays readable.
 */
const FocusView = ({
  center,
  inset,
}: {
  readonly center: XYPosition | undefined;
  readonly inset: GraphInset;
}) => {
  const flow = useReactFlow();
  // The nodes are not measured into the store here, so readiness is the pan and zoom and a size.
  const initialized = useStore((state) => state.panZoom !== null && state.width > 0);
  const x = center?.x;
  const y = center?.y;
  const shift = (inset.left - inset.right) / 2;
  React.useEffect(() => {
    if (!initialized || x === undefined || y === undefined) {
      return;
    }

    const zoom = Math.max(flow.getZoom(), 0.75);
    void flow.setCenter(x - shift / zoom, y, { zoom, duration: 400 });
  }, [flow, initialized, x, y, shift]);
  return null;
};

export interface StoryGraphProps {
  readonly graph: GameGraph;
  /** Clans to show on the nodes they stand on. */
  readonly teams?: readonly GraphTeam[];
  /** Arrivals per node; shown on the cards when given. */
  readonly visits?: Readonly<Record<string, number>>;
  /** Click on the empty canvas, e.g. to close a floating panel. */
  readonly onPaneClick?: () => void;
  /** Node to highlight and move the view to, e.g. where a test run stands. */
  readonly focus?: string;
  /** Floating panels over the sides, so the focused node is not moved under them. */
  readonly inset?: GraphInset;
  /** Off, the chapters are not framed and the graph is laid out without them. */
  readonly chapters?: boolean;
  /** How the graph is laid out and drawn, e.g. from `useGraphView` and its `GraphViewPickers`. */
  readonly view?: GraphView;
  readonly className?: string;
}

const NO_TEAMS: readonly GraphTeam[] = [];

/** The story as a zoomable graph laid out by ELK. */
export const StoryGraph = ({
  graph,
  teams = NO_TEAMS,
  visits,
  onPaneClick,
  focus,
  inset = NO_INSET,
  chapters: grouped = true,
  view: { spacing, edgeStyle } = DEFAULT_GRAPH_VIEW,
  className,
}: StoryGraphProps) => {
  const { resolved } = useTheme();
  const [laidOut, setLaidOut] = React.useState<{
    readonly key: string;
    readonly layout: BoxLayout;
  }>();
  const [opened, setOpened] = React.useState<string>();
  const smooth = edgeStyle === 'smooth';

  const structure = React.useMemo(
    () => `${grouped ? 'grouped:' : ''}${smooth ? 'smooth:' : ''}${spacing}:${structureOf(graph)}`,
    [graph, grouped, spacing, smooth],
  );
  React.useEffect(() => {
    // Flipped by the cleanup so a layout finishing after the graph changed is not applied.
    let current = true;
    const cached = layouts.get(structure);
    const pending = cached ?? layout(graph, grouped, SPACING_FACTOR[spacing], smooth);
    if (cached === undefined) {
      layouts.set(structure, pending);
    }

    void pending.then((result) => {
      if (current) {
        setLaidOut({ key: structure, layout: result });
      }
    });
    return () => {
      current = false;
    };
  }, [graph, structure, grouped, spacing, smooth]);

  // ReactFlow's `nodes` and `edges` props take mutable arrays; the memos are never changed here.
  const nodes = React.useMemo<
    (StoryFlowNode | InitialFlowNode | FinalFlowNode | ChapterFlowNode)[]
  >(() => {
    const position = (id: string) => laidOut?.layout.nodes.get(id) ?? { x: 0, y: 0 };
    // Empty without grouping: the layout has no chapter boxes then.
    const frames = graph.chapters.flatMap((chapter): readonly ChapterFlowNode[] => {
      const box = laidOut?.layout.groups.get(chapter.id);
      const hue = chapterHue(graph, chapter.id);
      return box === undefined || hue === undefined
        ? []
        : [
            {
              id: chapterFrameId(chapter.id),
              type: 'chapter',
              position: { x: box.x, y: box.y },
              data: {
                name: chapter.name,
                hue,
                counts: chapter.counts,
                width: box.width,
                height: box.height,
              },
              zIndex: -1,
              draggable: false,
              selectable: false,
              focusable: false,
            },
          ];
    });
    return [
      ...frames,
      ...graph.order.map((id, index): StoryFlowNode => ({
        id,
        type: 'story',
        position: position(id),
        data: {
          node: graph.nodes[id]!,
          teams: teams.filter((team) => team.node === id),
          visits: visits === undefined ? undefined : (visits[id] ?? 0),
          focused: focus === id,
          color: tagColor(index),
        },
        draggable: false,
      })),
      {
        id: INITIAL_ID,
        type: 'initial',
        position: position(INITIAL_ID),
        data: {},
        draggable: false,
        selectable: false,
      },
      ...endsOf(graph).map((id): FinalFlowNode => ({
        id: finalRingId(id),
        type: 'final',
        position: position(finalRingId(id)),
        data: {},
        draggable: false,
        selectable: false,
      })),
    ];
  }, [graph, laidOut, teams, visits, focus]);

  const focusAt = focus === undefined ? undefined : laidOut?.layout.nodes.get(focus);
  const focusCenter =
    focusAt === undefined
      ? undefined
      : { x: focusAt.x + NODE_WIDTH / 2, y: focusAt.y + NODE_HEIGHT / 2 };

  // An edge to a node that does not exist (reported by `graphProblems`) is left out, like in
  // `layout`; React Flow would log an error on every render otherwise.
  const edges = React.useMemo<RouteEdge[]>(() => {
    const laid: readonly RouteEdge[] = [
      ...graph.order.flatMap((id) =>
        graph.nodes[id]!.choices.flatMap((choice, index): readonly RouteEdge[] => {
          if (!Object.hasOwn(graph.nodes, choice.target)) {
            return [];
          }

          const route = laidOut?.layout.edges.get(edgeId(id, index));
          return [
            {
              id: edgeId(id, index),
              type: 'route',
              source: id,
              target: choice.target,
              markerEnd: ARROW_HEAD,
              data: {
                points: route?.points ?? [],
                text: choice.label,
                qr: choice.code !== undefined,
                ...(route?.label === undefined ? {} : { label: route.label }),
                // Paths the start never takes are dimmed.
                dimmed: choice.available === false || !graph.nodes[id]!.reached,
              },
              // Dashed in screen pixels, as the line is one screen pixel wide at any zoom.
              ...(choice.conditional
                ? {
                    style: {
                      strokeDasharray:
                        'calc(6px * var(--zoom-out, 1)) calc(4px * var(--zoom-out, 1))',
                    },
                  }
                : {}),
            },
          ];
        }),
      ),
      ...(Object.hasOwn(graph.nodes, graph.introNode)
        ? [
            {
              id: initialEdgeId(graph.introNode),
              type: 'route',
              source: INITIAL_ID,
              target: graph.introNode,
              markerEnd: ARROW_HEAD,
              data: {
                points: laidOut?.layout.edges.get(initialEdgeId(graph.introNode))?.points ?? [],
                dimmed: false,
              },
            } satisfies RouteEdge,
          ]
        : []),
      ...startsOf(graph).map((id): RouteEdge => {
        const route = laidOut?.layout.edges.get(loginEdgeId(id));
        return {
          id: loginEdgeId(id),
          type: 'route',
          source: graph.introNode,
          target: id,
          markerEnd: ARROW_HEAD,
          data: {
            points: route?.points ?? [],
            text: LOGIN_LABEL,
            qr: true,
            ...(route?.label === undefined ? {} : { label: route.label }),
            dimmed: !graph.nodes[id]!.reached,
          },
        };
      }),
      ...endsOf(graph).map((id): RouteEdge => ({
        id: finalEdgeId(id),
        type: 'route',
        source: id,
        target: finalRingId(id),
        markerEnd: ARROW_HEAD,
        data: {
          points: laidOut?.layout.edges.get(finalEdgeId(id))?.points ?? [],
          dimmed: !graph.nodes[id]!.reached,
        },
      })),
    ];
    /**
     * A smooth edge's label moved from its route onto its curve, which does not follow the route,
     * apart from the cards and each other, as in the editor.
     */
    const onCurves = smooth
      ? labelsOnLines(
          laid.flatMap((edge) =>
            edge.data?.label === undefined
              ? []
              : [{ id: edge.id, points: smoothLine(edge.data.points), label: edge.data.label }],
          ),
          graph.order.flatMap((id) => {
            const at = laidOut?.layout.nodes.get(id);
            return at === undefined ? [] : [{ ...at, width: NODE_WIDTH, height: NODE_HEIGHT }];
          }),
        )
      : undefined;
    return laid
      .map((edge: RouteEdge): RouteEdge => {
        if (edge.data === undefined) {
          return edge;
        }

        if (onCurves === undefined) {
          return { ...edge, data: { ...edge.data, smooth } };
        }

        const label = onCurves.get(edge.id);
        return {
          ...edge,
          data: {
            ...edge.data,
            smooth,
            ...(label === undefined ? {} : { label }),
          },
        };
      })
      .map((edge: RouteEdge) =>
        edge.data?.qr === true
          ? {
              ...edge,
              markerEnd: { ...ARROW_HEAD, color: SCAN_EDGE_COLOR[resolved] },
              style: { ...edge.style, stroke: SCAN_EDGE_COLOR[resolved] },
              data: { ...edge.data, color: SCAN_EDGE_COLOR[resolved] },
            }
          : edge,
      )
      .map((edge: RouteEdge) =>
        edge.target === focus && edge.data !== undefined
          ? {
              ...edge,
              zIndex: FOCUSED_EDGE_Z_INDEX,
              data: {
                ...edge.data,
                focusTarget: true,
                labelZIndex: FOCUSED_EDGE_Z_INDEX + 1,
              },
            }
          : edge,
      );
  }, [graph, laidOut, resolved, focus, smooth]);

  return (
    <div className={cn('story-graph relative size-full', className)}>
      {laidOut?.key === structure && (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          {...(onPaneClick === undefined ? {} : { onPaneClick })}
          onNodeClick={(_event, node) => {
            // A chapter's frame is only a background.
            if (node.type === 'story') {
              setOpened(node.id);
            }
          }}
          colorMode={resolved}
          // A focused node sets the view itself.
          fitView={focus === undefined}
          fitViewOptions={{ padding: fitPadding(inset) }}
          minZoom={0.1}
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls showInteractive={false} fitViewOptions={{ padding: fitPadding(inset) }} />
          {/* The edges' labels shrink with the canvas more slowly than the cards, so they stay
            legible from afar; but at most half again as large as the room laid out for them, not
            larger as the editor's: the labels here are many and close, and would cover each
            other. */}
          <ScreenLines labelResistance={0.5} labelMax={1.5} />
          <FocusView center={focusCenter} inset={inset} />
        </ReactFlow>
      )}
      <BlocksDialog graph={graph} id={opened} onClose={() => setOpened(undefined)} />
    </div>
  );
};

/** The spacing and the arrows of a story graph, for its toolbar. */
export const GraphViewPickers = ({
  view,
  onChange,
}: {
  readonly view: GraphView;
  readonly onChange: (view: GraphView) => void;
}) => (
  <>
    <ToolbarSegments
      name='Rozestupy'
      options={SPACINGS}
      texts={SPACING_TEXT}
      icons={SPACING_ICON}
      value={view.spacing}
      onChange={(spacing) => {
        onChange({ ...view, spacing });
      }}
    />
    <ToolbarSeparator />
    <ToolbarSegments
      name='Šipky'
      options={EDGE_STYLES}
      texts={EDGE_STYLE_TEXT}
      icons={EDGE_STYLE_ICON}
      value={view.edgeStyle}
      onChange={(edgeStyle) => {
        onChange({ ...view, edgeStyle });
      }}
    />
  </>
);
