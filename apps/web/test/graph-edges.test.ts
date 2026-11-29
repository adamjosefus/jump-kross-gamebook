import { describe, expect, it } from 'vitest';

import { bezierPath } from '@/features/story/graph-edges';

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
});
