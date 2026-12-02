import ELK from 'elkjs/lib/elk.bundled.js';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  finalEdgeId,
  finalRingId,
  INITIAL_ID,
  initialEdgeId,
  layoutBoxes,
  setLayoutEngine,
} from '@/features/story/graph-layout';

// Node has no Web Workers: the engine runs in the test's own thread.
beforeAll(() => {
  setLayoutEngine(new ELK());
});

describe('layoutBoxes', () => {
  it('lays out nothing when there are no nodes', async () => {
    const layout = await layoutBoxes({ nodes: [], edges: [], initial: [], final: [] });
    expect([...layout.nodes.keys()].filter((id) => id !== INITIAL_ID)).toEqual([]);
  });

  it('places the nodes, the start dot and the end ring, and routes every edge', async () => {
    const layout = await layoutBoxes({
      nodes: [
        { id: 'a', width: 100, height: 50 },
        { id: 'b', width: 100, height: 50 },
      ],
      edges: [{ id: 'a-b', source: 'a', target: 'b', label: 'Dál' }],
      initial: ['a'],
      final: ['b'],
    });
    expect(layout.nodes.has('a')).toBe(true);
    expect(layout.nodes.has('b')).toBe(true);
    expect(layout.nodes.has(INITIAL_ID)).toBe(true);
    expect(layout.nodes.has(finalRingId('b'))).toBe(true);
    // Down the layers: the start above the first node, which is above the next.
    expect(layout.nodes.get(INITIAL_ID)!.y).toBeLessThan(layout.nodes.get('a')!.y);
    expect(layout.nodes.get('a')!.y).toBeLessThan(layout.nodes.get('b')!.y);
    for (const id of ['a-b', initialEdgeId('a'), finalEdgeId('b')]) {
      expect(layout.edges.get(id)?.points.length).toBeGreaterThanOrEqual(2);
    }

    expect(layout.edges.get('a-b')?.label).toBeDefined();
  });

  it('lays out a cycle and an edge back into its own node at fixed ports', async () => {
    const layout = await layoutBoxes({
      alignEnds: true,
      nodes: [
        {
          id: 'a',
          width: 100,
          height: 50,
          ports: [
            { id: 'a:in', x: 50, y: 0, side: 'NORTH' },
            { id: 'a:0', x: 30, y: 50, side: 'SOUTH' },
          ],
        },
        { id: 'b', width: 100, height: 50 },
      ],
      edges: [
        { id: 'a-a', source: 'a', target: 'a', sourcePort: 'a:0', targetPort: 'a:in' },
        { id: 'a-b', source: 'a', target: 'b' },
        { id: 'b-a', source: 'b', target: 'a' },
      ],
      initial: ['a'],
      final: [],
    });
    expect([...layout.edges.keys()]).toEqual(expect.arrayContaining(['a-a', 'a-b', 'b-a']));
  });
});
