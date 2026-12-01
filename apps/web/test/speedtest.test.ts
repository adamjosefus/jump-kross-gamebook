import { describe, expect, it } from 'vitest';

import {
  CSV_HEADER,
  exportFileName,
  mailtoHref,
  megabitsPerSecond,
  type Sample,
  summary,
  toCsv,
  toJson,
} from '@/features/speedtest/model';
import { fit, project, projectHere, scaleBar, speedColor } from '@/features/speedtest/track';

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
  it('counts bits per microsecond-thousand', () => {
    expect(megabitsPerSecond(262_144, 1000)).toBeCloseTo(2.097, 3);
    expect(megabitsPerSecond(1_000_000, 0)).toBe(0);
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
    expect(lines[1]).toBe('2026-12-01T10:00:00.000Z,50,14,8,ok,200,262144,120,1000,2.097,,');
    expect(lines[2]).toBe('2026-12-01T10:00:05.000Z,50.0001,14.0001,8,timeout,,,,,,,');
    expect(lines[3]?.startsWith('2026-12-01T10:00:10.000Z,,,,ok,')).toBe(true);
  });
});

describe('toJson', () => {
  it('is GeoJSON with longitude first and keeps samples without a position apart', () => {
    const json = JSON.parse(toJson(undefined, [sample(0), sample(1, { position: null })]));
    expect(json.type).toBe('FeatureCollection');
    expect(json.features).toHaveLength(1);
    expect(json.features[0].geometry.coordinates).toEqual([14, 50]);
    expect(json.features[0].properties.outcome).toBe('ok');
    expect(json.withoutPosition).toHaveLength(1);
  });
});

describe('exportFileName', () => {
  it('names the file by local date and time', () => {
    expect(exportFileName(new Date(2026, 11, 1, 9, 5), 'csv')).toBe(
      'speedtest-2026-12-01-0905.csv',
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
