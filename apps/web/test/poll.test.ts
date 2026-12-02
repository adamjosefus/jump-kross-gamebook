import type { PlayerView } from '@gamebook/api';
import { describe, expect, it } from 'vitest';

import {
  FINISHED_POLL_MS,
  introPoll,
  LOCKED_POLL_MS,
  nextCheck,
  PLAYER_POLL_MS,
  pollSeed,
  type PollState,
  refetchInterval,
  RETRY_MS,
  statePoll,
} from '@/features/player/poll';
import { jittered } from '@/lib/jitter';

const view = (status: PlayerView['status']): PlayerView => ({
  team: { id: 1, name: 'Vlci' },
  revision: 3,
  status,
  loginMessages: {
    loggedIn: '',
    sameTeam: '',
    switchTitle: '',
    switchText: '',
    switchConfirm: '',
    switchCancel: '',
  },
});

const state = <T>(overrides: Partial<PollState<T>>): PollState<T> => ({
  status: 'success',
  data: undefined,
  dataUpdatedAt: 1_000,
  errorUpdatedAt: 0,
  ...overrides,
});

describe('jittered', () => {
  it('stays within a fifth of the interval either way', () => {
    for (let seed = 0; seed < 1_000; seed += 1) {
      const delay = jittered(10_000, seed * 7_919);
      expect(delay).toBeGreaterThanOrEqual(8_000);
      expect(delay).toBeLessThanOrEqual(12_000);
    }
  });

  it('gives the same delay for the same seed', () => {
    expect(jittered(30_000, 123_456)).toBe(jittered(30_000, 123_456));
  });
});

describe('refetchInterval', () => {
  it('does not poll a device that is not logged in', () => {
    expect(refetchInterval(null)).toBe(false);
    expect(refetchInterval(undefined)).toBe(false);
  });

  it('polls a playing team, slower a locked phone', () => {
    expect(refetchInterval(view('playing'))).toBe(PLAYER_POLL_MS);
    expect(refetchInterval(view('locked'))).toBe(LOCKED_POLL_MS);
  });

  it('keeps polling a finished team, so a move back by the organizers reaches it', () => {
    expect(refetchInterval(view('finished'))).toBe(FINISHED_POLL_MS);
  });
});

describe('statePoll', () => {
  it('retries soon after a failed request, whatever the team does', () => {
    const failed = state<PlayerView | null>({
      status: 'error',
      data: view('locked'),
      errorUpdatedAt: 5_000,
    });
    expect(statePoll(failed)).toBe(jittered(RETRY_MS, 5_000));
  });

  it('is seeded by the last answer', () => {
    const playing = state<PlayerView | null>({ data: view('playing'), dataUpdatedAt: 9_000 });
    expect(statePoll(playing)).toBe(jittered(PLAYER_POLL_MS, 9_000));
  });

  it('does not poll a device that is not logged in', () => {
    expect(statePoll(state<PlayerView | null>({ data: null }))).toBe(false);
  });
});

describe('pollSeed and nextCheck', () => {
  it('counts from the later of the last answer and the last error', () => {
    expect(pollSeed({ dataUpdatedAt: 4_000, errorUpdatedAt: 6_000 })).toBe(6_000);
    expect(nextCheck(state({ dataUpdatedAt: 4_000 }), 2_500)).toEqual({ from: 4_000, at: 6_500 });
  });

  it('has nothing to show without a poll', () => {
    expect(nextCheck(state({}), false)).toBeUndefined();
  });
});

describe('introPoll', () => {
  it('polls only while the teams cannot log in', () => {
    const intro = (started: boolean, closed: boolean) =>
      introPoll(state({ data: { started, closed } }));
    expect(intro(false, false)).toBe(jittered(PLAYER_POLL_MS, 1_000));
    expect(intro(true, true)).toBe(jittered(PLAYER_POLL_MS, 1_000));
    expect(intro(true, false)).toBe(false);
    expect(introPoll(state({}))).toBe(false);
  });
});
