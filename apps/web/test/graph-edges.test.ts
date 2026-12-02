import { describe, expect, it } from 'vitest';

import {
  bezierPath,
  closestOnRoute,
  labelsOnLines,
  smoothPath,
} from '@/features/story/graph-edges';

describe('bezierPath', () => {
  it('leaves a card downwards and comes into the next one from above', () => {
    expect(
      bezierPath([
        { x: 0, y: 0 },
        { x: 0, y: 50 },
        { x: 100, y: 50 },
        { x: 100, y: 200 },
      ]),
    ).toBe('M 0 0 C 0 100 100 100 100 200');
  });

  it('leaves upwards and comes in from below for a choice back up to a node before', () => {
    expect(
      bezierPath([
        { x: 100, y: 400 },
        { x: 100, y: 380 },
        { x: 300, y: 380 },
        { x: 300, y: 160 },
        { x: 0, y: 160 },
        { x: 0, y: 140 },
      ]),
    ).toBe('M 100 400 C 100 270 0 270 0 140');
  });

  it('passes through the middle of the label, so labels of choices side by side stay apart', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 0, y: 200 },
    ];
    expect(bezierPath(route, { x: -60, y: 100 })).toBe(
      'M 0 0 C 0 50 -60 50 -60 100 C -60 150 0 150 0 200',
    );
    expect(bezierPath(route, { x: 60, y: 100 })).toBe(
      'M 0 0 C 0 50 60 50 60 100 C 60 150 0 150 0 200',
    );
  });
});

describe('smoothPath', () => {
  it('is one curve from start to end, its handles straight down and up, whatever the route', () => {
    expect(
      smoothPath([
        { x: 0, y: 0 },
        { x: 0, y: 40 },
        { x: 300, y: 40 },
        { x: 300, y: 60 },
        { x: -20, y: 60 },
        { x: -20, y: 100 },
      ]),
    ).toBe('M 0 0 C 0 70 -20 30 -20 100');
  });

  it('keeps the handles long enough that a short edge still bends softly', () => {
    expect(
      smoothPath([
        { x: 0, y: 0 },
        { x: 0, y: 10 },
        { x: 200, y: 10 },
        { x: 200, y: 20 },
      ]),
    ).toBe('M 0 0 C 0 40 200 -20 200 20');
  });

  it('leaves down and comes in from above for a choice back up to a node before', () => {
    expect(
      smoothPath([
        { x: 0, y: 400 },
        { x: 0, y: 420 },
        { x: 300, y: 420 },
        { x: 300, y: 100 },
      ]),
    ).toBe('M 0 400 C 0 610 300 -110 300 100');
  });
});

describe('closestOnRoute', () => {
  const route = [
    { x: 0, y: 0 },
    { x: 0, y: 50 },
    { x: 100, y: 50 },
    { x: 100, y: 200 },
  ];

  it('moves a label beside a vertical piece onto it', () => {
    expect(closestOnRoute(route, { x: -30, y: 20 })).toEqual({ x: 0, y: 20 });
  });

  it('moves a label beside a horizontal piece onto it', () => {
    expect(closestOnRoute(route, { x: 60, y: 70 })).toEqual({ x: 60, y: 50 });
  });

  it('keeps to the route past its end', () => {
    expect(closestOnRoute(route, { x: 100, y: 260 })).toEqual({ x: 100, y: 200 });
  });
});

describe('labelsOnLines', () => {
  const down = (x: number) => [
    { x, y: 0 },
    { x, y: 200 },
  ];
  const label = { x: 20, y: 90, width: 40, height: 20 };

  it('puts a label beside its line onto the line', () => {
    const placed = labelsOnLines([{ id: 'a', points: down(0), label }], []);
    expect(placed.get('a')).toEqual({ ...label, x: -20, y: 90 });
  });

  it('slides the next label along its line, apart from the one before', () => {
    const placed = labelsOnLines(
      [
        { id: 'a', points: down(0), label },
        { id: 'b', points: down(10), label },
      ],
      [],
    );
    const a = placed.get('a')!;
    const b = placed.get('b')!;
    expect(b.x).toBe(-10);
    expect(b.y >= a.y + a.height || b.y + b.height <= a.y).toBe(true);
  });

  it('slides a label past a bend of its line, as along a curve taken as many pieces', () => {
    // A card over the first, short piece: the label goes on round the bend onto the second.
    const bent = [
      { x: 0, y: 0 },
      { x: 0, y: 30 },
      { x: 200, y: 30 },
    ];
    const placed = labelsOnLines(
      [{ id: 'a', points: bent, label: { x: -20, y: 5, width: 40, height: 20 } }],
      [{ x: -30, y: -10, width: 60, height: 60 }],
    );
    const box = placed.get('a')!;
    expect(box.y).toBe(20);
    expect(box.x).toBeGreaterThanOrEqual(10);
  });

  it('keeps a label where ELK placed it with no room on its line', () => {
    const placed = labelsOnLines(
      [{ id: 'a', points: down(0), label }],
      [{ x: -50, y: -10, width: 100, height: 220 }],
    );
    expect(placed.get('a')).toEqual(label);
  });
});

describe('labelsOnLines with a label that has no room', () => {
  it('keeps an earlier label off the place a later one falls back to', () => {
    const short = (x: number) => [
      { x, y: 0 },
      { x, y: 30 },
    ];
    // The second line has no room: a card covers it, so its label stays where ELK placed it.
    const later = { x: -30, y: 5, width: 40, height: 20 };
    const placed = labelsOnLines(
      [
        { id: 'a', points: short(0), label: { x: 20, y: 5, width: 40, height: 20 } },
        { id: 'b', points: short(100), label: later },
      ],
      [{ x: 90, y: -10, width: 20, height: 50 }],
    );
    const a = placed.get('a')!;
    expect(placed.get('b')).toEqual(later);
    expect(a.x >= later.x + later.width || a.x + a.width <= later.x).toBe(true);
  });
});
