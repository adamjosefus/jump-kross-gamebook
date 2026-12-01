import { describe, expect, it } from 'vitest';

import { freshFix, MAX_FIX_AGE_MS } from '@/features/speedtest/location';
import {
  CSV_HEADER,
  czechPlural,
  exportFileName,
  mailtoHref,
  megabitsPerSecond,
  MIN_TRANSFER_MS,
  type Sample,
  speedColor,
  speedRating,
  summary,
  toCsv,
  toGeoJson,
  transferMbps,
} from '@/features/speedtest/model';
import { downloadTimings } from '@/features/speedtest/probe';
import {
  DEFAULT_DRAW_MS,
  drawDurationMs,
  fit,
  following,
  followScale,
  gridLevels,
  MAX_STEP_M,
  MAX_VIEW_RADIUS_M,
  MIN_VIEW_RADIUS_M,
  project,
  projectHere,
  scaleBar,
  segments,
  ZOOM_RADII_M,
  zoomLimits,
} from '@/features/speedtest/track';

const sample = (index: number, overrides: Partial<Sample> = {}): Sample => ({
  id: `s${index}`,
  sessionId: 'session',
  startedAt: new Date(Date.UTC(2026, 11, 1, 10, 0, index * 5)).toISOString(),
  position: { lat: 50 + index * 0.0001, lon: 14 + index * 0.0001, accuracyM: 8, ageMs: 500 },
  outcome: 'ok',
  httpStatus: 200,
  bytes: 262_144,
  ttfbMs: 120,
  durationMs: 1000,
  mbps: megabitsPerSecond(262_144, 1000),
  ...overrides,
});

const failed = (index: number): Sample => {
  const {
    httpStatus: _status,
    bytes: _bytes,
    ttfbMs: _ttfb,
    durationMs: _duration,
    mbps: _mbps,
    ...rest
  } = sample(index);
  return { ...rest, outcome: 'timeout' };
};

describe('megabitsPerSecond', () => {
  it('counts megabits per second', () => {
    expect(megabitsPerSecond(262_144, 1000)).toBeCloseTo(2.097, 3);
    expect(megabitsPerSecond(1_000_000, 0)).toBe(0);
    expect(megabitsPerSecond(1_000_000, -5)).toBe(0);
  });
});

describe('transferMbps', () => {
  it('times the body only, without the wait for the headers', () => {
    // 50 Mb/s LTE with an 80 ms round trip: 256 kB of body take about 42 ms.
    const bodyMs = (262_144 * 8) / 50_000;
    expect(transferMbps(262_144, bodyMs)).toBeCloseTo(50, 5);
    // Timed from the request, the same download would read as about 17 Mb/s.
    expect(megabitsPerSecond(262_144, 80 + bodyMs)).toBeLessThan(18);
  });

  it('stays finite when the body arrives with the headers', () => {
    expect(transferMbps(262_144, 0)).toBe(megabitsPerSecond(262_144, MIN_TRANSFER_MS));
    expect(transferMbps(262_144, -10)).toBe(megabitsPerSecond(262_144, MIN_TRANSFER_MS));
  });
});

describe('freshFix', () => {
  it('drops a fix the watch has not renewed for too long', () => {
    const fix = { lat: 50, lon: 14, accuracyM: 5, at: 1_000_000 };
    expect(freshFix(fix, fix.at + MAX_FIX_AGE_MS)).toBe(fix);
    expect(freshFix(fix, fix.at + MAX_FIX_AGE_MS + 1)).toBeUndefined();
    expect(freshFix(undefined, fix.at)).toBeUndefined();
  });
});

describe('downloadTimings', () => {
  const measured = { ttfbMs: 300, durationMs: 310 };

  it('takes the network times, which a busy main thread does not shift', () => {
    const entry = { startTime: 1000, requestStart: 1010, responseStart: 1090, responseEnd: 1195 };
    expect(downloadTimings(entry, measured)).toEqual({
      ttfbMs: 80,
      durationMs: 195,
      transferMs: 105,
    });
  });

  it('leaves the connection set-up out of the transfer', () => {
    // A new connection after a cell handover: 200 ms of DNS, TCP and TLS before the request.
    const entry = { startTime: 1000, requestStart: 1200, responseStart: 1280, responseEnd: 1322 };
    const timings = downloadTimings(entry, measured);
    expect(timings.transferMs).toBe(42);
    expect(transferMbps(262_144, timings.transferMs)).toBeCloseTo(49.9, 1);
  });

  it('falls back to the measured times without usable network times', () => {
    const fallback = { ...measured, transferMs: 10 };
    expect(downloadTimings(undefined, measured)).toEqual(fallback);
    const hidden = { startTime: 1000, requestStart: 0, responseStart: 0, responseEnd: 1195 };
    expect(downloadTimings(hidden, measured)).toEqual(fallback);
  });
});

describe('czechPlural', () => {
  it('picks the form by the count', () => {
    const form = (count: number) => czechPlural(count, 'bod', 'body', 'bodů');
    expect([0, 1, 2, 4, 5, 22].map(form)).toEqual(['bodů', 'bod', 'body', 'body', 'bodů', 'bodů']);
  });
});

describe('summary', () => {
  it('takes speeds of successful samples only and counts the failed ones', () => {
    const result = summary([
      sample(0, { mbps: 1 }),
      failed(1),
      sample(2, { mbps: 3 }),
      sample(3, { mbps: 10 }),
    ]);
    expect(result).toEqual({ count: 4, failed: 1, medianMbps: 3, minMbps: 1, maxMbps: 10 });
    expect(summary([]).medianMbps).toBeUndefined();
  });
});

describe('toCsv', () => {
  it('writes a header and empty fields for what a failed sample or a missing fix lacks', () => {
    const lines = toCsv([sample(0), failed(1), sample(2, { position: null })])
      .trimEnd()
      .split('\n');
    expect(lines[0]).toBe(CSV_HEADER);
    expect(lines[1]).toBe(
      '2026-12-01T10:00:00.000Z,50,14,8,500,ok,🟠 pomalé,2.097,120,1000,262144,200,,',
    );
    expect(lines[2]).toBe(
      '2026-12-01T10:00:05.000Z,50.0001,14.0001,8,500,timeout,⚫ bez signálu,,,,,,,',
    );
    expect(lines[3]?.startsWith('2026-12-01T10:00:10.000Z,,,,,ok,')).toBe(true);
  });
});

describe('toGeoJson', () => {
  it('is GeoJSON with longitude first and keeps samples without a position apart', () => {
    const json = JSON.parse(toGeoJson(undefined, [sample(0), sample(1, { position: null })]));
    expect(json.type).toBe('FeatureCollection');
    expect(json.features).toHaveLength(1);
    expect(json.features[0].geometry.coordinates).toEqual([14, 50]);
    expect(json.features[0].properties.result).toBe('ok');
    expect(json.features[0].properties.rating).toBe('🟠 pomalé');
    expect(json.features[0].properties['marker-color']).toBe('#f97316');
    expect(json.without_position).toHaveLength(1);
    expect(json.without_position[0].latitude).toBeNull();
  });
});

describe('speedRating', () => {
  it('rates a sample by the band the map colors it with', () => {
    expect(speedRating(sample(0, { mbps: 0.5 }))).toBe('🔴 velmi pomalé');
    expect(speedRating(sample(0, { mbps: 1 }))).toBe('🟠 pomalé');
    expect(speedRating(sample(0, { mbps: 12 }))).toBe('🟡 dobré');
    expect(speedRating(sample(0, { mbps: 20 }))).toBe('🟢 výborné');
    expect(speedRating(failed(0))).toBe('⚫ bez signálu');
  });
});

describe('exportFileName', () => {
  it('names the file by local date and time', () => {
    expect(exportFileName(new Date(2026, 11, 1, 9, 5), 'csv')).toBe(
      'speedtest-2026-12-01-0905.csv',
    );
    expect(exportFileName(new Date(2026, 11, 1, 9, 5), 'geojson')).toBe(
      'speedtest-2026-12-01-0905.geojson',
    );
  });
});

describe('mailtoHref', () => {
  it('puts all samples in the body when they fit', () => {
    const link = mailtoHref([sample(0), failed(1)]);
    expect(link.truncated).toBe(false);
    expect(link.included).toBe(2);
    expect(link.href.startsWith('mailto:?subject=')).toBe(true);
    expect(decodeURIComponent(link.href)).toContain(CSV_HEADER);
  });

  it('keeps the newest samples that fit the limit', () => {
    const samples = Array.from({ length: 200 }, (_, index) => sample(index));
    const link = mailtoHref(samples, 4000);
    expect(link.truncated).toBe(true);
    expect(link.href.length).toBeLessThanOrEqual(4000);
    expect(link.included).toBeGreaterThan(0);
    expect(link.included).toBeLessThan(200);
    expect(decodeURIComponent(link.href)).toContain(samples.at(-1)?.startedAt);
    expect(decodeURIComponent(link.href)).not.toContain(samples[0]?.startedAt);
  });
});

describe('track', () => {
  it('projects around the first fix with north up', () => {
    const points = project([
      sample(0, { position: { lat: 50, lon: 14, accuracyM: 5, ageMs: 0 } }),
      sample(1, { position: null }),
      sample(2, { position: { lat: 50.001, lon: 14.001, accuracyM: 5, ageMs: 0 } }),
    ]);
    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({ x: 0, y: 0 });
    // 0.001° of latitude is about 111 m; of longitude at 50° about 71.5 m.
    expect(points[1]?.y).toBeCloseTo(-111.2, 0);
    expect(points[1]?.x).toBeCloseTo(71.5, 0);
  });

  it('fits the walk into the circle as wide as the viewport, centred', () => {
    const fitted = fit(
      [
        { x: 0, y: 0, sample: sample(0) },
        { x: 80, y: 60, sample: sample(1) },
      ],
      { width: 100, height: 100, padding: 10 },
    );
    // Half the diagonal, 50 m, spans the 40 px from the middle to the padding.
    expect(fitted.scale).toBeCloseTo(0.8);
    expect(fitted.points[0]?.x).toBeCloseTo(18);
    expect(fitted.points[0]?.y).toBeCloseTo(26);
    expect(fitted.points[1]?.x).toBeCloseTo(82);
    expect(fitted.points[1]?.y).toBeCloseTo(74);
    expect(fitted.north.x).toBeCloseTo(0);
    expect(fitted.north.y).toBeCloseTo(-1);
  });

  it('zooms out as the walk grows', () => {
    const viewport = { width: 100, height: 100, padding: 10 };
    const short = fit(
      [
        { x: 0, y: 0, sample: sample(0) },
        { x: 100, y: 0, sample: sample(1) },
      ],
      viewport,
    );
    const long = fit(
      [
        { x: 0, y: 0, sample: sample(0) },
        { x: 1000, y: 0, sample: sample(1) },
      ],
      viewport,
    );
    expect(long.scale).toBeCloseTo(short.scale / 10);
    expect(long.points[1]?.x).toBeCloseTo(90);
  });

  it('turns the drawing so the heading points up', () => {
    const viewport = { width: 100, height: 100, padding: 10 };
    // Walking east, the phone facing east: the walk goes up the screen and north points left.
    const fitted = fit(
      [
        { x: 0, y: 0, sample: sample(0) },
        { x: 40, y: 0, sample: sample(1) },
      ],
      viewport,
      90,
    );
    expect(fitted.points[0]?.x).toBeCloseTo(50);
    expect(fitted.points[1]?.x).toBeCloseTo(50);
    expect(fitted.points[1]?.y ?? 0).toBeLessThan(fitted.points[0]?.y ?? 0);
    expect(fitted.north.x).toBeCloseTo(-1);
    expect(fitted.north.y).toBeCloseTo(0);
  });

  it('keeps where the phone is now in view, on the same plane as the samples', () => {
    const samples = [sample(0, { position: { lat: 50, lon: 14, accuracyM: 5, ageMs: 0 } })];
    const here = projectHere(samples, { lat: 50.001, lon: 14 });
    expect(here.x).toBeCloseTo(0);
    expect(here.y).toBeCloseTo(-111.2, 0);
    const fitted = fit(project(samples), { width: 100, height: 100, padding: 10 }, 0, here);
    expect(fitted.here?.y).toBeCloseTo(10);
    expect(fitted.points[0]?.y).toBeCloseTo(90);
    expect(projectHere([], { lat: 50, lon: 14 })).toEqual({ x: 0, y: 0 });
  });

  it('follows the phone: its spot in the middle, zoomed in steps', () => {
    const viewport = { width: 100, height: 100, padding: 10 };
    const points = [
      { x: 0, y: 0, sample: sample(0) },
      { x: 50, y: 0, sample: sample(1) },
    ];
    // 50 m to the first sample: the 60 m step, 40 px from the middle to the padding.
    const near = followScale(points, viewport, { x: 50, y: 0 });
    expect(near).toBeCloseTo(40 / 60);
    // A small step keeps the zoom.
    expect(followScale(points, viewport, { x: 55, y: 0 })).toBe(near);
    // Far away: the widest step.
    expect(followScale(points, viewport, { x: 1000, y: 0 })).toBeCloseTo(40 / ZOOM_RADII_M[5]);
    // Without a fix, the newest sample is the middle.
    expect(followScale(points, viewport)).toBe(near);
    // The points sit around the plane's origin at the given zoom, the same wherever the phone is.
    const placed = following(points, near, { x: 50, y: 0 });
    expect(placed.points[1]?.x).toBeCloseTo(50 * near);
    expect(placed.here?.x).toBeCloseTo(50 * near);
    expect(following(points, near, { x: 55, y: 0 }).points).toEqual(placed.points);
    // Before the first sample with a position, the view already has its zoom.
    expect(following([], near, { x: 0, y: 0 }).scale).toBe(near);
  });

  it('limits the pinch between a close and a far view', () => {
    const limits = zoomLimits({ width: 100, height: 200, padding: 10 });
    expect(limits.max).toBeCloseTo(40 / MIN_VIEW_RADIUS_M);
    expect(limits.min).toBeCloseTo(40 / MAX_VIEW_RADIUS_M);
  });

  it('breaks the line where the fix jumps too far', () => {
    const at = (x: number, index: number, outcome: Sample['outcome'] = 'ok') => ({
      x: x * 2,
      y: 0,
      sample: sample(index, { outcome }),
    });
    const drawn = segments(
      [at(0, 0), at(20, 1), at(20 + MAX_STEP_M + 1, 2), at(30 + MAX_STEP_M, 3, 'timeout')],
      2,
    );
    expect(drawn.map((segment) => [segment.from.sample.id, segment.to.sample.id])).toEqual([
      ['s0', 's1'],
      ['s2', 's3'],
    ]);
    expect(drawn.map((segment) => segment.signal)).toEqual([true, false]);
  });

  it('marks a stretch dead when a download failed between its ends without a position', () => {
    const points = project([
      sample(0),
      sample(1, { outcome: 'timeout', position: null }),
      sample(2, { position: null }),
      sample(3),
      sample(4, { position: null }),
      sample(5),
    ]);
    expect(points.map((point) => point.failedBefore)).toEqual([false, true, false]);
    // About 13 m between the points at 1 px per meter: all of them are joined.
    expect(segments(points, 1).map((segment) => segment.signal)).toEqual([false, true]);
  });

  it('draws a new stretch over the average time between samples', () => {
    expect(drawDurationMs([])).toBe(DEFAULT_DRAW_MS);
    expect(drawDurationMs([sample(0)])).toBe(DEFAULT_DRAW_MS);
    // \`sample\` starts one every 5 s.
    expect(drawDurationMs([sample(0), sample(1), sample(2)])).toBe(5000);
    // A long pause is clamped.
    expect(drawDurationMs([sample(0), sample(100)])).toBe(10_000);
  });

  it('fades the fine grid in as it grows into the coarse one', () => {
    // 1 px per meter, 48 px wanted: a fine step of 32 m half faded in, a coarse step of 64 m.
    expect(gridLevels(1, 48)).toEqual({ finePx: 32, coarsePx: 64, fineOpacity: 1 / 3 });
    // Just below 48 px the fine step is almost fully drawn; past 48 px it is the coarse one and
    // a new fine step starts from nothing.
    expect(gridLevels(47.9 / 32, 48).fineOpacity).toBeGreaterThan(0.99);
    const switched = gridLevels(48.1 / 32, 48);
    expect(switched.coarsePx).toBeCloseTo(48.1);
    expect(switched.fineOpacity).toBeLessThan(0.01);
  });

  it('picks a round length for the scale bar', () => {
    expect(scaleBar(1, 100)).toEqual({ meters: 100, px: 100 });
    const bar = scaleBar(0.3, 100);
    expect(bar.meters).toBe(200);
    expect(bar.px).toBeCloseTo(60);
  });

  it('colors by speed band', () => {
    expect(speedColor(0.5)).toBe('#ef4444');
    expect(speedColor(50)).toBe('#22c55e');
  });
});
