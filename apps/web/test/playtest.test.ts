import { describe, expect, it } from 'vitest';

import type { Draft, DraftNode } from '@/features/editor/draft';
import {
  backTo,
  choiceOfKey,
  choose,
  isAlong,
  placeKept,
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

  it('takes a choice by where its key is, not by what the key writes', () => {
    const walk = walkPlay(draft, startPlay(draft, 'a')!);
    expect(choiceOfKey(draft, walk, 'Digit2')).toBe(1);
    expect(choiceOfKey(draft, walk, 'Numpad1')).toBe(0);
    expect(choiceOfKey(draft, walk, 'Digit3')).toBeUndefined();
    expect(choiceOfKey(draft, walk, 'KeyR')).toBeUndefined();
  });

  it('takes no choice that leads to no node of the draft', () => {
    const open: Draft = { ...draft, nodes: [node('a', ['b', 'nowhere']), node('b')] };
    const walk = walkPlay(open, startPlay(open, 'a')!);
    expect(choiceOfKey(open, walk, 'Digit1')).toBe(0);
    expect(choiceOfKey(open, walk, 'Digit2')).toBeUndefined();
  });

  it('goes back to a node on the way', () => {
    const play = { start: 'a', startIndex: 0, choices: [0, 0] };
    const back = backTo(play, walkPlay(draft, play), 1);
    expect(walkPlay(draft, back).nodes.map((step) => step.id)).toEqual(['a', 'b']);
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

describe('placeKept', () => {
  const at = (...choices: readonly number[]) => ({ start: 'a', startIndex: 0, choices });

  it('keeps the place the reading went back from, and lets it go once reached again', () => {
    const far = at(0, 1, 0);
    const back = placeKept(far, at(0), undefined, 'read');
    expect(back).toEqual(far);
    expect(placeKept(at(0), at(0, 1), back, 'read')).toEqual(far);
    expect(placeKept(at(0, 1), far, far, 'read')).toBeUndefined();
  });

  it('lets the place go when the reader takes another choice', () => {
    const far = at(0, 1, 0);
    expect(placeKept(at(0), at(0, 2), far, 'read')).toBeUndefined();
  });

  it('keeps the place over a jump off its way and the steps after it', () => {
    const far = at(0, 1);
    const jumped = at(2);
    expect(placeKept(far, jumped, undefined, 'jump')).toEqual(far);
    expect(placeKept(jumped, at(2, 0), far, 'read')).toEqual(far);
    expect(placeKept(far, at(0, 1, 3), undefined, 'jump')).toEqual(far);
  });

  it('tells a play along another from one off it', () => {
    expect(isAlong(at(0), at(0, 1))).toBe(true);
    expect(isAlong(at(1), at(0, 1))).toBe(false);
    expect(isAlong(at(0, 1, 2), at(0, 1))).toBe(false);
  });
});
