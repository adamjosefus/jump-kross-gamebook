import { IconDirectionSign, IconQrcode } from '@tabler/icons-react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  type Edge,
  type EdgeProps,
  useStoreApi,
  type Node,
  type XYPosition,
} from '@xyflow/react';
import * as React from 'react';

import { cn } from '@/lib/utils';

import { FINAL_SIZE, INITIAL_SIZE, LABEL_LINE_HEIGHT, labelLines, type Box } from './graph-layout';

/** Radius of the rounded corners where an edge turns. */
const CORNER_RADIUS = 8;

/** Where the line around a focused node is, and the gap an arrow makes in it. */
export interface FocusLine {
  /** Of the line's middle from the card. */
  readonly distance: number;
  /** Half of the gap's length. */
  readonly gap: number;
  /** Of the gap, across the line; wider than the line, so nothing of it shows. */
  readonly width: number;
  /**
   * A CSS number all three are scaled by, e.g. `var(--zoom-out)` to keep the gap as large on the
   * screen at any zoom, like a line that keeps its width; none keeps them in the canvas's units.
   */
  readonly scale?: string;
}

/**
 * The line around a selected or focused card, `outline-offset` of 3 and a width of 1 screen pixel
 * off its ring of 1: the arrows into the card clear a gap in it, as large on the screen at any zoom.
 */
export const SCREEN_FOCUS_LINE: FocusLine = {
  distance: 3.5,
  gap: 9,
  width: 3,
  scale: 'var(--zoom-out, 1)',
};

/**
 * The thin yellow line around a selected or focused card, off its own ring, as `SCREEN_FOCUS_LINE`.
 * Deeper on the light canvas, where a light yellow would fade.
 */
export const SELECTED_OUTLINE =
  'outline-[length:var(--line,1px)] outline-offset-[calc(3*var(--line,1px))] outline-yellow-500 dark:outline-yellow-400';

/**
 * The same yellow line along both sides of a selected edge, as far off it as `SELECTED_OUTLINE` is
 * off a card: drawn as a wide yellow stroke under a narrower one in the canvas's color, so of the
 * yellow only a line each side shows; in screen pixels, at any zoom of the canvas.
 */
const SELECTED_EDGE_LINE = 'stroke-yellow-500 dark:stroke-yellow-400';
const selectedEdgeOutline = (edgeWidth: number) => ({
  line: `calc(${edgeWidth + 8} * var(--line, 1px))`,
  gap: `calc(${edgeWidth + 6} * var(--line, 1px))`,
});

/** How much of the zoom `--zoom-out-soft` takes back: text that grows as the canvas shrinks, slower. */
const SOFT_ZOOM_OUT = 0.4;

/**
 * Keeps the lines as wide on the screen at any zoom: `--line` is one screen pixel in the canvas's
 * units, for the cards' outlines, and the edges are as wide. `--zoom-out` is one over the zoom, for
 * what should shrink less than the canvas; `--zoom-out-soft` is it to the power of
 * `SOFT_ZOOM_OUT`, for what should shrink only a little less. `--edge-label-zoom` scales the
 * edges' labels: one over the zoom keeps them as large on the screen at any zoom;
 * `labelResistance` below 1 lets them shrink a little with the canvas, up to `labelMax` times the
 * room laid out for them. The powers are worked out here, as CSS `pow()` is newer than the
 * browsers the app is built for. The arrowheads follow the edges' width. Set on the graph's
 * element, so zooming does not render it again; placed inside `ReactFlow`.
 */
export const ScreenLines = ({
  labelResistance = 1,
  labelMax = Number.POSITIVE_INFINITY,
}: {
  readonly labelResistance?: number;
  readonly labelMax?: number;
}) => {
  const store = useStoreApi();
  React.useEffect(() => {
    const apply = ({ domNode, transform: [, , zoom] }: ReturnType<typeof store.getState>) => {
      domNode?.style.setProperty('--line', `${1 / zoom}px`);
      domNode?.style.setProperty('--zoom-out', `${1 / zoom}`);
      domNode?.style.setProperty('--zoom-out-soft', `${(1 / zoom) ** SOFT_ZOOM_OUT}`);
      domNode?.style.setProperty(
        '--edge-label-zoom',
        `${Math.min((1 / zoom) ** labelResistance, labelMax)}`,
      );
      domNode?.style.setProperty('--xy-edge-stroke-width', `${1 / zoom}`);
      domNode?.style.setProperty('--xy-connectionline-stroke-width', `${1 / zoom}`);
    };

    apply(store.getState());
    return store.subscribe(apply);
  }, [store, labelResistance, labelMax]);
  return null;
};

export const ARROW_HEAD = { type: MarkerType.Arrow, width: 22, height: 22 } as const;

export type RouteEdge = Edge<
  {
    readonly points: readonly XYPosition[];
    readonly text?: string;
    /** The edge is a QR choice, or a button's; missing, the label has no icon. */
    readonly qr?: boolean;
    readonly label?: Box;
    /**
     * The edge is selected: a thin yellow line runs along it on both sides, as around a selected
     * card; the number is how wide the edge itself is, in screen pixels.
     */
    readonly outlined?: number;
    /** Of the label; the theme's text color when missing. */
    readonly color?: string;
    /** The edge leads to the focused node, so its arrow clears a gap in the line around it. */
    readonly focusTarget?: boolean;
    /** That line, `SCREEN_FOCUS_LINE` by default. */
    readonly focusLine?: FocusLine;
    /**
     * Of the label, for an edge raised over the others: the edge's own layer lies above the labels
     * otherwise, and its line would strike its label through.
     */
    readonly labelZIndex?: number;
    /**
     * Drawn as one Bézier curve from the start to the end, not along the route with right angles;
     * the label is moved onto the curve.
     */
    readonly smooth?: boolean;
    /** Only the label is drawn: the line is merged into a parallel edge between the same nodes. */
    readonly lineHidden?: boolean;
    /**
     * The label fades out, e.g. zoomed out till the pointer comes over the edge or its nodes; it
     * fades in again when shown.
     */
    readonly labelHidden?: boolean;
    /**
     * How far down the label moves from its place, in the room laid out for labels: it grows with
     * the label, so labels stacked by it stay apart at any zoom.
     */
    readonly labelShift?: number;
    readonly dimmed: boolean;
    /** How opaque a dimmed edge and its label are; 0.3 by default. */
    readonly dimOpacity?: number;
  },
  'route'
>;

/**
 * SVG path through the points with every turn rounded by a quadratic curve; the radius shrinks to
 * half of a short segment, so two turns close together do not overlap.
 */
export const roundedPath = (points: readonly XYPosition[]) =>
  points
    .map((point, index) => {
      const previous = points[index - 1];
      const next = points[index + 1];
      if (previous === undefined) {
        return `M ${point.x} ${point.y}`;
      }

      if (next === undefined) {
        return `L ${point.x} ${point.y}`;
      }

      const radius = Math.min(
        CORNER_RADIUS,
        Math.hypot(point.x - previous.x, point.y - previous.y) / 2,
        Math.hypot(next.x - point.x, next.y - point.y) / 2,
      );
      const toward = (to: XYPosition) => {
        const length = Math.hypot(to.x - point.x, to.y - point.y) || 1;
        return {
          x: point.x + ((to.x - point.x) / length) * radius,
          y: point.y + ((to.y - point.y) / length) * radius,
        };
      };

      const start = toward(previous);
      const end = toward(next);
      return `L ${start.x} ${start.y} Q ${point.x} ${point.y} ${end.x} ${end.y}`;
    })
    .join(' ');

/**
 * How long a smooth edge's handles are, as a share of how far down, or up, it runs: long enough
 * that it leaves its card and comes into the next one upright, and bends in one sweep between.
 */
const HANDLE_SHARE = 0.7;

/** How long a smooth edge's handles are at least, in pixels, so a short one still bends softly. */
const MIN_HANDLE = 40;

/**
 * A smooth edge as one Bézier curve from the route's start to its end, its two handles straight
 * down out of the start and straight up from the end: it leaves a card's bottom and comes into
 * the next one's top upright. The bends of the route between are not followed.
 */
const curveOf = (points: readonly XYPosition[]) => {
  const start = points[0];
  const end = points.at(-1);
  if (start === undefined || end === undefined) {
    return undefined;
  }

  const pull = Math.max(Math.abs(end.y - start.y) * HANDLE_SHARE, MIN_HANDLE);
  return {
    start,
    first: { x: start.x, y: start.y + pull },
    second: { x: end.x, y: end.y - pull },
    end,
  };
};

/** The smooth edge's path; see `curveOf`. */
export const smoothPath = (points: readonly XYPosition[]) => {
  const curve = curveOf(points);
  if (curve === undefined) {
    return '';
  }

  const { start, first, second, end } = curve;
  return `M ${start.x} ${start.y} C ${first.x} ${first.y} ${second.x} ${second.y} ${end.x} ${end.y}`;
};

/** How many points of the curve `smoothLine` takes. */
const CURVE_SAMPLES = 48;

/** The curve of `smoothPath` as a line through many of its points, to put labels on it. */
export const smoothLine = (points: readonly XYPosition[]): readonly XYPosition[] => {
  const curve = curveOf(points);
  if (curve === undefined) {
    return [];
  }

  const { start, first, second, end } = curve;
  return Array.from({ length: CURVE_SAMPLES + 1 }, (_, step) => {
    const at = step / CURVE_SAMPLES;
    const rest = 1 - at;
    const weights = [rest ** 3, 3 * rest ** 2 * at, 3 * rest * at ** 2, at ** 3] as const;
    return {
      x: weights[0] * start.x + weights[1] * first.x + weights[2] * second.x + weights[3] * end.x,
      y: weights[0] * start.y + weights[1] * first.y + weights[2] * second.y + weights[3] * end.y,
    };
  });
};

/**
 * The label moved so its middle lies on the smooth curve, at the point nearest to where it lay:
 * the layout kept room for it along the route, and the curve runs close by.
 */
export const onSmoothLine = (points: readonly XYPosition[], label: Box): Box => {
  const middle = { x: label.x + label.width / 2, y: label.y + label.height / 2 };
  const on = closestOnRoute(smoothLine(points), middle);
  return { ...label, x: on.x - label.width / 2, y: on.y - label.height / 2 };
};

/**
 * The short piece across the line around the focused node, where the route's arrow ends: a path,
 * and, for a scaled line, the CSS transform that puts the path drawn around the arrow's end there.
 */
const focusLineGap = (
  points: readonly XYPosition[],
  line: FocusLine = SCREEN_FOCUS_LINE,
): { readonly d: string; readonly transform?: string } | undefined => {
  const end = points.at(-1);
  const previous = points.at(-2);
  if (end === undefined || previous === undefined) {
    return undefined;
  }

  const length = Math.hypot(end.x - previous.x, end.y - previous.y) || 1;
  const along = { x: (end.x - previous.x) / length, y: (end.y - previous.y) / length };
  if (line.scale !== undefined) {
    // Drawn with the arrow coming down to the origin, then turned its way and scaled.
    const turn = Math.atan2(along.y, along.x) - Math.PI / 2;
    return {
      d: `M ${-line.gap} ${-line.distance} L ${line.gap} ${-line.distance}`,
      transform: `translate(${end.x}px, ${end.y}px) rotate(${turn}rad) scale(${line.scale})`,
    };
  }

  const middle = {
    x: end.x - along.x * line.distance,
    y: end.y - along.y * line.distance,
  };
  const across = { x: -along.y * line.gap, y: along.x * line.gap };
  return {
    d: `M ${middle.x - across.x} ${middle.y - across.y} L ${middle.x + across.x} ${middle.y + across.y}`,
  };
};

/** The point of the route, a line through `points`, closest to `point`. */
export const closestOnRoute = (points: readonly XYPosition[], point: XYPosition): XYPosition =>
  points.slice(1).reduce<{ readonly at: XYPosition; readonly distance: number }>(
    (best, end, index) => {
      const start = points[index]!;
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const length = dx * dx + dy * dy;
      const along =
        length === 0
          ? 0
          : Math.min(
              1,
              Math.max(0, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length),
            );
      const at = { x: start.x + along * dx, y: start.y + along * dy };
      const distance = Math.hypot(point.x - at.x, point.y - at.y);
      return distance < best.distance ? { at, distance } : best;
    },
    { at: points[0] ?? point, distance: Number.POSITIVE_INFINITY },
  ).at;

/** Whether two boxes overlap. */
const overlap = (left: Box, right: Box) =>
  left.x < right.x + right.width &&
  right.x < left.x + left.width &&
  left.y < right.y + right.height &&
  right.y < left.y + left.height;

/** The box `grow` times as large around its middle. */
const grown = (box: Box, grow: number): Box => ({
  x: box.x - (box.width * (grow - 1)) / 2,
  y: box.y - (box.height * (grow - 1)) / 2,
  width: box.width * grow,
  height: box.height * grow,
});

/** How far a label slides along its line at a time, looking for room. */
const SLIDE_STEP = 6;

/**
 * The labels' boxes with their middles on their lines, not beside them: at the point of the
 * route closest to where ELK placed the label, or as near it along the same piece of the line as
 * there is room, apart from the `obstacles` (the cards), the labels placed before and the places
 * ELK kept for the labels after. With no room on the piece the label stays where ELK placed it,
 * which ELK kept free. The labels are
 * drawn `grow` times as large as laid out, and kept apart as such.
 */
export const labelsOnLines = (
  edges: readonly {
    readonly id: string;
    readonly points: readonly XYPosition[];
    readonly label: Box;
  }[],
  obstacles: readonly Box[],
  grow = 1,
): ReadonlyMap<string, Box> => {
  const placed: Box[] = [];
  // Where each label is left with no room on its line: a label placed before keeps off them.
  const fallbacks = edges.map(({ label }) => grown(label, grow));
  const free = (box: Box, order: number) => {
    const room = grown(box, grow);
    return ![...obstacles, ...placed, ...fallbacks.slice(order + 1)].some((other) =>
      overlap(room, other),
    );
  };

  return new Map(
    edges.map(({ id, points, label }, order) => {
      const middle = { x: label.x + label.width / 2, y: label.y + label.height / 2 };
      const near = closestOnRoute(points, middle);
      // The piece of the line the closest point lies on, to slide along.
      const piece = points.slice(1).findIndex((end, index) => {
        const start = points[index]!;
        return (
          Math.min(start.x, end.x) <= near.x &&
          near.x <= Math.max(start.x, end.x) &&
          Math.min(start.y, end.y) <= near.y &&
          near.y <= Math.max(start.y, end.y)
        );
      });
      const start = points[piece] ?? near;
      const end = points[piece + 1] ?? near;
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      const along = length === 0 ? 0 : Math.hypot(near.x - start.x, near.y - start.y);
      const boxAt = (distance: number): Box => {
        const at = length === 0 ? 0 : distance / length;
        return {
          ...label,
          x: start.x + at * (end.x - start.x) - label.width / 2,
          y: start.y + at * (end.y - start.y) - label.height / 2,
        };
      };

      const steps = Math.ceil(length / SLIDE_STEP);
      const found = Array.from({ length: 2 * steps + 1 }, (_, index) => {
        // 0, +1, -1, +2, -2, … steps from the closest point.
        const step = index % 2 === 0 ? -index / 2 : (index + 1) / 2;
        return along + step * SLIDE_STEP;
      })
        .filter((distance) => distance >= 0 && distance <= length)
        .map(boxAt)
        .find((box) => free(box, order));
      const box = found ?? label;
      placed.push(grown(box, grow));
      return [id, box] as const;
    }),
  );
};

/** How opaque a dimmed edge is, unless it says otherwise. */
const DIM_OPACITY = 0.3;

/** The labels' text size in pixels, `text-2xs`, before the label is scaled. */
export const LABEL_FONT_SIZE = 11;

/**
 * How much a label is scaled: as `ScreenLines` sets it to follow the zoom (`--edge-label-zoom`),
 * times `--edge-label-scale`, but never past `--edge-label-max-scale`, when a graph sets one.
 */
const LABEL_SCALE =
  'min(calc(var(--edge-label-zoom, 1) * var(--edge-label-scale, 1)), var(--edge-label-max-scale, 1000))';

/** Edge drawn along the route ELK computed, with its label where ELK placed it. */
export const RouteEdgeView = ({ data, markerEnd, style }: EdgeProps<RouteEdge>) => {
  if (data === undefined || data.points.length === 0) {
    return null;
  }

  const smooth = data.smooth === true;
  const label = data.label;
  const path = smooth ? smoothPath(data.points) : roundedPath(data.points);
  const line = data.focusLine ?? SCREEN_FOCUS_LINE;
  const drawn = data.lineHidden !== true;
  const gap = drawn && data.focusTarget === true ? focusLineGap(data.points, line) : undefined;
  const outline = data.outlined === undefined ? undefined : selectedEdgeOutline(data.outlined);
  return (
    <>
      {gap !== undefined && (
        <path
          d={gap.d}
          fill='none'
          stroke='var(--graph-canvas)'
          strokeWidth={line.width}
          {...(gap.transform === undefined ? {} : { style: { transform: gap.transform } })}
        />
      )}
      {drawn && outline !== undefined && (
        <>
          <path
            d={path}
            fill='none'
            className={SELECTED_EDGE_LINE}
            style={{ strokeWidth: outline.line }}
          />
          <path
            d={path}
            fill='none'
            stroke='var(--graph-canvas)'
            style={{ strokeWidth: outline.gap }}
          />
        </>
      )}
      {drawn && (
        <BaseEdge
          path={path}
          {...(markerEnd === undefined ? {} : { markerEnd })}
          style={{
            ...style,
            opacity: data.dimmed ? (data.dimOpacity ?? DIM_OPACITY) : 1,
            transition: 'opacity 150ms ease-out',
          }}
        />
      )}
      {label !== undefined && (
        <EdgeLabelRenderer>
          {/* The room laid out for the label only places it: the text sits in its middle, on a
            background as large as the text itself, so it covers no more of the graph than it must. */}
          <div
            className={cn(
              'pointer-events-none absolute flex items-center justify-center',
              'transition-opacity duration-150 ease-out motion-reduce:transition-none',
            )}
            {...(data.labelHidden === true ? { 'aria-hidden': true } : {})}
            style={{
              opacity:
                data.labelHidden === true ? 0 : data.dimmed ? (data.dimOpacity ?? DIM_OPACITY) : 1,
              // Moved by `translate` so `scale` keeps it in place: `ScreenLines` sets how the
              // labels follow the zoom (`--edge-label-zoom`), and `--edge-label-scale` makes them
              // larger than the room laid out for them.
              translate:
                data.labelShift === undefined
                  ? `${label.x}px ${label.y}px`
                  : `${label.x}px calc(${label.y}px + ${data.labelShift}px * ${LABEL_SCALE})`,
              scale: LABEL_SCALE,
              ...(data.labelZIndex === undefined ? {} : { zIndex: data.labelZIndex }),
              width: label.width,
              height: label.height,
            }}
          >
            <span
              className='shrink-0 rounded-sm bg-(--graph-canvas) px-0.5 text-center text-2xs whitespace-pre text-foreground'
              style={{ lineHeight: `${LABEL_LINE_HEIGHT}px`, color: data.color }}
            >
              {data.qr === true && <IconQrcode className='mr-0.5 inline size-3 align-[-2px]' />}
              {data.qr === false && (
                <IconDirectionSign className='mr-0.5 inline size-3 align-[-2px]' />
              )}
              {labelLines(data.text ?? '').join('\n')}
            </span>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};

export type InitialFlowNode = Node<Record<string, never>, 'initial'>;

/** The start dot, laid out by `layoutBoxes` with the id `INITIAL_ID`. */
export const InitialDot = () => (
  <div
    title='Start'
    className='rounded-full bg-foreground'
    style={{ width: INITIAL_SIZE, height: INITIAL_SIZE }}
  >
    <Handle type='source' position={Position.Bottom} className='opacity-0' />
  </div>
);

export type FinalFlowNode = Node<Record<string, never>, 'final'>;

/** An end ring, one under each node that ends the story, laid out by `layoutBoxes`. */
export const FinalDot = () => (
  <div
    title='Konec'
    className='flex items-center justify-center rounded-full border-2 border-foreground'
    style={{ width: FINAL_SIZE, height: FINAL_SIZE }}
  >
    <div className='size-2.5 rounded-full bg-foreground' />
    <Handle type='target' position={Position.Top} className='opacity-0' />
  </div>
);
