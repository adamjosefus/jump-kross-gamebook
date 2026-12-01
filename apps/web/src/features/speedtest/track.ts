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
  /** Where north points on the drawing, as a unit vector in screen coordinates. */
  readonly north: { readonly x: number; readonly y: number };
}

/**
 * Fits the whole walk into the viewport and turns it so that `headingDeg` (the direction the phone
 * faces, clockwise from north) points up; 0 keeps north up.
 *
 * The walk is fitted into the circle as wide as the viewport, around the middle of its bounding
 * box: however the drawing turns, it never leaves the viewport and the zoom does not change, and as
 * the walk grows the drawing zooms out by itself to keep all of it across the full width. A walk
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
  const north = { x: -sin, y: -cos };
  const all = here === undefined ? points : [...points, here];
  if (all.length === 0) {
    return { points: [], here: undefined, scale: 1, north };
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
    here: here === undefined ? undefined : place(here),
    points: points.map((point) => ({ ...place(point), sample: point.sample })),
  };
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
