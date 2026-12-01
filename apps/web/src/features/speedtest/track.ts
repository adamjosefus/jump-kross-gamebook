import type { Sample } from './model';

/** A sample placed on the drawing, in meters east (`x`) and south (`y`) of the first fix. */
export interface TrackPoint {
  readonly x: number;
  readonly y: number;
  readonly sample: Sample;
}

const EARTH_RADIUS_M = 6_371_000;

/**
 * Places the samples that have a position on a flat plane around the first of them. An
 * equirectangular projection is exact enough for the few kilometers one walks: the error grows
 * with the square of the distance and stays under a meter there. North is up, so `y` grows south.
 */
export const project = (samples: readonly Sample[]): readonly TrackPoint[] => {
  const located = samples.filter((sample) => sample.position !== null);
  const origin = located[0]?.position;
  if (origin === undefined || origin === null) {
    return [];
  }

  const radians = Math.PI / 180;
  const cosLat = Math.cos(origin.lat * radians);
  return located.map((sample) => {
    const position = sample.position ?? origin;
    return {
      x: (position.lon - origin.lon) * radians * EARTH_RADIUS_M * cosLat,
      y: (origin.lat - position.lat) * radians * EARTH_RADIUS_M,
      sample,
    };
  });
};

export interface Viewport {
  readonly width: number;
  readonly height: number;
  readonly padding: number;
}

export interface Fitted {
  readonly points: readonly { readonly x: number; readonly y: number; readonly sample: Sample }[];
  /** Pixels per meter. */
  readonly scale: number;
}

/**
 * Fits the points into the viewport with the same scale on both axes, centred. A track shorter than
 * `minSpanM` is drawn at the scale of that span, so the first steps do not fill the whole screen.
 */
export const fit = (points: readonly TrackPoint[], viewport: Viewport, minSpanM = 40): Fitted => {
  if (points.length === 0) {
    return { points: [], scale: 1 };
  }

  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX, minSpanM);
  const spanY = Math.max(maxY - minY, minSpanM);
  const innerWidth = viewport.width - 2 * viewport.padding;
  const innerHeight = viewport.height - 2 * viewport.padding;
  const scale = Math.min(innerWidth / spanX, innerHeight / spanY);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  return {
    scale,
    points: points.map((point) => ({
      x: viewport.width / 2 + (point.x - centerX) * scale,
      y: viewport.height / 2 + (point.y - centerY) * scale,
      sample: point.sample,
    })),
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
