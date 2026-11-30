import { describe, expect, it } from 'vitest';

import { parseEdgeStyle, parseSpacing } from '@/features/story/graph-view';

describe('parseSpacing', () => {
  it('reads back a spacing, and takes the small one for anything else', () => {
    expect(parseSpacing('largest')).toBe('largest');
    expect(parseSpacing(null)).toBe('small');
    expect(parseSpacing('huge')).toBe('small');
  });
});

describe('parseEdgeStyle', () => {
  it('reads back an arrow style, and takes the straight one for anything else', () => {
    expect(parseEdgeStyle('smooth')).toBe('smooth');
    expect(parseEdgeStyle(null)).toBe('orthogonal');
    expect(parseEdgeStyle('wavy')).toBe('orthogonal');
  });
});
