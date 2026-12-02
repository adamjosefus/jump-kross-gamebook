import { IconPlus } from '@tabler/icons-react';
import {
  getBezierPath,
  Handle,
  Position,
  useReactFlow,
  useStore,
  type ConnectionLineComponentProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import * as React from 'react';

import { FinalDot } from '@/features/story/graph-edges';
import { INITIAL_SIZE } from '@/features/story/graph-layout';
import { czechPlural } from '@/lib/czech-plural';
import { cn } from '@/lib/utils';

import { CardContext, dotOf, OverCardContext, START_HANDLE } from './canvas-context';
import type { Range, RoutesToEnd } from './draft';
import { differenceText } from './numbers';

/** A number of a range: one when the ways do not differ, else the shortest and the longest. */
const rangeText = ({ min, max }: Range) => {
  const number = (value: number) => value.toLocaleString('cs-CZ');
  return min === max ? number(min) : `${number(min)}–${number(max)}`;
};

/**
 * How much the numbers under the end rings resist the zoom: 0 zooms them with the canvas, 1 keeps
 * them as large on the screen at any zoom. At 0.75 they are 8 px high at the zoom of 0.3 against
 * 11 px at 1, and 13 px at 2.
 */
const LABEL_ZOOM_RESISTANCE = 0.75;

export type EndFlowNode = Node<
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
export const EndRing = ({ data: { routes, difference } }: NodeProps<EndFlowNode>) => {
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
            {rangeText(routes.steps)} {czechPlural(routes.steps.max, 'uzel', 'uzly', 'uzlů')}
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
export const StartDot = () => {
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
export const DragLine = ({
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
