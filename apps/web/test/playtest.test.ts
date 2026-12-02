import { describe, expect, it } from 'vitest';

import type { Draft, DraftNode } from '@/features/editor/draft';
import {
  backTo,
  choose,
  playerNode,
  playTo,
  startPlay,
  walkCharacters,
  walkEdges,
  walkPlay,
} from '@/features/editor/playtest';

const node = (id: string, to: readonly string[] = [], text = id): DraftNode => ({
  id,
  summary: id,
  segments: [{ text }],
  choices: to.map((target) => ({ label: `do ${target}`, to: target })),
});

const draft: Draft = {
  version: 1,
  starts: ['a'],
  nodes: [node('a', ['b', 'c']), node('b', ['c']), node('c')],
};

describe('a play through the draft', () => {
  it('walks the choices taken', () => {
    let play = startPlay(draft, 'a')!;
    play = choose(play, walkPlay(draft, play), 0);
    play = choose(play, walkPlay(draft, play), 0);
    const walk = walkPlay(draft, play);
    expect(walk.nodes.map((step) => step.id)).toEqual(['a', 'b', 'c']);
    expect(walkEdges(walk)).toEqual([
      ['a', 0],
      ['b', 0],
    ]);
    expect(walkCharacters(walk)).toBe(3);
  });

  it('has no play for a node not in the draft', () => {
    expect(startPlay(draft, 'x')).toBeUndefined();
  });

  it('goes on after a node on the way is renamed', () => {
    const play = choose(startPlay(draft, 'a')!, walkPlay(draft, startPlay(draft, 'a')!), 0);
    const renamed: Draft = {
      ...draft,
      nodes: [node('a2', ['b2', 'c']), node('b2', ['c']), node('c')],
    };
    expect(walkPlay(renamed, play).nodes.map((step) => step.id)).toEqual(['a2', 'b2']);
  });

  it('ends where a choice taken is gone', () => {
    const play = { start: 'a', startIndex: 0, choices: [1, 0] };
    expect(walkPlay(draft, play).nodes.map((step) => step.id)).toEqual(['a', 'c']);
    expect(walkPlay(draft, play).choices).toEqual([1]);
  });

  it('goes back to a node on the way', () => {
    const play = { start: 'a', startIndex: 0, choices: [0, 0] };
    const back = backTo(play, walkPlay(draft, play), 1);
    expect(walkPlay(draft, back).nodes.map((step) => step.id)).toEqual(['a', 'b']);
  });

  it('shows an empty label as „Další“ among others, and alone as the arrow', () => {
    const many = playerNode({
      ...node('a'),
      choices: [
        { label: '', to: 'b' },
        { label: 'Jinam', to: 'c' },
      ],
    });
    expect(many.choices.map((choice) => choice.label)).toEqual(['Další', 'Jinam']);
    expect(playerNode({ ...node('a'), choices: [{ label: ' ', to: 'b' }] }).choices[0]?.label).toBe(
      '',
    );
    expect(playerNode(node('c')).type).toBe('end');
  });
});

describe('a node picked on the graph during a play', () => {
  const ids = (play: Parameters<typeof walkPlay>[1] | undefined) =>
    play === undefined ? undefined : walkPlay(draft, play).nodes.map((step) => step.id);
  const atB = choose(startPlay(draft, 'a')!, walkPlay(draft, startPlay(draft, 'a')!), 0);

  it('goes back to it when it is on the way', () => {
    expect(ids(playTo(draft, atB, walkPlay(draft, atB), 'a'))).toEqual(['a']);
  });

  it('goes on to it from where the play stands', () => {
    expect(ids(playTo(draft, atB, walkPlay(draft, atB), 'c'))).toEqual(['a', 'b', 'c']);
  });

  it('goes to it anew from the start when the play cannot go on there', () => {
    const atC = { start: 'a', startIndex: 0, choices: [1] };
    expect(ids(playTo(draft, atC, walkPlay(draft, atC), 'b'))).toEqual(['a', 'b']);
  });

  it('starts at it when the start does not lead there', () => {
    const loose: Draft = { ...draft, nodes: [...draft.nodes, node('d', ['c'])] };
    const play = startPlay(loose, 'a')!;
    const moved = playTo(loose, play, walkPlay(loose, play), 'd');
    expect(
      moved === undefined ? undefined : walkPlay(loose, moved).nodes.map((step) => step.id),
    ).toEqual(['d']);
  });
});

describe('a node not written yet', () => {
  it('is read by its summary', () => {
    const empty = playerNode({
      ...node('a'),
      summary: 'Pekárna',
      segments: [{ theme: 'red', text: ' ' }, { text: '' }],
    });
    expect(empty.segments).toEqual([{ theme: 'red', content: 'Pekárna' }]);
  });
});
