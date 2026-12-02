import { describe, expect, it } from 'vitest';

import {
  decodeMove,
  encodeMove,
  type Move,
  type PlaytestVisit,
  replayVisits,
  viaOf,
} from '@/features/admin/playtest-path';

const visit = (node: string, overrides: Partial<PlaytestVisit> = {}): PlaytestVisit => ({
  team: { id: 1, name: 'Vlci' },
  node,
  state: {},
  view: {
    id: node,
    type: 'passage',
    segments: [],
    choices: [
      { index: 0, label: 'Doleva' },
      { index: 1, label: '' },
    ],
    scan: false,
    timeStops: false,
    scans: [{ id: 4, name: 'Studna' }],
  },
  ...overrides,
});

const intro = visit('Úvod', { intro: true });

describe('moves in the URL', () => {
  it('round-trips every kind of move', () => {
    const moves: readonly (Move | undefined)[] = [
      undefined,
      { choice: 2 },
      { scan: 1 },
      { code: 'L-1-5FV2XY' },
    ];
    for (const move of moves) {
      expect(decodeMove(encodeMove(move))).toEqual(move);
    }
  });

  it('writes the tokens as documented', () => {
    expect(encodeMove({ choice: 2 })).toBe('c2');
    expect(encodeMove({ scan: 1 })).toBe('s1');
    expect(encodeMove({ code: 'T-3-ABCDEF' })).toBe('qT-3-ABCDEF');
    expect(encodeMove(undefined)).toBe('x');
  });

  it('refuses a token nobody wrote', () => {
    for (const token of ['', 'c', 'cx', 's-1', 'q', 'z9', 'xx']) {
      expect(decodeMove(token)).toBe('invalid');
    }
  });
});

describe('viaOf', () => {
  it('names a choice by its label, the plain arrow as „Další“', () => {
    expect(viaOf(visit('a'), { choice: 0 })).toBe('Doleva');
    expect(viaOf(visit('a'), { choice: 1 })).toBe('Další');
    expect(viaOf(visit('a'), { choice: 7 })).toBe('Volba 7');
  });

  it('names a skipped scan by its code', () => {
    expect(viaOf(visit('a'), { scan: 4 })).toBe('Studna (přeskočeno)');
    expect(viaOf(visit('a'), { scan: 9 })).toBe('Kód 9 (přeskočeno)');
  });

  it('tells the login from a code scanned in the story', () => {
    expect(viaOf(intro, { code: 'T-1-ABCDEF' })).toBe('Kód týmu T-1-ABCDEF');
    expect(viaOf(intro, undefined)).toBe('Přihlášení přeskočeno');
    expect(viaOf(visit('a'), { code: 'nonsense' })).toBe('QR nonsense');
  });
});

describe('replayVisits', () => {
  /** Every move leads to a node named after the token it was written as. */
  const play = (from: PlaytestVisit, move: Move | undefined) =>
    Promise.resolve(
      visit(`${from.node}/${encodeMove(move)}`, {
        via: viaOf(from, move),
        token: encodeMove(move),
      }),
    );

  it('replays the whole path, each move from where the one before ended', async () => {
    const replay = await replayVisits(intro, ['x', 'c0', 's4'], play);
    expect(replay.stop).toBeUndefined();
    expect(replay.visits.map((step) => step.node)).toEqual(['Úvod/x', 'Úvod/x/c0', 'Úvod/x/c0/s4']);
  });

  it('stops at a token that is not a move', async () => {
    const replay = await replayVisits(intro, ['x', 'c', 'c0'], play);
    expect(replay.visits).toHaveLength(1);
    expect(replay.stop).toEqual({ token: 'c' });
  });

  it('stops at a skipped login after the intro', async () => {
    const replay = await replayVisits(intro, ['x', 'x'], play);
    expect(replay.visits).toHaveLength(1);
    expect(replay.stop).toEqual({ token: 'x' });
  });

  it('stops where the story no longer goes on', async () => {
    const error = new Error('Tudy cesta nevede.');
    const replay = await replayVisits(intro, ['x', 'c0', 'c1'], (from, move) =>
      from.node === 'Úvod/x' ? Promise.reject(error) : play(from, move),
    );
    expect(replay.visits.map((step) => step.node)).toEqual(['Úvod/x']);
    expect(replay.stop).toEqual({ error });
  });
});
