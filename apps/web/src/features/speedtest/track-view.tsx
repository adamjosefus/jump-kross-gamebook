import { IconZoomReset } from '@tabler/icons-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { czechPlural } from '@/lib/czech-plural';
import { cn } from '@/lib/utils';

import { compass } from './compass';
import type { Fix } from './location';
import { formatMbps, OUTCOME_LABEL, type Sample, SPEED_BANDS, speedColor } from './model';
import {
  drawDurationMs,
  type Fitted,
  fit,
  following,
  followScale,
  zoomLimits,
  gridLevels,
  POOR_ACCURACY_M,
  project,
  projectHere,
  scaleBar,
  segments,
} from './track';

const LINE_WIDTH = 7;
/** Diameter of a dead-spot dot: the same for a failed sample and for the dots between them. */
const DEAD_DOT = 5;
/** Dots along a stretch without signal: about one every `DOT_GAP` pixels. */
const DOT_GAP = 10;
/** The blue of the position dot in map apps. */
const HERE = '#2563eb';
/** Grid dots are about this far apart on screen; the step in meters is a round number. */
const GRID_PX = 48;
const FALLBACK_SIZE = { width: 360, height: 360 } as const;
/** One formatter for the time in every sample's tooltip; creating one per sample is slow. */
const TIME_FORMAT = new Intl.DateTimeFormat('cs-CZ', { timeStyle: 'medium' });

const useSize = (ref: React.RefObject<HTMLElement | null>) => {
  const [size, setSize] = React.useState<{ readonly width: number; readonly height: number }>(
    FALLBACK_SIZE,
  );
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      return undefined;
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined && entry.contentRect.width > 0 && entry.contentRect.height > 0) {
        setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
};

const panel =
  'rounded-2xl bg-background/60 shadow-lg ring-1 ring-foreground/10 backdrop-blur-md backdrop-saturate-150';

/**
 * The walk drawn as a line, like a robot vacuum's map, on a grid of thin lines instead of a map. A
 * stretch between two downloaded samples fades from the color of one speed to the other; a
 * stretch that reaches a failed download is a row of plain grey dots, the way a dead spot looks. A
 * step longer than `MAX_STEP_M` is not drawn, so the line breaks where the fix jumped. Where the
 * phone is now is a blue dot, as in map apps, in a pale outlined circle of the fix's accuracy;
 * without it (the measurement stopped), the newest sample is ringed.
 *
 * `fill` is the view while measuring: the drawing fills its parent, is centered on the person
 * and, with the phone's compass, turns so that the way the phone faces is up. `top` and `bottom`
 * float over it; the bottom panel also holds the compass button, the scale sits above it. Without `fill`,
 * a square shows the whole walk with north up.
 */
export const TrackView = ({
  samples,
  here,
  fill = false,
  top,
  bottom,
  headingDeg,
  className,
}: {
  readonly samples: readonly Sample[];
  /** Where the phone is now, while measuring. */
  readonly here?: Fix | undefined;
  readonly fill?: boolean;
  readonly top?: React.ReactNode;
  readonly bottom?: React.ReactNode;
  /** Overrides the phone's compass (Storybook). */
  readonly headingDeg?: number | undefined;
  readonly className?: string | undefined;
}) => {
  // Safe in `url(#…)`, whatever characters React puts in its ids.
  const id = React.useId().replaceAll(/[^\w-]/g, '');
  const box = React.useRef<HTMLDivElement>(null);
  const size = useSize(box);
  const compassHeading = React.useSyncExternalStore(compass.subscribe, compass.getHeading);
  const heading = headingDeg ?? compassHeading;
  const [followCompass, setFollowCompass] = React.useState(true);
  const rotation = fill && followCompass ? (heading ?? 0) : 0;
  const viewport = React.useMemo(
    () => ({ width: size.width, height: size.height, padding: fill ? 24 : 30 }),
    [size.width, size.height, fill],
  );
  const projected = React.useMemo(() => project(samples), [samples]);
  const herePlaced = React.useMemo(
    () => (here === undefined ? undefined : projectHere(samples, here)),
    [samples, here],
  );
  // Placed once with north up; the compass turns only the group around them (`rotate` below),
  // and following the person only shifts it (`offset`), so neither moves a point or rebuilds a
  // segment, gradient or dot.
  // The zoom eases to each new step, so the drawing grows or shrinks instead of jumping. A pinch
  // multiplies it, within `zoomLimits`; the eased part does not lag behind the fingers.
  const autoZoom = useEased(followScale(projected, viewport, herePlaced));
  // The accuracy circle grows and shrinks with the same ease instead of jumping to a new size.
  const accuracyM = useEased(Math.max(1, here?.accuracyM ?? 1));
  const limits = zoomLimits(viewport);
  const [pinch, setPinch] = React.useState(1);
  const zoom = Math.min(limits.max, Math.max(limits.min, autoZoom * pinch));
  const pinchBounds = React.useRef({ min: 0, max: Number.POSITIVE_INFINITY });
  React.useEffect(() => {
    pinchBounds.current = { min: limits.min / autoZoom, max: limits.max / autoZoom };
  }, [limits.min, limits.max, autoZoom]);
  const pinchBack = usePinchBack(setPinch);
  const cancelPinchBack = pinchBack.cancel;
  const onZoom = React.useCallback(
    (factor: number) => {
      cancelPinchBack();
      setPinch((current) =>
        Math.min(pinchBounds.current.max, Math.max(pinchBounds.current.min, current * factor)),
      );
    },
    [cancelPinchBack],
  );
  usePinch(box, fill, onZoom);
  // Following, the walk is placed at the zoom it last settled at, not at the live one: a pinch or
  // an eased step changes the zoom every frame, and rebuilding thousands of SVG elements each
  // time stutters on a phone. Until the zoom settles, the group around the walk scales it by the
  // difference. A new position moves the camera, not the points, so it does not rebuild it either.
  // Only the square view fits where the phone is into the drawing; following, a new position must
  // not even reach the memo, or the whole walk would render again about once a second.
  const settledZoom = useSettled(zoom, SETTLE_MS);
  const fitHere = fill ? undefined : herePlaced;
  const fitted = React.useMemo(
    () => (fill ? following(projected, settledZoom) : fit(projected, viewport, 0, fitHere)),
    [fill, projected, viewport, settledZoom, fitHere],
  );
  /** Pixels per meter on screen now; differs from `fitted.scale` only while the zoom moves. */
  const scale = fill ? zoom : fitted.scale;
  const stretch = scale / fitted.scale;
  const middle = { x: size.width / 2, y: size.height / 2 };
  // Where the middle of the screen is, in meters: it glides after the person, frame by frame,
  // together with the zoom, so the two never pull against each other. The glide writes the
  // transform straight into the DOM; rendering the view in every frame of a three-hour walk would
  // drain the battery.
  const target = fill ? (herePlaced ?? projected.at(-1)) : undefined;
  const shifted = React.useRef<SVGGElement>(null);
  const view = React.useRef({ scale, middle });
  const place = React.useCallback(
    (camera: { readonly x: number; readonly y: number } | undefined) => {
      const { scale: current, middle: center } = view.current;
      shifted.current?.setAttribute(
        'transform',
        camera === undefined
          ? 'translate(0 0)'
          : `translate(${center.x - camera.x * current} ${center.y - camera.y * current})`,
      );
    },
    [],
  );
  const camera = useCamera(
    target,
    here?.at ?? (samples.length === 0 ? undefined : Date.parse(samples.at(-1)?.startedAt ?? '')),
    place,
  );
  // After every render: the zoom or the size may have changed under a camera that stands still.
  React.useLayoutEffect(() => {
    view.current = { scale, middle };
    place(camera.current);
  });
  // The grid is cheap: it follows where the camera is heading. It reaches a whole diagonal past
  // the middle, far more than the camera glides between two renders.
  const gridCenter = target === undefined ? middle : { x: target.x * scale, y: target.y * scale };
  const bar = scaleBar(scale, 80);
  const empty = fitted.points.length === 0 && fitted.here === undefined && here === undefined;

  const drawing = (
    <svg
      width={size.width}
      height={size.height}
      viewBox={`0 0 ${size.width} ${size.height}`}
      className='absolute inset-0 size-full'
      role='img'
      aria-label={`Stopa měření, ${samples.length}\u00a0${czechPlural(samples.length, 'bod', 'body', 'bodů')}`}
    >
      <g transform={`rotate(${-rotation} ${middle.x} ${middle.y})`}>
        {/* Its transform is written by `place`, never by React. */}
        <g ref={shifted}>
          <Grid
            scale={scale}
            origin={{ x: fitted.origin.x * stretch, y: fitted.origin.y * stretch }}
            center={gridCenter}
            reach={Math.hypot(size.width, size.height)}
            id={id}
          />
          {!empty && (
            <g transform={stretch === 1 ? undefined : `scale(${stretch})`}>
              <Walk
                fitted={fitted}
                accuracyM={fill ? undefined : here?.accuracyM}
                ringLast={here === undefined}
                id={id}
              />
            </g>
          )}
        </g>
        {/* Following, the person stays in the middle while the drawing glides under them. */}
        {fill && here !== undefined && (
          <HereDot x={middle.x} y={middle.y} radius={accuracyM * scale} />
        )}
      </g>
      {empty && (
        <text
          x={middle.x}
          y={middle.y}
          textAnchor='middle'
          className='fill-muted-foreground text-sm'
        >
          {samples.length === 0
            ? fill
              ? 'Stopa se začne kreslit s\u00a0prvním měřením.'
              : 'Žádné měření.'
            : fill
              ? 'Zatím žádné měření nemá polohu.'
              : 'Žádné měření nemá polohu.'}
        </text>
      )}
    </svg>
  );

  if (!fill) {
    return (
      <figure className={cn('flex flex-col gap-2', className)}>
        <div
          ref={box}
          className='relative aspect-square w-full overflow-hidden rounded-xl bg-muted/40 ring-1 ring-foreground/10'
        >
          {drawing}
          {!empty && <ScaleBar meters={bar.meters} px={bar.px} className='absolute top-3 left-3' />}
        </div>
        <figcaption>
          <Legend />
        </figcaption>
      </figure>
    );
  }

  return (
    <div
      ref={box}
      // The page must not zoom or scroll under a pinch; the drawing zooms instead.
      className={cn('relative size-full touch-none overflow-hidden bg-muted/40', className)}
    >
      {drawing}
      <div className='pointer-events-none absolute inset-x-0 top-0 flex justify-center p-3 pt-[calc(var(--safe-area-inset-top)+0.75rem)]'>
        <div
          className={cn(
            panel,
            'pointer-events-auto flex w-full max-w-sm flex-col gap-1.5 px-3 py-2',
          )}
        >
          {top}
          <Legend className='text-[11px]' />
        </div>
      </div>
      <div className='pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-3 pb-[calc(var(--safe-area-inset-bottom)+0.75rem)]'>
        <div className='flex w-full max-w-sm flex-col items-start gap-2'>
          {!empty && (
            <ScaleBar
              meters={bar.meters}
              px={bar.px}
              className='ml-1 rounded-md bg-background/60 px-1.5 py-0.5 backdrop-blur-md'
            />
          )}
          <div className={cn(panel, 'pointer-events-auto flex w-full items-center gap-3 p-2')}>
            <CompassButton
              rotation={rotation}
              available={heading !== undefined}
              compassOn={followCompass}
              onToggle={() => setFollowCompass((current) => !current)}
            />
            {pinch !== 1 && (
              <Button
                variant='secondary'
                className='h-11 rounded-full px-3'
                onClick={() => pinchBack.start(pinch)}
              >
                <IconZoomReset />
                Výchozí pohled
              </Button>
            )}
            <div className='ml-auto flex items-center gap-2'>{bottom}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * The camera: `target` (meters on the plane), reached by a straight glide that lasts as long as
 * the time between the previous position and this one (`at`, epoch ms). It moves at the pace the
 * positions come in and arrives about when the next one does; a new one mid-way turns it from
 * where it is. Animated frame by frame, not by a CSS transition, so it moves in step with the
 * eased zoom. With reduced motion it jumps.
 *
 * Each frame goes to `place` and to the returned ref, not into React state, so the glide renders
 * nothing. A target with the same coordinates (a new sample where the phone stands) does not
 * restart the glide.
 */
const useCamera = (
  target: { readonly x: number; readonly y: number } | undefined,
  at: number | undefined,
  place: (camera: { readonly x: number; readonly y: number } | undefined) => void,
): React.RefObject<{ readonly x: number; readonly y: number } | undefined> => {
  const shown = React.useRef(target);
  const previousAt = React.useRef(at);
  const targetX = target?.x;
  const targetY = target?.y;
  React.useEffect(() => {
    if (targetX === undefined || targetY === undefined) {
      shown.current = undefined;
      place(undefined);
      return undefined;
    }

    const from = shown.current ?? { x: targetX, y: targetY };
    const since =
      at === undefined || previousAt.current === undefined ? undefined : at - previousAt.current;
    previousAt.current = at;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration =
      reduced || (from.x === targetX && from.y === targetY)
        ? 0
        : since === undefined || since <= 0
          ? 1000
          : Math.min(15_000, Math.max(200, since));
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = duration === 0 ? 1 : Math.min(1, (now - start) / duration);
      shown.current = {
        x: from.x + (targetX - from.x) * progress,
        y: from.y + (targetY - from.y) * progress,
      };
      place(shown.current);
      if (progress < 1) {
        frame = requestAnimationFrame(step);
      }
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [targetX, targetY, at, place]);
  return shown;
};

/** How long the zoom must hold before the walk is placed at it again. */
const SETTLE_MS = 150;

/** `value` once it has stopped changing for `delayMs`. */
const useSettled = (value: number, delayMs: number): number => {
  const [settled, setSettled] = React.useState(value);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
};

/**
 * Calls `onZoom` with the factor a two-finger pinch on `ref` spread or squeezed by since the last
 * move (above 1 zooms in). A wheel or a trackpad pinch (a wheel with Ctrl) zooms too, for a
 * computer.
 */
const usePinch = (
  ref: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  onZoom: (factor: number) => void,
) => {
  React.useEffect(() => {
    const element = ref.current;
    if (element === null || !enabled) {
      return undefined;
    }

    const pointers = new Map<number, { readonly x: number; readonly y: number }>();
    const spread = () => {
      const [first, second] = [...pointers.values()];
      return first === undefined || second === undefined
        ? undefined
        : Math.hypot(first.x - second.x, first.y - second.y);
    };

    let last: number | undefined;
    const down = (event: PointerEvent) => {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      last = spread();
    };

    const move = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) {
        return;
      }

      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const now = spread();
      if (now !== undefined && last !== undefined && last > 0) {
        onZoom(now / last);
      }

      last = now;
    };

    const up = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      last = spread();
    };

    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      onZoom(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)));
    };

    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
      element.removeEventListener('wheel', wheel);
    };
  }, [ref, enabled, onZoom]);
};

/** How long a change of zoom (or of the accuracy circle) takes. */
const ZOOM_MS = 700;

/** The same ease as the zoom steps: from equal ratios over `ZOOM_MS`, ending slowly. */
const easeZoom = (from: number, to: number, progress: number) =>
  from * (to / from) ** (1 - (1 - progress) ** 3);

/**
 * Eases a pinched zoom back to the automatic one (a factor of 1). One easing at a time: a new
 * one, a pinch (`cancel`) or leaving the page stops the running one, so it never fights the
 * fingers.
 */
const usePinchBack = (set: (value: number) => void) => {
  const frame = React.useRef(0);
  const cancel = React.useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }, []);
  React.useEffect(() => cancel, [cancel]);
  const start = React.useCallback(
    (from: number) => {
      cancel();
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const startedAt = performance.now();
      const step = (now: number) => {
        const progress = reduced ? 1 : Math.min(1, (now - startedAt) / ZOOM_MS);
        // Exactly 1 at the end, so the reset button goes away.
        set(progress < 1 ? easeZoom(from, 1, progress) : 1);
        frame.current = progress < 1 ? requestAnimationFrame(step) : 0;
      };

      frame.current = requestAnimationFrame(step);
    },
    [cancel, set],
  );
  return { start, cancel };
};

/**
 * `target`, eased: when it changes, the value moves there over `ZOOM_MS` with an ease-out, in
 * equal ratios rather than equal steps, so zooming 4× feels as even as zooming 2×. With reduced
 * motion it jumps.
 */
const useEased = (target: number): number => {
  const [value, setValue] = React.useState(target);
  const latest = React.useRef(target);
  React.useEffect(() => {
    latest.current = value;
  }, [value]);
  React.useEffect(() => {
    const from = latest.current;
    if (from === target) {
      return undefined;
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = reduced ? 1 : Math.min(1, (now - start) / ZOOM_MS);
      setValue(easeZoom(from, target, progress));
      if (progress < 1) {
        frame = requestAnimationFrame(step);
      }
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
};

/** Where the phone is: a blue dot, as in map apps, in a pale outlined circle of its accuracy. */
const HereDot = ({
  x,
  y,
  radius,
}: {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}) => (
  <g transform={`translate(${x} ${y})`}>
    <circle
      r={Math.min(radius, 400)}
      fill={HERE}
      fillOpacity={0.12}
      stroke={HERE}
      strokeOpacity={0.3}
      strokeWidth={1}
    />
    <circle r={6.5} fill={HERE} strokeWidth={2.5} className='stroke-background' />
  </g>
);

/** A needle that always points north; a tap switches between the compass and north up. */
const CompassButton = ({
  rotation,
  available,
  compassOn,
  onToggle,
}: {
  readonly rotation: number;
  readonly available: boolean;
  readonly compassOn: boolean;
  readonly onToggle: () => void;
}) => (
  <Button
    variant='secondary'
    size='icon'
    className='size-11 shrink-0 rounded-full'
    disabled={!available}
    onClick={onToggle}
    aria-label={compassOn ? 'Otočit severem nahoru' : 'Otáčet podle kompasu'}
    title={
      available
        ? compassOn
          ? 'Stopa se otáčí podle kompasu'
          : 'Sever je nahoře'
        : 'Telefon nemá kompas'
    }
  >
    <svg
      viewBox='-12 -12 24 24'
      className='size-7'
      style={{ transform: `rotate(${-rotation}deg)` }}
    >
      <path d='M0 -10 L4 0 L-4 0 Z' fill='#dc2626' />
      <path
        d='M0 10 L4 0 L-4 0 Z'
        className={compassOn ? 'fill-foreground' : 'fill-muted-foreground'}
      />
    </svg>
  </Button>
);

const ScaleBar = ({
  meters,
  px,
  className,
}: {
  readonly meters: number;
  readonly px: number;
  readonly className?: string;
}) => (
  <div
    className={cn('flex items-center gap-1.5 text-xs whitespace-nowrap text-foreground', className)}
  >
    <span
      className='h-1.5 border-x-2 border-b-2 border-foreground'
      style={{ width: `${px}px` }}
      aria-hidden
    />
    {meters >= 1000 ? `${meters / 1000}\u00a0km` : `${meters}\u00a0m`}
  </div>
);

const Legend = ({ className }: { readonly className?: string }) => (
  <div
    className={cn(
      'flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground',
      className,
    )}
  >
    {SPEED_BANDS.map((band) => (
      <span key={band.label} className='inline-flex items-center gap-1'>
        <span className='size-2 rounded-full' style={{ backgroundColor: band.color }} />
        {band.label}
      </span>
    ))}
    <span>Mb/s</span>
    <span className='inline-flex items-center gap-1'>
      <span className='inline-flex gap-0.5' aria-hidden>
        {[0, 1, 2].map((dot) => (
          <span key={dot} className='size-1.5 rounded-full bg-muted-foreground' />
        ))}
      </span>
      bez signálu
    </span>
  </div>
);

/**
 * Thin lines on a grid tied to the ground: they move and turn with the walk, so the eye has
 * something to hold on to where there is no line yet. Two levels (`gridLevels`): while zooming,
 * the lines between the coarse ones fade in or out instead of the spacing jumping.
 */
const Grid = ({
  scale,
  origin,
  center,
  reach,
  id,
}: {
  /** Pixels per meter on screen. */
  readonly scale: number;
  /** Where the plane's origin lands; the lines are aligned to it. */
  readonly origin: { readonly x: number; readonly y: number };
  /** The middle of the viewport, in the drawing's coordinates. */
  readonly center: { readonly x: number; readonly y: number };
  /** Half the side of the square to cover: the viewport's diagonal covers it at any angle. */
  readonly reach: number;
  readonly id: string;
}) => {
  const { finePx, coarsePx, fineOpacity } = gridLevels(scale, GRID_PX);
  return (
    <>
      <defs>
        <pattern
          id={`${id}-grid`}
          patternUnits='userSpaceOnUse'
          width={coarsePx}
          height={coarsePx}
          x={origin.x}
          y={origin.y}
        >
          {/* Half a pixel in, so the 1px line is not cut in half by the tile's edge. */}
          <path
            d={`M ${coarsePx} 0.5 H 0.5 V ${coarsePx}`}
            fill='none'
            strokeWidth={1}
            className='stroke-foreground/10'
          />
          {/* The finer lines, halfway between the coarse ones. */}
          <path
            d={`M ${finePx + 0.5} 0 V ${coarsePx} M 0 ${finePx + 0.5} H ${coarsePx}`}
            fill='none'
            strokeWidth={1}
            strokeOpacity={fineOpacity}
            className='stroke-foreground/10'
          />
        </pattern>
      </defs>
      <rect
        x={center.x - reach}
        y={center.y - reach}
        width={reach * 2}
        height={reach * 2}
        fill={`url(#${id}-grid)`}
      />
    </>
  );
};

/** Evenly spaced dots strictly between the two ends of a dead stretch; the ends are samples. */
const deadDots = (
  from: { readonly x: number; readonly y: number },
  to: { readonly x: number; readonly y: number },
) => {
  const count = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / DOT_GAP));
  return Array.from({ length: count - 1 }, (_, index) => {
    const share = (index + 1) / count;
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, share };
  });
};

/**
 * The walk itself: the segments, the samples and where the phone is, placed with north up. Kept
 * apart and memoized so that turning the drawing by the compass does not render it again: after
 * an hour of measuring it is thousands of SVG elements.
 *
 * What was already there when the drawing appeared is drawn at once. A stretch that comes later
 * draws itself from the previous sample to the new one over about the time between samples
 * (`drawDurationMs`), so the line grows at walking pace instead of jumping; a dead stretch
 * fills dot by dot. The samples themselves pop in.
 */
const Walk = React.memo(function Walk({
  fitted,
  accuracyM,
  ringLast,
  id,
}: {
  readonly fitted: Fitted;
  /** The accuracy of where the phone is now; undefined when it is not known. */
  readonly accuracyM: number | undefined;
  /** Rings the newest sample, when there is no position to show. */
  readonly ringLast: boolean;
  readonly id: string;
}) {
  // Every sample seen, with the draw time of those that came after the drawing appeared (those
  // already there have none and are drawn at once). The time is fixed when the sample comes: a
  // later change of the average must not restart or rewind a stretch that is already drawn.
  const [born, setBorn] = React.useState<ReadonlyMap<string, number | undefined>>(
    () => new Map(fitted.points.map((point) => [point.sample.id, undefined])),
  );
  const unseen = fitted.points.filter((point) => !born.has(point.sample.id));
  if (unseen.length > 0) {
    // Derived state: React renders again at once, before anything is shown.
    const duration = drawDurationMs(fitted.points.map((point) => point.sample));
    setBorn(new Map([...born, ...unseen.map((point) => [point.sample.id, duration] as const)]));
  }

  const last = fitted.points.at(-1);
  const drawn = segments(fitted.points, fitted.scale).map((segment) => ({
    ...segment,
    key: `${id}-${segment.from.sample.id}`,
    drawMs: born.get(segment.to.sample.id),
  }));
  // When the line reaches each downloaded sample: at once where a stretch starts or is already
  // drawn, at the end of the drawing where a new stretch arrives; never where no line touches it.
  const coveredAt = new Map<string, number>();
  for (const segment of drawn.filter((each) => each.signal)) {
    const reach = [
      [segment.from.sample.id, 0],
      [segment.to.sample.id, segment.drawMs ?? 0],
    ] as const;
    for (const [sampleId, at] of reach) {
      coveredAt.set(sampleId, Math.min(at, coveredAt.get(sampleId) ?? at));
    }
  }

  return (
    <>
      <defs>
        {drawn
          .filter((segment) => segment.signal)
          .map((segment) => (
            // In user space, so the gradient turns with the group around it.
            <linearGradient
              key={segment.key}
              id={segment.key}
              gradientUnits='userSpaceOnUse'
              x1={segment.from.x}
              y1={segment.from.y}
              x2={segment.to.x}
              y2={segment.to.y}
            >
              <stop offset='0' stopColor={speedColor(segment.from.sample.mbps ?? 0)} />
              <stop offset='1' stopColor={speedColor(segment.to.sample.mbps ?? 0)} />
            </linearGradient>
          ))}
      </defs>
      {drawn.map((segment) =>
        segment.signal ? (
          <line
            key={segment.key}
            x1={segment.from.x}
            y1={segment.from.y}
            x2={segment.to.x}
            y2={segment.to.y}
            stroke={`url(#${segment.key})`}
            strokeWidth={LINE_WIDTH}
            strokeLinecap='round'
            // Keeps the width while the group around stretches the walk during a zoom.
            vectorEffect='non-scaling-stroke'
            {...(segment.drawMs === undefined
              ? {}
              : {
                  pathLength: 1,
                  className: 'track-draw',
                  style: { animationDuration: `${segment.drawMs}ms` },
                })}
          />
        ) : (
          <g key={segment.key} className='fill-muted-foreground'>
            {deadDots(segment.from, segment.to).map((dot) => (
              <circle
                key={dot.share}
                cx={dot.x}
                cy={dot.y}
                r={DEAD_DOT / 2}
                {...(segment.drawMs === undefined
                  ? {}
                  : {
                      className: 'pop-in',
                      style: { animationDelay: `${dot.share * segment.drawMs}ms` },
                    })}
              />
            ))}
          </g>
        ),
      )}
      {fitted.points.map((point) => {
        const faint = (point.sample.position?.accuracyM ?? 0) > POOR_ACCURACY_M;
        const ok = point.sample.outcome === 'ok';
        const fresh = born.get(point.sample.id) !== undefined;
        const covered = coveredAt.get(point.sample.id);
        return (
          <circle
            key={point.sample.id}
            cx={point.x}
            cy={point.y}
            // A downloaded sample is a dark dot until the line covers it, then a hole in the line;
            // a failed one is a grey dot, like the ones between.
            r={DEAD_DOT / 2}
            className={cn(
              !ok
                ? 'fill-muted-foreground'
                : covered === undefined
                  ? 'fill-foreground'
                  : covered === 0
                    ? 'fill-background'
                    : 'track-hole',
              fresh && 'pop-in',
            )}
            style={
              ok && covered !== undefined && covered > 0
                ? { animationDelay: fresh ? `0ms, ${covered}ms` : `${covered}ms` }
                : undefined
            }
            opacity={faint ? 0.4 : 1}
          >
            <title>
              {`${TIME_FORMAT.format(new Date(point.sample.startedAt))} – ${
                ok ? formatMbps(point.sample.mbps) : OUTCOME_LABEL[point.sample.outcome]
              }`}
            </title>
          </circle>
        );
      })}
      {fitted.here !== undefined && accuracyM !== undefined ? (
        <HereDot x={fitted.here.x} y={fitted.here.y} radius={accuracyM * fitted.scale} />
      ) : (
        ringLast &&
        last !== undefined && (
          <circle
            cx={last.x}
            cy={last.y}
            r={10}
            fill='none'
            strokeWidth={2}
            className='stroke-foreground'
          />
        )
      )}
    </>
  );
});
