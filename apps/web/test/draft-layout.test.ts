import ELK from 'elkjs/lib/elk.bundled.js';
import { beforeAll, describe, expect, it } from 'vitest';

import type { Draft } from '@/features/editor/draft';
import {
  edgeId,
  entryXs,
  incomingEdges,
  indexOf,
  keyedDraft,
  keyOf,
  layoutDraft,
  NOWHERE,
  parallelEdges,
  structureOf,
} from '@/features/editor/draft-layout';
import { INITIAL_ID, initialEdgeId, setLayoutEngine } from '@/features/story/graph-layout';

// Node has no Web Workers: the engine runs in the test's own thread.
beforeAll(() => {
  setLayoutEngine(new ELK());
});

const draft: Draft = {
  version: 1,
  starts: ['pekarna'],
  nodes: [
    {
      id: 'pekarna',
      summary: 'Pekárna',
      segments: [{ text: '' }],
      choices: [
        { label: 'Ven', to: 'ulice' },
        { label: 'Koupit', to: 'konec' },
        { label: 'Zase ven', to: 'ulice' },
        { label: 'Nikam', to: 'chybi' },
      ],
    },
    {
      id: 'ulice',
      summary: 'Ulice',
      segments: [{ text: '' }],
      choices: [{ label: '', to: 'konec' }],
    },
    { id: 'konec', summary: 'Konec', segments: [{ text: '' }], choices: [] },
  ],
};

const keyed = keyedDraft(draft);

describe('flow ids', () => {
  it('name the nodes by position and back', () => {
    expect(keyOf(2)).toBe('n2');
    expect(indexOf(keyOf(7))).toBe(7);
    expect(edgeId('n0', 3)).toBe('n0-3');
  });

  it('stand for the node ids in the keyed draft; a choice to no node leads nowhere', () => {
    expect(keyed.starts).toEqual(['n0']);
    expect(keyed.nodes.map((node) => node.id)).toEqual(['n0', 'n1', 'n2']);
    expect(keyed.nodes[0]?.choices.map((choice) => choice.to)).toEqual(['n1', 'n2', 'n1', NOWHERE]);
  });
});

describe('structureOf', () => {
  it('changes with the heights and the choices, not with the texts', () => {
    const heights = new Map([['n0', 100]]);
    const base = structureOf(keyed, heights);
    const retold = keyedDraft({
      ...draft,
      nodes: draft.nodes.map((node) => ({ ...node, segments: [{ text: 'Jiný text' }] })),
    });
    expect(structureOf(retold, heights)).toBe(base);
    expect(structureOf(keyed, new Map([['n0', 120]]))).not.toBe(base);
    const relabelled = keyedDraft({
      ...draft,
      nodes: draft.nodes.map((node) =>
        node.id === 'ulice' ? { ...node, choices: [{ label: 'Dál', to: 'konec' }] } : node,
      ),
    });
    expect(structureOf(relabelled, heights)).not.toBe(base);
  });
});

describe('parallelEdges and incomingEdges', () => {
  it('group the edges between the same two cards', () => {
    const parallel = parallelEdges(keyed);
    expect(parallel.get('n0-0')).toEqual(['n0-0', 'n0-2']);
    expect(parallel.get('n0-2')).toEqual(['n0-0', 'n0-2']);
    expect(parallel.get('n0-1')).toEqual(['n0-1']);
    // A choice to no node has no edge.
    expect(parallel.has('n0-3')).toBe(false);
  });

  it('list the edges into each card, the start first', () => {
    const into = incomingEdges(keyed);
    expect(into.get('n0')).toEqual([initialEdgeId('n0')]);
    expect(into.get('n1')).toEqual(['n0-0', 'n0-2']);
    expect(into.get('n2')).toEqual(['n0-1', 'n1-0']);
  });
});

describe('entryXs', () => {
  it('puts one edge in the middle and spreads more around it', () => {
    expect(entryXs(1, 200)).toEqual([100]);
    expect(entryXs(3, 200)).toEqual([84, 100, 116]);
  });

  it('brings the points closer when many edges lead into a narrow card', () => {
    const xs = entryXs(10, 100);
    expect(xs[0]).toBeGreaterThanOrEqual(16);
    expect(xs.at(-1)).toBeLessThanOrEqual(84);
  });
});

describe('layoutDraft', () => {
  it('lays the cards out from the start down, with the order of the dots by flow id', async () => {
    const heights = new Map(keyed.nodes.map((node) => [node.id, 80]));
    const { layout, out } = await layoutDraft(keyed, { heights, spacing: 1 });
    const y = (key: string) => layout.nodes.get(key)!.y;
    expect(y(INITIAL_ID)).toBeLessThan(y('n0'));
    expect(y('n0')).toBeLessThan(y('n1'));
    expect(y('n1')).toBeLessThan(y('n2'));
    for (const id of ['n0-0', 'n0-1', 'n0-2', 'n1-0']) {
      expect(layout.edges.get(id)?.points.length).toBeGreaterThanOrEqual(2);
    }

    expect([...(out.get('n0') ?? [])].toSorted()).toEqual(['n1', 'n2']);
    expect(out.get('n2')).toEqual([]);
  });
});
