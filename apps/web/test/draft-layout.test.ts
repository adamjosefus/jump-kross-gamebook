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

  it('lays the cards of one level in a row, however high each is', async () => {
    const branching = keyedDraft({
      version: 1,
      starts: ['a'],
      nodes: [
        {
          id: 'a',
          summary: '',
          segments: [],
          choices: [
            { label: '', to: 'b' },
            { label: '', to: 'c' },
            { label: '', to: 'd' },
          ],
        },
        { id: 'b', summary: '', segments: [], choices: [{ label: '', to: 'e' }] },
        { id: 'c', summary: '', segments: [], choices: [{ label: '', to: 'e' }] },
        { id: 'd', summary: '', segments: [], choices: [] },
        { id: 'e', summary: '', segments: [], choices: [] },
      ],
    });
    const heights = new Map([
      ['n0', 80],
      ['n1', 200],
      ['n2', 120],
      ['n3', 60],
      ['n4', 80],
    ]);
    const { layout } = await layoutDraft(branching, { heights, spacing: 1 });
    const top = (key: string) => layout.nodes.get(key)!.y;
    expect(top('n2')).toBe(top('n1'));
    expect(top('n3')).toBe(top('n1'));
    expect(top('n1')).toBeGreaterThan(top('n0'));
  });

  it('for smooth edges, has the edges enter each card in the order of where they start', async () => {
    // A graph where the routes come into some cards in another order than their starts lie in.
    const links: Readonly<Record<string, readonly string[]>> = {
      uzel_0: ['uzel_1', 'uzel_1'],
      uzel_1: ['uzel_3'],
      uzel_2: ['uzel_3', 'uzel_7', 'uzel_3'],
      uzel_3: ['uzel_5'],
      uzel_4: ['uzel_7', 'uzel_7', 'uzel_9'],
      uzel_5: ['uzel_6', 'uzel_8'],
      uzel_6: ['uzel_8', 'uzel_8', 'uzel_10'],
      uzel_7: ['uzel_12'],
      uzel_8: ['uzel_13', 'uzel_11'],
      uzel_9: ['uzel_12'],
      uzel_10: ['uzel_12', 'uzel_12', 'uzel_12'],
      uzel_11: [],
      uzel_12: [],
      uzel_13: [],
    };
    const tangled = keyedDraft({
      version: 1,
      starts: ['uzel_0'],
      nodes: Object.entries(links).map(([id, targets]) => ({
        id,
        summary: id,
        segments: [{ text: '' }],
        choices: targets.map((to) => ({ label: to, to })),
      })),
    });
    const heights = new Map(tangled.nodes.map((node) => [node.id, 80]));
    /** The starts of the edges into each card, in the order they enter it, from the left. */
    const startsInto = async (smooth: boolean) => {
      const { layout } = await layoutDraft(tangled, { heights, spacing: 1, smooth });
      const into = new Map<string, (readonly { readonly x: number; readonly y: number }[])[]>();
      for (const [id, route] of layout.edges) {
        const [source, index] = id.split('-');
        const choice = tangled.nodes[indexOf(source ?? '')]?.choices[Number(index)];
        if (choice !== undefined) {
          into.set(choice.to, [...(into.get(choice.to) ?? []), route.points]);
        }
      }

      return [...into.values()].map((routes) =>
        routes
          .toSorted((left, right) => left.at(-1)!.x - right.at(-1)!.x)
          .map((points) => points[0]!.x),
      );
    };

    const ordered = (starts: readonly number[]) =>
      starts.every((start, index) => index === 0 || starts[index - 1]! <= start);

    // Along their routes they come in crossed; as curves straight from their starts, they do not.
    expect((await startsInto(false)).every(ordered)).toBe(false);
    expect((await startsInto(true)).every(ordered)).toBe(true);
  });
});
