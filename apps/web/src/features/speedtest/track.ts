import type { Sample } from './model';

/** A sample placed on the drawing, in meters east (`x`) and south (`y`) of the first fix. */
export interface TrackPoint {
  readonly x: number;
  readonly y: number;
  readonly sample: Sample;
}

const EARTH_RADIUS_M = 6_371_000;

interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

/** Meters east (`x`) and south (`y`) of `origin`. */
const toPlane = (origin: LatLon, position: LatLon) => {
  const radians = Math.PI / 180;
  return {
    x: (position.lon - origin.lon) * radians * EARTH_RADIUS_M * Math.cos(origin.lat * radians),
    y: (origin.lat - position.lat) * radians * EARTH_RADIUS_M,
  };
};

const originOf = (samples: readonly Sample[]) =>
  samples.find((sample) => sample.position !== null)?.position ?? undefined;

/**
 * Places the samples that have a position on a flat plane around the first of them. An
 * equirectangular projection is exact enough for the few kilometers one walks: the error grows
 * with the square of the distance and stays under a meter there. North is up, so `y` grows south.
 */
export const project = (samples: readonly Sample[]): readonly TrackPoint[] => {
  const origin = originOf(samples);
  if (origin === undefined) {
    return [];
  }

  return samples.flatMap((sample) =>
    sample.position === null ? [] : [{ ...toPlane(origin, sample.position), sample }],
  );
};

/** Where the phone is now, on the same plane as `project` puts the samples. */
export const projectHere = (
  samples: readonly Sample[],
  here: LatLon,
): { readonly x: number; readonly y: number } => toPlane(originOf(samples) ?? here, here);

export interface Viewport {
  readonly width: number;
  readonly height: number;
  readonly padding: number;
}

export interface Fitted {
  readonly points: readonly { readonly x: number; readonly y: number; readonly sample: Sample }[];
  /** Where the phone is now, when it was given. */
  readonly here: { readonly x: number; readonly y: number } | undefined;
  /** Pixels per meter. */
  readonly scale: number;
  /** Where the plane's origin (the first fix) lands; the grid is aligned to it. */
  readonly origin: { readonly x: number; readonly y: number };
  /** Where north points on the drawing, as a unit vector in screen coordinates. */
  readonly north: { readonly x: number; readonly y: number };
}

/** Where north points on a drawing turned so `headingDeg` is up, as a unit vector on screen. */
export const northVector = (headingDeg: number): { readonly x: number; readonly y: number } => {
  const radians = (headingDeg * Math.PI) / 180;
  return { x: -Math.sin(radians), y: -Math.cos(radians) };
};

/**
 * Fits the whole walk into the viewport and turns it so that `headingDeg` (the direction the phone
 * faces, clockwise from north) points up; 0 keeps north up.
 *
 * The walk is fitted into the circle as wide as the viewport, around the middle of its bounding
 * box, so the scale and the center do not depend on `headingDeg`: however the drawing turns, it
 * never leaves the viewport and the zoom does not change. The view can therefore place the points
 * once with north up and turn the finished drawing around the middle of the viewport. As the walk
 * grows, the drawing zooms out by itself to keep all of it across the full width. A walk
 * that fits in `minRadiusM` is drawn at the scale of that radius, so the first steps do not fill
 * the whole screen. Where the phone is now (`here`) counts as part of the walk.
 */
export const fit = (
  points: readonly TrackPoint[],
  viewport: Viewport,
  headingDeg = 0,
  here?: { readonly x: number; readonly y: number },
  minRadiusM = 20,
): Fitted => {
  const radians = (headingDeg * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const north = northVector(headingDeg);
  const all = here === undefined ? points : [...points, here];
  if (all.length === 0) {
    return { points: [], here: undefined, scale: 1, north, origin: { x: 0, y: 0 } };
  }

  const xs = all.map((point) => point.x);
  const ys = all.map((point) => point.y);
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const radius = Math.max(
    minRadiusM,
    ...all.map((point) => Math.hypot(point.x - centerX, point.y - centerY)),
  );
  const scale =
    Math.min(viewport.width / 2 - viewport.padding, viewport.height / 2 - viewport.padding) /
    radius;
  const place = (point: { readonly x: number; readonly y: number }) => {
    // East and north of the center, turned so the heading points up.
    const east = point.x - centerX;
    const northward = centerY - point.y;
    const right = east * cos - northward * sin;
    const up = east * sin + northward * cos;
    return { x: viewport.width / 2 + right * scale, y: viewport.height / 2 - up * scale };
  };

  return {
    scale,
    north,
    origin: place({ x: 0, y: 0 }),
    here: here === undefined ? undefined : place(here),
    points: points.map((point) => ({ ...place(point), sample: point.sample })),
  };
};

/**
 * The radii the following view zooms between, in meters. Steps rather than a smooth zoom: the
 * zoom changes only now and then, so between two steps the drawing can glide after the person
 * without any point moving.
 */
export const ZOOM_RADII_M = [40, 60, 100, 150, 250, 400] as const;

export interface Following extends Fitted {
  /**
   * The shift that puts the target (where the phone is, or the newest sample) in the middle of
   * the viewport. Points are placed around the plane's origin and never move between zoom steps;
   * only this shift changes, so the view can animate it.
   */
  readonly offset: { readonly x: number; readonly y: number };
}

/**
 * The zoom (pixels per meter) of the following view: the smallest of `ZOOM_RADII_M` that holds
 * the whole walk around where the phone is (`here`, or the newest sample without it).
 */
export const followScale = (
  points: readonly TrackPoint[],
  viewport: Viewport,
  here?: { readonly x: number; readonly y: number },
): number => {
  const target = here ?? points.at(-1);
  const farthest =
    target === undefined
      ? 0
      : Math.max(0, ...points.map((point) => Math.hypot(point.x - target.x, point.y - target.y)));
  const radius = ZOOM_RADII_M.find((step) => step >= farthest) ?? ZOOM_RADII_M[5];
  return (
    Math.min(viewport.width / 2 - viewport.padding, viewport.height / 2 - viewport.padding) / radius
  );
};

/**
 * Places the walk for the view that follows the person: north up, the plane's origin at (0, 0),
 * at `scale` (by default `followScale`; the view passes the zoom it is easing towards it). Beyond
 * the widest step the oldest parts leave the view. Undefined while there is nothing to center on.
 */
export const following = (
  points: readonly TrackPoint[],
  viewport: Viewport,
  here?: { readonly x: number; readonly y: number },
  scale = followScale(points, viewport, here),
): Following | undefined => {
  const target = here ?? points.at(-1);
  if (target === undefined) {
    return undefined;
  }

  const place = (point: { readonly x: number; readonly y: number }) => ({
    x: point.x * scale,
    y: point.y * scale,
  });
  return {
    scale,
    north: { x: 0, y: -1 },
    origin: { x: 0, y: 0 },
    here: here === undefined ? undefined : place(here),
    points: points.map((point) => ({ ...place(point), sample: point.sample })),
    offset: {
      x: viewport.width / 2 - target.x * scale,
      y: viewport.height / 2 - target.y * scale,
    },
  };
};

/** The closest a pinch zooms in: this many meters from the middle to the edge. */
export const MIN_VIEW_RADIUS_M = 20;
/** The farthest a pinch zooms out. */
export const MAX_VIEW_RADIUS_M = 3000;

/** The zooms (pixels per meter) a pinch may reach in `viewport`. */
export const zoomLimits = (viewport: Viewport): { readonly min: number; readonly max: number } => {
  const reach = Math.min(
    viewport.width / 2 - viewport.padding,
    viewport.height / 2 - viewport.padding,
  );
  return { min: reach / MAX_VIEW_RADIUS_M, max: reach / MIN_VIEW_RADIUS_M };
};

/** A round length for the scale bar, at most `maxPx` long: 1, 2 or 5 times a power of ten. */
export const scaleBar = (
  scale: number,
  maxPx: number,
): { readonly meters: number; readonly px: number } => {
  const maxMeters = maxPx / scale;
  const power = 10 ** Math.floor(Math.log10(maxMeters));
  const meters =
    [5, 2, 1].map((step) => step * power).find((length) => length <= maxMeters) ?? power;
  return { meters, px: meters * scale };
};

/** Speed bands of the drawing, slowest first; plain colors, readable on both themes. */
export const SPEED_BANDS = [
  { below: 1, label: '< 1', color: '#ef4444' },
  { below: 5, label: '1–5', color: '#f97316' },
  { below: 20, label: '5–20', color: '#eab308' },
  { below: Number.POSITIVE_INFINITY, label: '> 20', color: '#22c55e' },
] as const;

export const speedColor = (mbps: number): string =>
  (SPEED_BANDS.find((band) => mbps < band.below) ?? SPEED_BANDS[3]).color;

/** A fix less precise than this is drawn faint. */
export const POOR_ACCURACY_M = 50;

/**
 * The longest step between two samples still joined by a line. At one sample every 5 seconds it
 * is over 40 km/h; a longer jump is a lost fix or a ride, and a straight line would make up a road
 * that was never measured.
 */
export const MAX_STEP_M = 60;

export interface Segment<P> {
  readonly from: P;
  readonly to: P;
  /** Both ends downloaded: a colored line; otherwise a dotted dead stretch. */
  readonly signal: boolean;
}

/**
 * The stretches between neighbouring samples that are drawn, in pixels (`scale` pixels per meter);
 * a step longer than `MAX_STEP_M` is left out, so the line breaks there.
 */
export const segments = <
  P extends { readonly x: number; readonly y: number; readonly sample: Sample },
>(
  points: readonly P[],
  scale: number,
): readonly Segment<P>[] =>
  points.slice(1).flatMap((to, index) => {
    const from = points[index];
    return from === undefined || Math.hypot(to.x - from.x, to.y - from.y) / scale > MAX_STEP_M
      ? []
      : [{ from, to, signal: from.sample.outcome === 'ok' && to.sample.outcome === 'ok' }];
  });

/** How long a new stretch takes to draw when nothing says otherwise: the pause between downloads. */
export const DEFAULT_DRAW_MS = 5000;

/**
 * How long a new stretch of line takes to draw: the average time between the newest samples, so
 * the line reaches each sample about when the next one comes and the drawing never stands still
 * or jumps. Clamped, so a long pause (a reload, a tunnel) does not stretch it out.
 */
export const drawDurationMs = (samples: readonly Sample[], window = 10): number => {
  const recent = samples.slice(-(window + 1)).map((sample) => Date.parse(sample.startedAt));
  if (recent.length < 2) {
    return DEFAULT_DRAW_MS;
  }

  const first = recent[0] ?? 0;
  const last = recent.at(-1) ?? first;
  return Math.min(10_000, Math.max(300, (last - first) / (recent.length - 1)));
};
