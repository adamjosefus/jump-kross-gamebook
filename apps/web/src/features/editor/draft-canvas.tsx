import '@xyflow/react/dist/style.css';
import { IconPlus } from '@tabler/icons-react';
import {
  Background,
  Controls,
  getBezierPath,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useConnection,
  useNodeId,
  useStore,
  useUpdateNodeInternals,
  useStoreApi,
  type ConnectionLineComponentProps,
  type FinalConnectionState,
  type Node,
  type NodeProps,
  type XYPosition,
} from '@xyflow/react';
import * as React from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  ARROW_HEAD,
  closestOnRoute,
  FinalDot,
  LABEL_FONT_SIZE,
  labelsOnLines,
  RouteEdgeView,
  SCREEN_FOCUS_LINE,
  ScreenLines,
  type InitialFlowNode,
  type RouteEdge,
} from '@/features/story/graph-edges';
import {
  FINAL_SIZE,
  finalEdgeId,
  finalRingId,
  INITIAL_ID,
  INITIAL_SIZE,
  initialEdgeId,
  layoutBoxes,
  spacedGaps,
  type Box,
  type BoxLayout,
} from '@/features/story/graph-layout';
import { tagColor, type TagColor } from '@/features/story/tag-colors';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

import {
  draftProblems,
  endsOf,
  meanCharactersOf,
  NEXT_LABEL,
  routesTo,
  startsOf,
  type Draft,
  type DraftNode,
  type DraftProblem,
  type Range,
  type RoutesToEnd,
} from './draft';
import { addStart, linkChoice, linkInto, removeAll, setSize, startInNew } from './draft-edit';
import {
  CARD_WIDTH,
  DOT_SHAPE,
  DotContent,
  dotPlaces,
  DraftNodeCard,
  NEW_DOT_LOOK,
  FAR_SUMMARY_MAX,
  FAR_SUMMARY_SIZE,
  widthOf,
  type CardEdit,
  type DotKey,
} from './draft-node-card';
import { differenceText } from './numbers';

/** How far the pointer may move on a dot, in pixels, and still make a click, not a drag. */
const CLICK_DISTANCE = 4;

/** Below this zoom the cards show only their summaries. */
export const FAR_ZOOM = 0.7;

/** The farthest the canvas zooms out, so `fitView` gets the whole draft in. */
const MIN_ZOOM = 0.02;

/** The zoom a double-clicked node is brought to, so its text reads well. */
const CLOSE_ZOOM = 1.1;

/** Room kept around a card as high as the canvas, so it fits at the zoom of 1. */
const VIEWPORT_MARGIN = 48;

/** Length of the moves of the view, in ms. */
const MOVE_DURATION = 400;

type DraftFlowNode = Node<
  {
    readonly node: DraftNode;
    readonly start: boolean;
    /** What is wrong with the node; nothing for a node in order. */
    readonly problems: readonly DraftProblem[];
    readonly maxHeight: number;
    /** A new edge dragged now would lead here. */
    readonly dropTarget: boolean;
    readonly color: TagColor;
    /** The colors of the nodes the choices lead to. */
    readonly choiceColors: readonly (TagColor | undefined)[];
    /** The nodes the choices lead to, in the order of the dots the layout chose. */
    readonly targetOrder: readonly string[] | undefined;
  },
  'draft'
>;

/**
 * What the cards need from the canvas: where to report their heights, whether to offer drags, and
 * what a card can change, its size. The cards are told apart by their flow ids.
 */
const CardContext = React.createContext<{
  readonly onHeight: (key: string, height: number) => void;
  readonly connectable: boolean;
  readonly editOf: ((key: string) => CardEdit) | undefined;
  /** A click on the plus of the card `key`: a choice leading to a new node. */
  readonly onAdd: ((key: string) => void) | undefined;
  /** A click on the top plus of the card `key`: a new node with a choice leading here. */
  readonly onAddInto: ((key: string) => void) | undefined;
  /** A click on the start dot while it points nowhere: a new node the story begins at. */
  readonly onStartNew: (() => void) | undefined;
}>({
  onHeight: () => {},
  onStartNew: undefined,
  connectable: false,
  editOf: undefined,
  onAdd: undefined,
  onAddInto: undefined,
});

/** Handle id of a choice's dot, or of a plus. */
const dotHandle = (key: DotKey) => `choice-${key}`;

/** The handle of the start dot, to drag the start's arrow from. */
const START_HANDLE = 'start';

/** The choice a handle stands for, the inverse of `dotHandle`. */
const dotOf = (handle: string | null | undefined): DotKey | undefined => {
  if (handle === 'choice-new') {
    return 'new';
  }

  if (handle === 'choice-in') {
    return 'in';
  }

  if (handle === null || handle === undefined || !handle.startsWith('choice-')) {
    return undefined;
  }

  const index = Number(handle.slice('choice-'.length));
  if (!Number.isInteger(index)) {
    return undefined;
  }

  return index;
};

/**
 * A dot on the card's edge as a handle. Only a plus starts a new edge, when the canvas lets the
 * draft change: the one on the bottom edge a choice of this node, the one on the top edge a choice
 * of another node into this one. A choice's dot only marks where its edge leaves.
 */
const DotHandle = ({
  dot,
  x,
  color,
}: {
  readonly dot: DotKey;
  readonly x: number | undefined;
  readonly color: TagColor | undefined;
}) => {
  const { connectable, onAdd, onAddInto } = React.use(CardContext);
  const key = useNodeId();
  const plus = typeof dot !== 'number';
  const onClick = dot === 'new' ? onAdd : onAddInto;
  return (
    <Handle
      type='source'
      id={dotHandle(dot)}
      position={dot === 'in' ? Position.Top : Position.Bottom}
      isConnectable={connectable && plus}
      style={{
        ...(x === undefined ? {} : { left: x }),
        // A plus keeps its size on the screen at any zoom, as its pill does for a choice's dot.
        ...(plus ? { scale: 'var(--zoom-out, 1)' } : {}),
      }}
      {...(plus && onClick !== undefined && key !== null
        ? {
            title:
              dot === 'new'
                ? 'Přidat volbu: klikněte, nebo táhněte na uzel'
                : 'Přidat volbu sem: klikněte, nebo táhněte na uzel, odkud má vést',
            onClick: () => {
              onClick(key);
            },
          }
        : {})}
      className={cn(
        // React Flow's own handle look gives way to the dot's.
        'min-h-0! min-w-0!',
        plus
          ? cn(
              NEW_DOT_LOOK,
              'size-8! rounded-full! border-0! bg-transparent!',
              // Placed by `translate`, not React Flow's `transform`, so the scale keeps it there.
              '-translate-x-1/2 transform-none!',
              dot === 'in' ? '-translate-y-1/2' : 'translate-y-1/2',
            )
          : cn(
              // A square in its pill, which rounds the ends, not placed by React Flow.
              DOT_SHAPE,
              'static! size-5! transform-none! cursor-default! rounded-none! border-0!',
              // In the color of the node the choice leads to, as that node's id tag.
              color?.dot ?? 'bg-muted! text-muted-foreground!',
            ),
        connectable && plus && 'cursor-crosshair',
      )}
    >
      <DotContent dot={dot} />
    </Handle>
  );
};

const dotOfCard = (dot: DotKey, x: number | undefined, color: TagColor | undefined) => (
  <DotHandle dot={dot} x={x} color={color} />
);

/** A card on the canvas: it reports its height and offers its choices' dots to drag from. */
const DraftFlowCard = ({ id, data, selected }: NodeProps<DraftFlowNode>) => {
  const far = useStore((state) => state.transform[2] < FAR_ZOOM);
  const { onHeight, connectable, editOf } = React.use(CardContext);
  // Only its size changes on the canvas; the node is written in the detail.
  const edit = editOf?.(id);
  const card = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const element = card.current;
    if (element === null) {
      return undefined;
    }

    // `offsetHeight` is the height before the canvas's zoom, the one the layout needs. Read at
    // once too: the observer reports only with the next frame, which a hidden page may not get.
    onHeight(id, element.offsetHeight);
    const observer = new ResizeObserver(() => {
      onHeight(id, element.offsetHeight);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [id, onHeight]);

  // With Alt held, a press anywhere on the card is a press on its bottom right plus: the drag
  // draws a choice out of this node, dropped on a node it leads there, elsewhere to a new one.
  React.useEffect(() => {
    const element = card.current;
    if (element === null || !connectable) {
      return undefined;
    }

    const onMouseDown = (event: MouseEvent) => {
      const plus = element.querySelector(
        `.react-flow__handle[data-handleid="${dotHandle('new')}"]`,
      );
      if (!event.altKey || event.button !== 0 || plus === null) {
        return;
      }

      // Neither a pan of the canvas, a resize of the card, nor a selection of its text.
      event.preventDefault();
      event.stopPropagation();
      // Without Alt, so this listener lets it through to the plus, which starts the drag here.
      plus.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: event.buttons,
          clientX: event.clientX,
          clientY: event.clientY,
          screenX: event.screenX,
          screenY: event.screenY,
        }),
      );
    };

    element.addEventListener('mousedown', onMouseDown, { capture: true });
    return () => {
      element.removeEventListener('mousedown', onMouseDown, { capture: true });
    };
  }, [connectable]);

  // React Flow knows where the dots are only from its last measuring of the card, which comes with
  // a change of its size. A choice added, removed or led elsewhere changes the dots but not the
  // size, and an edge from a dot it does not know is not drawn at all; so the dots are measured
  // again whenever they change.
  const updateNodeInternals = useUpdateNodeInternals();
  const dots = JSON.stringify([
    data.node.choices.map((choice) => choice.to),
    data.targetOrder,
    data.node.size,
  ]);
  /** The dots as React Flow measured them last. */
  const measuredDots = React.useRef<string>(undefined);
  React.useLayoutEffect(() => {
    if (measuredDots.current === dots) {
      return;
    }

    measuredDots.current = dots;
    updateNodeInternals(id);
  }, [id, dots, updateNodeInternals]);

  return (
    <>
      <Handle
        type='target'
        position={Position.Top}
        className='opacity-0'
        isConnectable={connectable}
      />
      <DraftNodeCard
        ref={card}
        node={data.node}
        start={data.start}
        problems={data.problems}
        color={data.color}
        choiceColors={data.choiceColors}
        dropTarget={data.dropTarget}
        {...(data.targetOrder === undefined ? {} : { targetOrder: data.targetOrder })}
        far={far}
        selected={selected}
        maxHeight={data.maxHeight}
        {...(edit === undefined ? {} : { edit })}
        dot={dotOfCard}
      />
    </>
  );
};

/** A number of a range: one when the ways do not differ, else the shortest and the longest. */
const rangeText = ({ min, max }: Range) => {
  const number = (value: number) => value.toLocaleString('cs-CZ');
  return min === max ? number(min) : `${number(min)}–${number(max)}`;
};

/** The Czech word after a number, e.g. „1 uzel“, „3 uzly“, „5 uzlů“. */
const counted = (count: number, one: string, few: string, many: string) => {
  if (count === 1) {
    return one;
  }

  return count >= 2 && count <= 4 ? few : many;
};

/**
 * How much the numbers under the end rings resist the zoom: 0 zooms them with the canvas, 1 keeps
 * them as large on the screen at any zoom. At 0.75 they are 8 px high at the zoom of 0.3 against
 * 11 px at 1, and 13 px at 2.
 */
const LABEL_ZOOM_RESISTANCE = 0.75;

/** How an end ring and the edge to it fade out and back while a choice is dragged out of its node. */
const END_FADE = 'transition-opacity duration-200 ease-out';

type EndFlowNode = Node<
  {
    readonly routes: RoutesToEnd | undefined;
    /** How many more characters the ways here have than the ways to all the ends on average. */
    readonly difference: number | undefined;
  },
  'final'
>;

/**
 * An end ring with how long the ways to the end are: in nodes, and in text to read against the
 * average way, so a much longer or shorter way stands out.
 */
const EndRing = ({ data: { routes, difference } }: NodeProps<EndFlowNode>) => {
  // The numbers keep most of their size while zooming: they shrink and grow only a little with the
  // canvas, so they stay legible from afar and do not loom close up.
  const scale = useStore((state) => state.transform[2] ** -LABEL_ZOOM_RESISTANCE);
  return (
    <>
      <FinalDot />
      {routes !== undefined && (
        <div
          className='absolute top-full left-1/2 mt-1.5 -translate-x-1/2 text-center text-2xs leading-tight whitespace-nowrap text-muted-foreground'
          style={{ transform: `scale(${scale})`, transformOrigin: 'top center' }}
        >
          <div>
            {rangeText(routes.steps)} {counted(routes.steps.max, 'uzel', 'uzly', 'uzlů')}
          </div>
          {difference !== undefined && (
            <div
              title='O kolik znaků textu segmentů je cesta do tohoto konce delší než průměrná cesta do všech konců.'
              className={cn(
                // Longer than the average in green, shorter in red; no difference stays grey.
                Math.round(difference) > 0 && 'text-green-600 dark:text-green-400',
                Math.round(difference) < 0 && 'text-red-600 dark:text-red-400',
              )}
            >
              {differenceText(difference)} znaků
            </div>
          )}
        </div>
      )}
    </>
  );
};

/**
 * The start dot, where the story begins, as a handle: its arrows are dragged out of it onto the
 * nodes to begin at. One arrow is right; none or more are a problem the editor shows.
 */
const StartDot = () => {
  const { connectable, onStartNew } = React.use(CardContext);
  return (
    // As large as the layout made room for; the handle fills it and is the dot itself.
    <div className='relative' style={{ width: INITIAL_SIZE, height: INITIAL_SIZE }}>
      <Handle
        type='source'
        id={START_HANDLE}
        position={Position.Bottom}
        isConnectable={connectable}
        title={
          connectable
            ? 'Začátek příběhu: táhněte na uzel, kde začíná, nebo do prázdna pro nový uzel'
            : 'Začátek příběhu'
        }
        // Pointing nowhere yet, a click makes the node the story begins at.
        {...(onStartNew === undefined ? {} : { onClick: onStartNew })}
        className={cn(
          'inset-0! size-full! min-h-0! min-w-0! transform-none! rounded-full! border-0! bg-foreground!',
          // A larger target than the dot itself.
          "before:absolute before:-inset-2 before:rounded-full before:content-['']",
          connectable && 'cursor-crosshair hover:ring-4 hover:ring-foreground/30',
        )}
      />
    </div>
  );
};

const nodeTypes = { draft: DraftFlowCard, initial: StartDot, final: EndRing } as const;

/** Whether the edge being dragged points at a card it can be dropped on. */
const OverCardContext = React.createContext(false);

/**
 * The hint of a new node at the end of an edge being dragged, in screen pixels: its square box,
 * its gap from the pointer, and where its text ends, so the text and the plus after it, about 74
 * pixels together, sit in the middle.
 */
const NEW_NODE_HINT = { width: 96, height: 96, gap: 6, textEnd: 21 } as const;

/** The pill under the pointer that says how to call the drag off, in screen pixels. */
const CANCEL_HINT = { width: 172, height: 20 } as const;

/** The edge being dragged and its hint: the light blue a card it can be dropped on is outlined in. */
const DRAG_COLOR = 'var(--color-sky-500)';

/**
 * The edge being dragged out of a dot. Out of a plus and over no card it ends at a dashed box: let
 * go there, it draws out a new node, below for a choice of this node, above for one into it. Under
 * the pointer it says how to call the drag off. Its hints keep their size on the screen at any
 * zoom.
 */
const DragLine = ({
  fromX,
  fromY,
  toX,
  toY,
  fromPosition,
  toPosition,
  fromHandle,
  fromNode,
}: ConnectionLineComponentProps) => {
  const overCard = React.use(OverCardContext);
  const flow = useStore((state) => state.domNode);
  const { screenToFlowPosition } = useReactFlow();
  // React Flow measures a handle's place in its box as scaled at that moment's zoom, its size
  // unscaled; a plus keeps its size on the screen, so the line would start off its middle at any
  // other zoom. It starts where the dot is now instead.
  const handle = flow?.querySelector(
    `.react-flow__node[data-id="${CSS.escape(fromNode.id)}"] .react-flow__handle[data-handleid="${CSS.escape(fromHandle.id ?? '')}"]`,
  );
  const bounds = handle?.getBoundingClientRect();
  const from =
    bounds === undefined
      ? { x: fromX, y: fromY }
      : screenToFlowPosition(
          { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 },
          { snapToGrid: false },
        );
  const [path] = getBezierPath({
    sourceX: from.x,
    sourceY: from.y,
    sourcePosition: fromPosition,
    targetX: toX,
    targetY: toY,
    targetPosition: toPosition,
  });
  const dot = dotOf(fromHandle.id);
  // From the start dot too: dropped off a card, the story begins at a new node.
  const hint = (dot === 'new' || dot === 'in' || fromHandle.id === START_HANDLE) && !overCard;
  const { width, height, gap } = NEW_NODE_HINT;
  // The new node of a choice comes below the pointer, the node of a choice into this one above.
  const top = dot === 'in' ? -height - gap : gap;
  // How to call the drag off, under the pointer, or under the box when the box is below it.
  const cancelAt = hint && dot !== 'in' ? top + height + gap : gap;
  return (
    <g>
      <path
        d={path}
        fill='none'
        className='react-flow__connection-path'
        style={{ stroke: DRAG_COLOR }}
      />
      <g
        className='pointer-events-none'
        style={{ transform: `translate(${toX}px, ${toY}px) scale(var(--zoom-out, 1))` }}
      >
        {/* On a pill of its own, so it reads over the canvas and over a card alike. */}
        <rect
          x={-CANCEL_HINT.width / 2}
          y={cancelAt}
          width={CANCEL_HINT.width}
          height={CANCEL_HINT.height}
          rx={CANCEL_HINT.height / 2}
          fill='var(--popover)'
          stroke='var(--border)'
        />
        <text
          x={0}
          y={cancelAt + CANCEL_HINT.height / 2}
          textAnchor='middle'
          dominantBaseline='central'
          fill='var(--muted-foreground)'
          className='text-2xs'
        >
          Esc nebo pravé tlačítko zruší
        </text>
      </g>
      {hint && (
        <g
          className='pointer-events-none'
          style={{ transform: `translate(${toX}px, ${toY}px) scale(var(--zoom-out, 1))` }}
        >
          <rect
            x={-width / 2}
            y={top}
            width={width}
            height={height}
            rx={8}
            // A light wash of the drag's blue over the card's color.
            fill={`color-mix(in oklab, ${DRAG_COLOR} 12%, var(--card))`}
            stroke={DRAG_COLOR}
            strokeDasharray='4 3'
          />
          {/* The text and the plus after it, together in the middle of the box. */}
          <text
            x={NEW_NODE_HINT.textEnd}
            y={top + height / 2}
            textAnchor='end'
            dominantBaseline='central'
            fill={DRAG_COLOR}
            className='text-xs'
          >
            Nový uzel
          </text>
          <IconPlus
            x={NEW_NODE_HINT.textEnd + 4}
            y={top + height / 2 - 6}
            width={12}
            height={12}
            color={DRAG_COLOR}
            stroke={2.25}
          />
        </g>
      )}
    </g>
  );
};

const edgeTypes = { route: RouteEdgeView } as const;

const edgeId = (source: string, index: number) => `${source}-${index}`;

/** The cards and edges selected, by flow id. */
interface Selection {
  readonly nodes: readonly string[];
  readonly edges: readonly string[];
}

const NO_SELECTION: Selection = { nodes: [], edges: [] };

/** The list with `item` added, or taken away when it is there. */
const toggled = (items: readonly string[], item: string): readonly string[] =>
  items.includes(item)
    ? items.filter((other) => {
        return other !== item;
      })
    : [...items, item];

/** What a selectable edge stands for: a choice by its card and index, or the start's arrow. */
type EdgePick =
  | { readonly kind: 'choice'; readonly source: string; readonly index: number }
  | { readonly kind: 'start'; readonly target: string };

/** What the edge `id` stands for; none for the ends' edges, which cannot be selected. */
/**
 * What of the selection still points at the same thing after the draft changed from `before` to
 * `after`, as by an undo or a node removed in the detail: the selection is by position, and a
 * position may hold another node now. A node just drawn out, at a position empty before, stays.
 */
const keptSelection = (selection: Selection, before: Draft, after: Draft): Selection => {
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

const pickOfEdge = (id: string): EdgePick | undefined => {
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

/** Above the nodes, the selected one too, so an arrow is drawn over the line around its card. */
const INTO_SELECTED_Z_INDEX = 1001;

/**
 * The card a raised edge leaves, above that edge, so the edge goes under its dots as any edge
 * does and no line shows through them.
 */
const RAISED_SOURCE_Z_INDEX = 1002;

/** The labels of the raised edges, above the edges themselves, so no line strikes them through. */
const RAISED_LABEL_Z_INDEX = 1003;

/**
 * The selected edge: in the text's color like the line around a selected card, white on the dark
 * canvas; twice as thick, over the other edges.
 */
const SELECTED_COLOR = 'var(--foreground)';
const SELECTED_STROKE = 'calc(2 * var(--xy-edge-stroke-width, 1))';
const SELECTED_EDGE_Z_INDEX = 1000;
const portId = (source: string, key: DotKey) => `port:${source}:${key}`;
/** Every edge enters its card at a point of its own, so the arrows never end on each other. */
const entryId = (edge: string) => `entry:${edge}`;

/** How a choice is named to the author: the button's text, or „Další“ for the plain arrow. */
const edgeText = (label: string) => (label === '' ? NEXT_LABEL : label);

/** What the layout depends on: the nodes, their heights, and where and with what text they lead. */
const structureOf = (draft: Draft, heights: ReadonlyMap<string, number>) =>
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
const keyOf = (index: number) => `n${index}`;

/** The index of the node with the flow id `key`. */
const indexOf = (key: string) => Number(key.slice(1));

/**
 * Where a choice to no node of the draft leads in the keyed draft: nowhere, though it keeps its
 * place among the choices, so its edge id and dot stay those of its index.
 */
const NOWHERE = '';

/** The draft with the flow ids for node ids; a choice to no node leads `NOWHERE`. */
const keyedDraft = (draft: Draft): Draft => {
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

/** Whether an element takes text, so the canvas leaves clicks and keys in it alone. */
const isWritable = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest(
    'input:not([readonly]), textarea:not([readonly]), [contenteditable]:not([contenteditable="false"])',
  ) !== null;

/** Whether an event is in the room around a card, which only shows its dots sooner. */
const onHalo = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[data-card-halo]') !== null;

/**
 * How much larger the labels are drawn than `labelSize` says, at the most while every label
 * shows: the `--edge-label-scale` of 1.4 over the zoom, just before zooming out (`FAR_ZOOM`). The
 * layout keeps room for them at that size, so they stay apart closer up too.
 */
const LABEL_GROW = 1.4 / FAR_ZOOM;

/**
 * The labels' text is never larger than the cards' summaries from afar: their scale stops where
 * the text reaches the summary's size (`FAR_SUMMARY_FONT`), worked out without units.
 */
const LABEL_MAX_SCALE = `calc(min(calc(${FAR_SUMMARY_SIZE} * var(--zoom-out-soft, 1)), ${FAR_SUMMARY_MAX}) / ${LABEL_FONT_SIZE})`;
const LABEL_MAX_STYLE: React.CSSProperties & Record<'--edge-label-max-scale', string> = {
  '--edge-label-max-scale': LABEL_MAX_SCALE,
};

/** How opaque the edges are that have nothing to do with what is selected or pointed at. */
const INACTIVE_OPACITY = 0.5;

/** Room between the labels of parallel edges stacked from afar, before they grow with the zoom. */
const STACK_GAP = 2;

/** What the pointer is over on the canvas, by flow id. */
interface Hovered {
  readonly kind: 'edge' | 'node';
  readonly id: string;
}

/**
 * The ids of the choices' edges that run between the same two cards, each with all of its group,
 * itself included, in the order of the choices.
 */
const parallelEdges = (draft: Draft): ReadonlyMap<string, readonly string[]> =>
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
const incomingEdges = (draft: Draft) => {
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
const entryXs = (count: number, width: number): readonly number[] => {
  const gap = Math.min(ENTRY_GAP, (width - 2 * ENTRY_GAP) / Math.max(1, count - 1));
  return Array.from({ length: count }, (_, index) => {
    return width / 2 + (index - (count - 1) / 2) * gap;
  });
};

/** What a layout of the draft is made with besides the draft. */
interface LayoutRequest {
  readonly heights: ReadonlyMap<string, number>;
  /** How many times the gaps grow. */
  readonly spacing: number;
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
 * Laid out twice: the second time the edges enter each card in the order their routes came in
 * the first time, from the left, and leave it in the order their nodes lay the first time, from
 * the left, so they are short and do not cross right above or below the card. The order of the
 * choices is the story's, not the drawing's: the dots go where the edges cross the least. The
 * order of the dots comes back with the layout, by flow id, for the cards to draw them there.
 */
const layoutDraft = async (draft: Draft, request: LayoutRequest) => {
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
  return { layout: await layoutPass(draft, request, sorted, out), out };
};

export interface DraftCanvasProps {
  readonly draft: Draft;
  /**
   * Without it the draft is only shown. `field` names what was typed into, so that the keystrokes
   * into one field can make one step of the history.
   */
  readonly onChange?: (draft: Draft, field?: string) => void;
  /** Opens a node in the detail. */
  readonly onOpen?: (id: string) => void;
  /** How many times the gaps between the cards grow; 1 by default. */
  readonly spacing?: number;
  /** The arrows as smooth curves along their routes, not with right angles. */
  readonly smoothEdges?: boolean;
  /** The way of a play through the draft: its nodes and choices stand out, the rest fades. */
  readonly played?: PlayedWay | undefined;
  /** How much of the canvas on the right something floating covers, in pixels; 0 by default. */
  readonly rightInset?: number;
  readonly ref?: React.Ref<DraftCanvasHandle>;
  readonly className?: string;
}

/** The way a play went, by node id; see `DraftCanvasProps.played`. */
export interface PlayedWay {
  readonly nodes: ReadonlySet<string>;
  /** The choices taken, as the id of their node and their index in it. */
  readonly choices: readonly (readonly [string, number])[];
}

/** How opaque the cards and edges are that a play did not go through. */
const UNPLAYED_OPACITY = 0.25;

/** The color of the edges a play went along. */
const PLAYED_COLOR = 'var(--color-sky-500)';

/** What the page around can ask of the canvas. */
export interface DraftCanvasHandle {
  /** Selects the node `id` and brings it to the middle, close enough to read. */
  readonly reveal: (id: string) => void;
  /** Fits the whole draft in once it is laid out next, as after the draft was replaced. */
  readonly fitNext: () => void;
  /** The id of the node selected when it is the only thing selected. */
  readonly selectedNode: () => string | undefined;
}

const Canvas = ({
  draft,
  onChange,
  onOpen,
  spacing = 1,
  smoothEdges = false,
  played,
  rightInset = 0,
  ref,
  className,
}: DraftCanvasProps) => {
  const { resolved } = useTheme();
  const wrapper = React.useRef<HTMLDivElement>(null);
  /** Whether Alt is held, when a drag from a card draws a choice out of it. */
  const [altHeld, setAltHeld] = React.useState(false);
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      setAltHeld(event.altKey);
    };

    // A pointer that comes back with Alt pressed or let go elsewhere tells it too.
    const onPointer = (event: PointerEvent) => {
      setAltHeld(event.altKey);
    };

    const onBlur = () => {
      setAltHeld(false);
    };

    globalThis.addEventListener('keydown', onKey);
    globalThis.addEventListener('keyup', onKey);
    globalThis.addEventListener('pointermove', onPointer);
    globalThis.addEventListener('blur', onBlur);
    return () => {
      globalThis.removeEventListener('keydown', onKey);
      globalThis.removeEventListener('keyup', onKey);
      globalThis.removeEventListener('pointermove', onPointer);
      globalThis.removeEventListener('blur', onBlur);
    };
  }, []);
  // React Flow skips every wheel over a `nowheel` field, a pinch too; this hands the pinch to the
  // pane, which zooms around the fingers, while the wheel alone still scrolls the field's text.
  React.useEffect(() => {
    const element = wrapper.current;
    const onWheel = (event: WheelEvent) => {
      const pane = element?.querySelector('.react-flow__pane') ?? null;
      if (
        !event.ctrlKey ||
        pane === null ||
        !(event.target instanceof Element) ||
        event.target.closest('.nowheel') === null
      ) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      pane.dispatchEvent(new WheelEvent('wheel', event));
    };

    element?.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => {
      element?.removeEventListener('wheel', onWheel, { capture: true });
    };
  }, []);
  const flow = useReactFlow();
  const store = useStoreApi();
  const canvasHeight = useStore((state) => state.height);
  /** Zoomed out: edges between the same cards merge, and their labels wait for the pointer. */
  const far = useStore((state) => state.transform[2] < FAR_ZOOM);
  /** The edge or card under the pointer, by flow id; zoomed out, it shows the labels around it. */
  const [hovered, setHovered] = React.useState<Hovered>();
  const revealing = far ? hovered : undefined;
  const maxHeight = Math.max(200, canvasHeight - 2 * VIEWPORT_MARGIN);
  const [heights, setHeights] = React.useState<ReadonlyMap<string, number>>(new Map());
  const [laidOut, setLaidOut] = React.useState<{
    readonly key: string;
    readonly layout: BoxLayout;
    /** The nodes each card's choices lead to, in the order of its dots, by flow id. */
    readonly out: ReadonlyMap<string, readonly string[]>;
  }>();
  /**
   * The cards and edges selected, by flow id; a click selects one, Shift adds or takes away. The
   * nodes are not changed by React Flow, so it is kept here.
   */
  const [selection, setSelection] = React.useState<Selection>(NO_SELECTION);
  /** The draft the selection was last checked against; see `keptSelection`. */
  const [selectedIn, setSelectedIn] = React.useState(draft);
  if (selectedIn !== draft) {
    setSelectedIn(draft);
    const kept = keptSelection(selection, selectedIn, draft);
    if (kept !== selection) {
      setSelection(kept);
    }
  }

  /** The card selected when it is the only thing selected: the one Enter opens, the view follows. */
  const selected =
    selection.nodes.length === 1 && selection.edges.length === 0 ? selection.nodes[0] : undefined;
  const selectOne = (key: string | undefined) => {
    setSelection(key === undefined ? NO_SELECTION : { nodes: [key], edges: [] });
  };

  /** The card being brought to the middle, till when, and how close. */
  const centering = React.useRef<{
    readonly key: string;
    readonly until: number;
    readonly zoom: number;
  }>(undefined);
  /** A card to bring to the middle once it is laid out, e.g. one just drawn out. */
  const pending = React.useRef<string>(undefined);

  /**
   * Whether every layout is fitted in whole: from the start, and again after `fitNext`, till the
   * author takes the view over, by a click, a drag or the wheel, or a card is brought to the
   * middle. The cards are measured after the first layout and the graph laid out again, larger,
   * so fitting only the first would leave the graph cut off.
   */
  const fitting = React.useRef(true);
  const stopFitting = () => {
    fitting.current = false;
  };

  const keyed = React.useMemo(() => keyedDraft(draft), [draft]);
  /** The way of the play by flow id: its cards and edges. */
  const playedKeys = React.useMemo(() => {
    if (played === undefined) {
      return undefined;
    }

    const keys = new Map(draft.nodes.map((node, index) => [node.id, keyOf(index)]));
    const cards = new Set(
      [...played.nodes].flatMap((id) => {
        const key = keys.get(id);
        return key === undefined ? [] : [key];
      }),
    );
    const edges = new Set(
      played.choices.flatMap(([id, index]) => {
        const key = keys.get(id);
        return key === undefined ? [] : [edgeId(key, index)];
      }),
    );
    // The start's edge into the way, and the edge to the ring of an end it reached.
    for (const card of cards) {
      edges.add(initialEdgeId(card));
      edges.add(finalEdgeId(card));
    }

    return { cards, edges } as const;
  }, [draft, played]);
  /** The cards' widths, by flow id. */
  const widths = React.useMemo(
    () => new Map(keyed.nodes.map((node) => [node.id, widthOf(node)])),
    [keyed],
  );
  /** How long the ways to each end are; measured again only when the draft changes. */
  const routes = React.useMemo(
    () => new Map(endsOf(keyed).map((node) => [node.id, routesTo(keyed, node.id)])),
    [keyed],
  );
  const meanCharacters = React.useMemo(
    () =>
      meanCharactersOf(
        [...routes.values()].filter((route) => {
          return route !== undefined;
        }),
      ),
    [routes],
  );
  /** How much longer the ways to each end are than the average way, in characters. */
  const differences = React.useMemo(
    () =>
      new Map(
        [...routes].map(([key, route]) => {
          if (route === undefined || meanCharacters === undefined) {
            return [key, undefined] as const;
          }

          return [key, route.meanCharacters - meanCharacters] as const;
        }),
      ),
    [routes, meanCharacters],
  );
  /** Where a new edge being dragged out points now, on the canvas. */
  const dragging = useConnection((connection) =>
    connection.inProgress ? connection.to : undefined,
  );

  const onHeight = React.useCallback((key: string, height: number) => {
    setHeights((current) => {
      if (current.get(key) === height) {
        return current;
      }

      return new Map([...current, [key, height]]);
    });
  }, []);

  /**
   * What a card on the canvas can change: the order of its choices and its size. Its text is
   * written in the detail.
   */
  const editOf = (key: string): CardEdit => {
    const id = draft.nodes[indexOf(key)]?.id ?? '';
    return {
      onResize: (size) => {
        onChange?.(setSize(draft, id, size));
      },
    };
  };

  const cards = {
    onHeight,
    connectable: onChange !== undefined,
    editOf: onChange === undefined ? undefined : editOf,
    onAdd:
      onChange === undefined
        ? undefined
        : (key: string) => {
            const node = draft.nodes[indexOf(key)];
            if (node !== undefined) {
              link(node.id, 'new', undefined);
            }
          },
    onAddInto:
      onChange === undefined
        ? undefined
        : (key: string) => {
            const node = draft.nodes[indexOf(key)];
            if (node !== undefined) {
              linkIn(node.id, undefined);
            }
          },
    onStartNew: onChange === undefined || startsOf(keyed).length > 0 ? undefined : () => startNew(),
  };

  const measured = keyed.nodes.every((node) => {
    return heights.has(node.id);
  });
  const structure = React.useMemo(() => structureOf(keyed, heights), [keyed, heights]);
  /** What the layout is made of; it waits for the structure only, not for the texts. */
  const latest = React.useRef({ keyed, heights });

  React.useEffect(() => {
    latest.current = { keyed, heights };
  }, [keyed, heights]);

  React.useEffect(() => {
    if (!measured) {
      return undefined;
    }

    // Flipped by the cleanup so a layout finishing after the draft changed is not applied.
    let current = true;
    void layoutDraft(latest.current.keyed, { heights: latest.current.heights, spacing }).then(
      ({ layout, out }) => {
        if (current) {
          setLaidOut({ key: structure, layout, out });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [structure, measured, spacing]);

  /** The card at a point of the canvas, if any: where a dragged edge points or is dropped. */
  const keyAt = React.useCallback(
    (point: XYPosition) =>
      [...(laidOut?.layout.nodes ?? [])].find(([key, position]) => {
        const height = heights.get(key);
        return (
          height !== undefined &&
          point.x >= position.x &&
          point.x <= position.x + (widths.get(key) ?? CARD_WIDTH) &&
          point.y >= position.y &&
          point.y <= position.y + height
        );
      })?.[0],
    [heights, widths, laidOut],
  );
  /** The card a new edge is dragged out of; it is no place to drop it. */
  const draggedFrom = useConnection((connection) =>
    connection.inProgress ? connection.fromNode.id : undefined,
  );
  /**
   * The end node a new choice is dragged out of, from its bottom right plus: its end ring and the
   * edge to it fade out meanwhile, as the node will not end here once the choice is made.
   */
  const endLeaving = useConnection((connection) =>
    connection.inProgress && dotOf(connection.fromHandle.id) === 'new'
      ? connection.fromNode.id
      : undefined,
  );
  const pointed = dragging === undefined ? undefined : keyAt(dragging);
  const dropTarget = pointed === draggedFrom ? undefined : pointed;
  /**
   * The card pointed at last in the drag going on, where the edge is dropped; the card dragged out
   * of too, so a drop there is told from a drop on the empty canvas.
   */
  const lastTarget = React.useRef<string>(undefined);

  React.useEffect(() => {
    if (dragging !== undefined) {
      lastTarget.current = pointed;
    }
  }, [dragging, pointed]);

  const center = React.useCallback(
    (key: string, zoom?: number) => {
      const position = laidOut?.layout.nodes.get(key);
      const height = heights.get(key);
      if (position === undefined || height === undefined) {
        return;
      }

      fitting.current = false;
      const scale = zoom ?? flow.getZoom();
      centering.current = { key, until: Date.now() + MOVE_DURATION, zoom: scale };
      // The middle of the room left of what floats on the right: the view's middle moves right
      // by half of it, so the card stands left of the middle.
      void flow.setCenter(
        position.x + (widths.get(key) ?? CARD_WIDTH) / 2 + rightInset / 2 / scale,
        position.y + height / 2,
        {
          zoom: scale,
          duration: MOVE_DURATION,
        },
      );
    },
    [flow, heights, widths, laidOut, rightInset],
  );

  /** The layout shown before the last one, to see how far the selected card moved. */
  const previous = React.useRef<BoxLayout>(undefined);

  // A card that grows, as its text is written in the detail or it is resized, lays the graph anew, so
  // nothing hides under it. The view follows the selected card so it stays put on the screen, or,
  // still on its way to the middle, it is brought there anew.
  React.useLayoutEffect(() => {
    const before = previous.current;
    const after = laidOut?.layout;
    previous.current = after;
    const from = selected === undefined ? undefined : before?.nodes.get(selected);
    const to = selected === undefined ? undefined : after?.nodes.get(selected);
    if (selected === undefined || from === undefined || to === undefined || after === before) {
      return;
    }

    const moving = centering.current;
    if (moving !== undefined && moving.key === selected && Date.now() < moving.until) {
      center(selected, moving.zoom);
      return;
    }

    if (from.x === to.x && from.y === to.y) {
      return;
    }

    const { x, y, zoom } = flow.getViewport();
    void flow.setViewport({ x: x - (to.x - from.x) * zoom, y: y - (to.y - from.y) * zoom, zoom });
  }, [laidOut, selected, center, flow]);

  React.useEffect(() => {
    const key = pending.current;
    if (key !== undefined && laidOut?.layout.nodes.has(key) === true && heights.has(key)) {
      pending.current = undefined;
      center(key, Math.max(flow.getZoom(), FAR_ZOOM));
    }
  }, [laidOut, heights, center, flow]);

  React.useEffect(() => {
    if (!fitting.current || laidOut === undefined) {
      return undefined;
    }

    // A frame later, once the cards of the new layout are on the canvas.
    const frame = requestAnimationFrame(() => {
      if (fitting.current) {
        // No closer than the cards' own size: a draft of one node would fill the screen.
        void flow.fitView({ maxZoom: 1, minZoom: MIN_ZOOM });
      }
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [laidOut, flow]);

  React.useImperativeHandle(
    ref,
    () => ({
      reveal: (id) => {
        const index = draft.nodes.findIndex((node) => {
          return node.id === id;
        });
        if (index < 0) {
          return;
        }

        const key = keyOf(index);
        selectOne(key);
        // A card not laid out and measured yet, as when the canvas just opened, is brought to
        // the middle once it is.
        if (laidOut?.layout.nodes.has(key) !== true || !heights.has(key)) {
          pending.current = key;
          return;
        }

        center(key, Math.max(flow.getZoom(), FAR_ZOOM));
      },
      fitNext: () => {
        fitting.current = true;
      },
      selectedNode: () => (selected === undefined ? undefined : draft.nodes[indexOf(selected)]?.id),
    }),
    [draft, center, flow, selected, laidOut, heights],
  );

  // ReactFlow's `nodes` and `edges` props take mutable arrays; the memos are never changed here.
  const nodes = React.useMemo<(DraftFlowNode | InitialFlowNode | EndFlowNode)[]>(() => {
    const position = (key: string) => laidOut?.layout.nodes.get(key) ?? { x: 0, y: 0 };
    const starts = new Set(startsOf(keyed).map((node) => node.id));
    const problems = draftProblems(keyed);
    const problemsOf = new Map(
      problems.flatMap(({ id, problems: kinds }) => {
        return id === undefined ? [] : [[id, kinds] as const];
      }),
    );
    const indexById = new Map(draft.nodes.map((node, index) => [node.id, index]));
    /** The edges are raised when selected or leading into a selected card; see `marked`. */
    const raisesEdge = (source: string, index: number, target: string) =>
      selection.edges.includes(edgeId(source, index)) || selection.nodes.includes(target);
    return [
      ...draft.nodes.map((node, index): DraftFlowNode => {
        const key = keyOf(index);
        const height = heights.get(key);
        const raised = keyed.nodes[index]?.choices.some((choice, at) => {
          return raisesEdge(key, at, choice.to);
        });
        return {
          id: key,
          type: 'draft',
          position: position(key),
          ...(raised === true ? { zIndex: RAISED_SOURCE_Z_INDEX } : {}),
          // The size measured here: React Flow keeps a node it knows the size of visible while
          // the node changes, so a field in it keeps the focus; without it, it hides the node
          // till it measures the node again.
          ...(height === undefined ? {} : { measured: { width: widthOf(node), height } }),
          // A card a play did not go through fades, as its edges do.
          className: 'transition-opacity duration-300',
          style: {
            opacity: playedKeys === undefined || playedKeys.cards.has(key) ? 1 : UNPLAYED_OPACITY,
          },
          selected: selection.nodes.includes(key),
          data: {
            node,
            start: starts.has(key),
            problems: problemsOf.get(key) ?? [],
            maxHeight,
            dropTarget: key === dropTarget,
            color: tagColor(index),
            targetOrder: laidOut?.out.get(key)?.map((target) => {
              return draft.nodes[indexOf(target)]?.id ?? target;
            }),
            choiceColors: node.choices.map((choice) => {
              const target = indexById.get(choice.to);
              return target === undefined ? undefined : tagColor(target);
            }),
          },
        };
      }),
      {
        id: INITIAL_ID,
        type: 'initial',
        position: position(INITIAL_ID),
        measured: { width: INITIAL_SIZE, height: INITIAL_SIZE },
        // Over its raised edges too.
        ...(startsOf(keyed).some((node) => {
          return (
            selection.nodes.includes(node.id) || selection.edges.includes(initialEdgeId(node.id))
          );
        })
          ? { zIndex: RAISED_SOURCE_Z_INDEX }
          : {}),
        data: {},
        selectable: false,
      },
      ...endsOf(keyed).map((node): EndFlowNode => ({
        id: finalRingId(node.id),
        type: 'final',
        position: position(finalRingId(node.id)),
        measured: { width: FINAL_SIZE, height: FINAL_SIZE },
        className: cn(END_FADE, node.id === endLeaving && 'opacity-0'),
        data: {
          routes: routes.get(node.id),
          difference: differences.get(node.id),
        },
        selectable: false,
      })),
    ];
  }, [
    draft,
    keyed,
    routes,
    differences,
    laidOut,
    selection.nodes,
    selection.edges,
    maxHeight,
    heights,
    dropTarget,
    endLeaving,
    playedKeys,
  ]);

  const edges = React.useMemo<RouteEdge[]>(() => {
    const route = (id: string) => laidOut?.layout.edges.get(id);
    const parallel = parallelEdges(keyed);
    /**
     * The one edge of parallel ones drawn from afar: the selected one, so it shows, or else the
     * middle one, which runs between the others.
     */
    const drawnOf = (group: readonly string[]) =>
      group.find((id) => selection.edges.includes(id)) ?? group[Math.floor(group.length / 2)];
    /**
     * From afar, the labels of parallel edges stacked on the line drawn for them all, around the
     * middle of its label, or of its route when it has none; by edge id.
     */
    const stacked = new Map<string, { readonly label: Box; readonly shift: number }>();
    if (far) {
      for (const group of new Set(parallel.values())) {
        const drawn = drawnOf(group);
        const points = drawn === undefined ? [] : (route(drawn)?.points ?? []);
        const labels = group.flatMap((id) => {
          const label = route(id)?.label;
          return label === undefined ? [] : [[id, label] as const];
        });
        const first = points[0];
        const last = points.at(-1);
        if (group.length < 2 || labels.length === 0 || first === undefined || last === undefined) {
          continue;
        }

        const own = drawn === undefined ? undefined : route(drawn)?.label;
        const near =
          own === undefined
            ? { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 }
            : { x: own.x + own.width / 2, y: own.y + own.height / 2 };
        // A smooth edge passes through its label's middle, so its labels stay there.
        const anchor = smoothEdges && own !== undefined ? near : closestOnRoute(points, near);
        // The text's own height, without the room the layout keeps for it to grow.
        const textHeight = (label: Box) => label.height / LABEL_GROW;
        const height = labels.reduce(
          (sum, [, label]) => sum + textHeight(label) + STACK_GAP,
          -STACK_GAP,
        );
        let top = -height / 2;
        for (const [id, label] of labels) {
          stacked.set(id, {
            label: {
              ...label,
              x: anchor.x - label.width / 2,
              y: anchor.y - label.height / 2,
            },
            shift: top + textHeight(label) / 2,
          });
          top += textHeight(label) + STACK_GAP;
        }
      }
    }

    /**
     * The labels on their lines, apart from the cards and each other; a smooth edge passes through
     * its label where ELK placed it, so its labels stay there.
     */
    const onLines = smoothEdges
      ? new Map<string, Box>()
      : labelsOnLines(
          keyed.nodes.flatMap((node) =>
            node.choices.flatMap((choice, index) => {
              const id = edgeId(node.id, index);
              const laid = route(id);
              return laid?.label === undefined || choice.to === NOWHERE
                ? []
                : [{ id, points: laid.points, label: laid.label }];
            }),
          ),
          keyed.nodes.flatMap((node) => {
            const at = laidOut?.layout.nodes.get(node.id);
            const height = heights.get(node.id);
            return at === undefined || height === undefined
              ? []
              : [{ ...at, width: widthOf(node), height }];
          }),
        );

    /**
     * Close up every label shows; from afar those of the edge or card under the pointer, of the
     * selected edges, and of the edges into and out of the selected cards.
     */
    const labelShown = (source: string, target: string, group: readonly string[]) =>
      !far ||
      group.some((id) => selection.edges.includes(id)) ||
      selection.nodes.includes(source) ||
      selection.nodes.includes(target) ||
      (revealing?.kind === 'node' && (revealing.id === source || revealing.id === target)) ||
      (revealing?.kind === 'edge' && group.includes(revealing.id));
    const plain = (id: string, source: string, target: string): RouteEdge => ({
      id,
      type: 'route',
      source,
      target,
      markerEnd: ARROW_HEAD,
      data: { points: route(id)?.points ?? [], dimmed: false, smooth: smoothEdges },
    });
    /**
     * The edges are faded but those selected or under the pointer, merged into it, or into or out
     * of a card selected or under the pointer; with nothing such, every edge is faded.
     */
    const activeCard = (id: string) =>
      selection.nodes.includes(id) || (hovered?.kind === 'node' && hovered.id === id);
    const activeEdge = (edge: RouteEdge) =>
      selection.edges.includes(edge.id) ||
      activeCard(edge.source) ||
      activeCard(edge.target) ||
      (hovered?.kind === 'edge' && (parallel.get(edge.id) ?? [edge.id]).includes(hovered.id));

    /** The selected edges in the text's color, and every edge into a selected card over its line. */
    const marked = (edge: RouteEdge): RouteEdge => {
      const data = edge.data ?? { points: [], dimmed: false };
      const into = selection.nodes.includes(edge.target);
      if (selection.edges.includes(edge.id)) {
        return {
          ...edge,
          markerEnd: { ...ARROW_HEAD, color: SELECTED_COLOR },
          style: { stroke: SELECTED_COLOR, strokeWidth: SELECTED_STROKE },
          zIndex: SELECTED_EDGE_Z_INDEX,
          data: { ...data, color: SELECTED_COLOR, labelZIndex: RAISED_LABEL_Z_INDEX },
        };
      }

      if (into) {
        return {
          ...edge,
          zIndex: INTO_SELECTED_Z_INDEX,
          data: {
            ...data,
            focusTarget: true,
            focusLine: SCREEN_FOCUS_LINE,
            labelZIndex: RAISED_LABEL_Z_INDEX,
          },
        };
      }

      return edge;
    };

    return [
      ...startsOf(keyed).map((node) => plain(initialEdgeId(node.id), INITIAL_ID, node.id)),
      ...keyed.nodes.flatMap((node) =>
        node.choices.flatMap((choice, index): RouteEdge[] => {
          // A choice to no node has its dot, but no edge.
          if (choice.to === NOWHERE) {
            return [];
          }

          const id = edgeId(node.id, index);
          const stack = stacked.get(id);
          const label = stack?.label ?? onLines.get(id) ?? route(id)?.label;
          const group = parallel.get(id) ?? [id];
          const labeled = labelShown(node.id, choice.to, group);
          const edge: RouteEdge = {
            ...plain(id, node.id, choice.to),
            sourceHandle: dotHandle(index),
            data: {
              points: route(id)?.points ?? [],
              text: choice.label,
              ...(label === undefined ? {} : { label }),
              dimmed: false,
              smooth: smoothEdges,
              ...(far && drawnOf(group) !== id ? { lineHidden: true } : {}),
              ...(labeled ? {} : { labelHidden: true }),
              ...(stack === undefined ? {} : { labelShift: stack.shift }),
              // From afar the label lies over the cards, which it outgrows, as it fades out too.
              ...(far ? { labelZIndex: RAISED_LABEL_Z_INDEX } : {}),
            },
          };
          return [edge];
        }),
      ),
      ...endsOf(keyed).map((node) => ({
        ...plain(finalEdgeId(node.id), node.id, finalRingId(node.id)),
        sourceHandle: dotHandle('new'),
        className: cn(END_FADE, node.id === endLeaving && 'opacity-0'),
      })),
    ]
      .map(marked)
      .map((edge) => {
        // While playing, the way stands out in its color and every other edge fades.
        if (playedKeys !== undefined) {
          const data = edge.data ?? { points: [], dimmed: false };
          if (!playedKeys.edges.has(edge.id)) {
            return { ...edge, data: { ...data, dimmed: true, dimOpacity: UNPLAYED_OPACITY } };
          }

          return {
            ...edge,
            markerEnd: { ...ARROW_HEAD, color: PLAYED_COLOR },
            style: { stroke: PLAYED_COLOR, strokeWidth: SELECTED_STROKE },
            zIndex: SELECTED_EDGE_Z_INDEX,
            data: { ...data, color: PLAYED_COLOR, labelZIndex: RAISED_LABEL_Z_INDEX },
          };
        }

        if (activeEdge(edge)) {
          return edge;
        }

        const data = edge.data ?? { points: [], dimmed: false };
        return { ...edge, data: { ...data, dimmed: true, dimOpacity: INACTIVE_OPACITY } };
      });
  }, [
    keyed,
    laidOut,
    heights,
    selection,
    smoothEdges,
    endLeaving,
    far,
    revealing,
    hovered,
    playedKeys,
  ]);

  /** What waits for a yes to be removed: the cards and edges selected when it was asked. */
  const [removing, setRemoving] = React.useState<Selection>();

  /** Set when the new edge being dragged is called off, so its end changes nothing. */
  const aborted = React.useRef(false);
  /** Calls off the new edge being dragged: it ends as if let go, and its end is ignored. */
  const abortConnection = React.useCallback(() => {
    if (!store.getState().connection.inProgress) {
      return false;
    }

    aborted.current = true;
    // React Flow ends a drag on the document's `mouseup`.
    wrapper.current?.ownerDocument.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return true;
  }, [store]);

  // A right click calls off the new edge being dragged too, and shows no menu then.
  React.useEffect(() => {
    let menuless = false;
    const onDown = (event: MouseEvent) => {
      if (event.button === 2 && abortConnection()) {
        event.preventDefault();
        menuless = true;
      }
    };

    const onMenu = (event: MouseEvent) => {
      if (menuless) {
        event.preventDefault();
        menuless = false;
      }
    };

    window.addEventListener('mousedown', onDown, { capture: true });
    window.addEventListener('contextmenu', onMenu, { capture: true });
    return () => {
      window.removeEventListener('mousedown', onDown, { capture: true });
      window.removeEventListener('contextmenu', onMenu, { capture: true });
    };
  }, [abortConnection]);

  // Keys on the canvas. Esc calls off a new edge being dragged. On the selected card, Enter or
  // Space opens it in the detail, ⌘⌫ or Delete asks to remove it; on the selected edge, ⌘⌫ or
  // Delete removes its choice. Only on the canvas or nowhere in particular: in a text the keys
  // write, on a button Enter and Space press it, and in a dialog they are the dialog's.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && abortConnection()) {
        event.preventDefault();
        return;
      }

      const plainKey = !event.metaKey && !event.ctrlKey && !event.altKey && !event.repeat;
      const open = (event.key === ' ' || event.key === 'Enter') && plainKey;
      const remove =
        (event.key === 'Backspace' && (event.metaKey || event.ctrlKey)) ||
        (event.key === 'Delete' && !event.metaKey && !event.ctrlKey && !event.altKey);
      if ((!open && !remove) || event.defaultPrevented) {
        return;
      }

      const target = event.target;
      const onCanvas =
        target === document.body ||
        (target instanceof Node && wrapper.current?.contains(target) === true);
      if (
        !onCanvas ||
        isWritable(target) ||
        (target instanceof Element && target.closest('button, a, [role="button"]') !== null)
      ) {
        return;
      }

      if (
        remove &&
        onChange !== undefined &&
        (selection.nodes.length > 0 || selection.edges.length > 0)
      ) {
        event.preventDefault();
        setRemoving(selection);
        return;
      }

      const node = selected === undefined ? undefined : draft.nodes[indexOf(selected)];
      if (node === undefined || selected === undefined) {
        return;
      }

      if (open && onOpen !== undefined) {
        event.preventDefault();
        onOpen(node.id);
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [draft, selected, selection, onOpen, onChange, abortConnection]);

  /** The question and the change of a removal waiting for a yes. */
  const removal = (() => {
    if (removing === undefined) {
      return undefined;
    }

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
    const apply = () => {
      selectOne(undefined);
      onChange?.(
        removeAll(draft, {
          nodes: removedNodes.map((node) => node.id),
          choices: choices.map(({ node, index }) => ({ id: node.id, index })),
          starts: starts.map((node) => node.id),
        }),
      );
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
        apply,
      };
    }

    if (count === 1 && start !== undefined) {
      return {
        question: `Smazat šipku začátku do uzlu ${start.id}?`,
        detail: 'Uzel zůstane. Vrátit to jde tlačítkem Zpět.',
        apply,
      };
    }

    if (count === 1 && choice !== undefined) {
      return {
        question: `Smazat volbu „${edgeText(choice.choice.label)}“ uzlu ${choice.node.id}?`,
        detail: `Vede do uzlu ${choice.choice.to}; ten zůstane. Vrátit to jde tlačítkem Zpět.`,
        apply,
      };
    }

    const arrows = choices.length + starts.length;
    const parts = [
      ...(removedNodes.length > 0
        ? [`${removedNodes.length} ${counted(removedNodes.length, 'uzel', 'uzly', 'uzlů')}`]
        : []),
      ...(arrows > 0 ? [`${arrows} ${counted(arrows, 'šipku', 'šipky', 'šipek')}`] : []),
    ];
    return {
      question: `Smazat ${parts.join(' a ')}?`,
      detail:
        removedNodes.length > 0
          ? 'Volby, které do smazaných uzlů vedou, se smažou taky. Vrátit to jde tlačítkem Zpět.'
          : 'Uzly zůstanou. Vrátit to jde tlačítkem Zpět.',
      apply,
    };
  })();
  // Nothing left of what was to be removed: no question waits, so no later one comes up by it.
  if (removing !== undefined && removal === undefined) {
    setRemoving(undefined);
  }

  /** The yes of the removal dialog, focused when it opens, so Enter removes. */
  const confirmRemoval = React.useRef<HTMLButtonElement>(null);

  /**
   * Leads a new choice of `source`, or of a new node without one, into `target`, and brings the
   * node the choice is on to the middle, selected.
   */
  const linkIn = (target: string, source: string | undefined) => {
    if (onChange === undefined) {
      return;
    }

    const next = linkInto(draft, target, source);

    const key = keyOf(
      next.draft.nodes.findIndex((node) => {
        return node.id === next.source;
      }),
    );
    onChange(next.draft);
    selectOne(key);
    pending.current = key;
  };

  /** A new node the start dot points at, brought to the middle, selected. */
  const startNew = () => {
    if (onChange === undefined) {
      return;
    }

    const next = startInNew(draft);
    const key = keyOf(next.draft.nodes.length - 1);
    onChange(next.draft);
    selectOne(key);
    pending.current = key;
  };

  const link = (source: string, dot: number | 'new', target: string | undefined) => {
    if (onChange === undefined) {
      return;
    }

    const next = linkChoice(draft, source, dot, target);

    const key = keyOf(
      next.draft.nodes.findIndex((node) => {
        return node.id === next.target;
      }),
    );
    onChange(next.draft);
    selectOne(key);
    pending.current = key;
  };

  /** A drag from a dot: dropped on a node it leads there, elsewhere it draws out a new node. */
  const onConnectEnd = (_event: MouseEvent | TouchEvent, connection: FinalConnectionState) => {
    if (aborted.current) {
      aborted.current = false;
      return;
    }

    const from = connection.fromNode?.id;
    // The card pointed at last while dragging; React Flow's final `to` is not always the last one.
    const over = connection.toNode?.id ?? lastTarget.current;
    const overNode = over === undefined ? undefined : draft.nodes[indexOf(over)]?.id;
    // The start's arrow points at a node dropped on; dropped elsewhere, at a new node.
    if (from === INITIAL_ID) {
      if (overNode === undefined) {
        startNew();
      } else if (onChange !== undefined) {
        onChange(addStart(draft, overNode));
      }

      return;
    }

    const source = from === undefined ? undefined : draft.nodes[indexOf(from)]?.id;
    const dot = dotOf(connection.fromHandle?.id);
    // A choice does not lead back into its own node: dropped there, nothing changes.
    if (source === undefined || dot === undefined || over === from) {
      return;
    }

    // From the top plus the choice leads the other way: from the node dropped on into this one.
    if (dot === 'in') {
      linkIn(source, overNode);
      return;
    }

    link(source, dot, overNode);
  };

  return (
    <CardContext value={cards}>
      <OverCardContext value={dropTarget !== undefined}>
        <div
          ref={wrapper}
          // The author takes the view over: it is no longer fitted to each new layout.
          onPointerDownCapture={stopFitting}
          onWheelCapture={stopFitting}
          {...(altHeld && onChange !== undefined ? { 'data-alt-link': '' } : {})}
          className={cn(
            // The edges' labels larger than the story graph's, to read the choices easily.
            'story-graph relative size-full transition-opacity duration-200 [--edge-label-scale:1.4]',
            // An edge is as easy to point at from afar as close up: at least 12 screen pixels.
            '[&_.react-flow\\_\\_edge-interaction]:[stroke-width:max(20px,calc(12*var(--line,1px)))]',
            laidOut === undefined && 'opacity-0',
            className,
          )}
        >
          {draft.nodes.length === 0 && onChange !== undefined && (
            // A draft with no node yet says how to begin; the start dot is all there is. Under the
            // editor's floating bars, which lie over the canvas's top.
            <p className='pointer-events-none absolute inset-x-0 top-20 z-10 text-center text-sm text-muted-foreground'>
              Koncept je prázdný. Klikněte na tečku začátku, nebo z ní táhněte do prázdna, a vznikne
              první uzel.
            </p>
          )}
          <ReactFlow
            // On the graph's element, where `ScreenLines` sets `--zoom-out-soft` it is worked from.
            style={LABEL_MAX_STYLE}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodeClick={(event, node) => {
              // The room around a card only shows its dots sooner: a click there is on the pane.
              if (onHalo(event.target)) {
                if (!event.shiftKey) {
                  selectOne(undefined);
                }

                return;
              }

              if (node.type !== 'draft') {
                return;
              }

              // With Shift the card joins the selection, or leaves it, and the view stays.
              if (event.shiftKey) {
                setSelection((current) => ({ ...current, nodes: toggled(current.nodes, node.id) }));
                return;
              }

              if (node.id !== selected) {
                selectOne(node.id);
                center(node.id);
              }
            }}
            onNodeDoubleClick={(event, node) => {
              // Not on a dot or a plus, which have their own clicks, nor in the room around.
              const onDot =
                event.target instanceof Element &&
                event.target.closest('.react-flow__handle') !== null;
              if (node.type !== 'draft' || onDot || onHalo(event.target)) {
                return;
              }

              selectOne(node.id);
              // A double click opens the node in the detail; a canvas only shown brings it close.
              const opened = draft.nodes[indexOf(node.id)];
              if (onOpen !== undefined && opened !== undefined) {
                onOpen(opened.id);
                return;
              }

              center(node.id, CLOSE_ZOOM);
            }}
            onPaneClick={(event) => {
              if (!event.shiftKey) {
                selectOne(undefined);
              }
            }}
            onEdgeMouseEnter={(_event, edge) => {
              setHovered({ kind: 'edge', id: edge.id });
            }}
            onEdgeMouseLeave={() => {
              setHovered(undefined);
            }}
            onNodeMouseEnter={(_event, node) => {
              setHovered({ kind: 'node', id: node.id });
            }}
            onNodeMouseLeave={() => {
              setHovered(undefined);
            }}
            onEdgeClick={(event, edge) => {
              // A choice's edge can be selected, and the start's, not an end's.
              if (pickOfEdge(edge.id) === undefined) {
                return;
              }

              setSelection((current) =>
                event.shiftKey
                  ? { ...current, edges: toggled(current.edges, edge.id) }
                  : { nodes: [], edges: [edge.id] },
              );
            }}
            onConnectEnd={onConnectEnd}
            connectionLineComponent={DragLine}
            // A click on a dot is no way to connect, and a move this small still a click: on the
            // plus it adds a choice.
            connectOnClick={false}
            isValidConnection={(connection) => connection.source !== connection.target}
            connectionDragThreshold={CLICK_DISTANCE}
            colorMode={resolved}
            // Far enough out for the whole of a wide graph, as many ends side by side, in a small window.
            minZoom={MIN_ZOOM}
            nodesDraggable={false}
            nodesConnectable={onChange !== undefined}
            zoomOnDoubleClick={false}
            // Space opens the selected node; the canvas pans by dragging anyway.
            panActivationKeyCode={null}
            // Shift selects more cards and edges by clicks, not by a box.
            selectionKeyCode={null}
            deleteKeyCode={null}
            proOptions={{ hideAttribution: true }}
          >
            <Background />
            <Controls showInteractive={false} />
            <ScreenLines />
          </ReactFlow>
          <AlertDialog
            open={removal !== undefined}
            onOpenChange={(open) => {
              if (!open) {
                setRemoving(undefined);
              }
            }}
          >
            <AlertDialogContent
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                confirmRemoval.current?.focus();
              }}
            >
              <AlertDialogHeader>
                <AlertDialogTitle>{removal?.question}</AlertDialogTitle>
                <AlertDialogDescription>{removal?.detail}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Zrušit</AlertDialogCancel>
                <AlertDialogAction
                  ref={confirmRemoval}
                  variant='destructive'
                  onClick={() => {
                    removal?.apply();
                  }}
                >
                  Smazat
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </OverCardContext>
    </CardContext>
  );
};

/**
 * The draft as a graph laid out by ELK from top to bottom. Each card is as high as its text, up to
 * the canvas's height; zoomed out, it shows only its summary. A click selects a node and brings it
 * to the middle, a double click, Enter or Space opens it in the detail; a drag from the circles in
 * a card's corners onto a node leads a choice there, and dragged elsewhere draws out a new node.
 */
export const DraftCanvas = (props: DraftCanvasProps) => (
  <ReactFlowProvider>
    <Canvas {...props} />
  </ReactFlowProvider>
);
