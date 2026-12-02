import type { PlayerView } from '@gamebook/api';

import { jittered } from '@/lib/jitter';

import type { NextCheck } from './waiting-screen';

/**
 * How often a phone asks the server: it stops a team soon after the organizers pause the game and
 * renews the device's lock, which the server keeps for `LOCK_LEASE_MS` after its last request. The
 * game runs on Vercel's free plan for dozens of phones over a whole day, so not more often. Every
 * interval is jittered, so the phones of all teams do not ask the server at the same moment.
 */
export const PLAYER_POLL_MS = 30_000;

/**
 * A phone whose team plays on another one asks less often: it only waits until that phone lets go
 * of the lock, which happens after two minutes without a request at the earliest.
 */
export const LOCKED_POLL_MS = 60_000;

/**
 * A phone at the end still asks, as seldom as a locked one: the organizers may move the team back
 * or restart the game, and the phone has to follow. It has nothing to read meanwhile, so a minute
 * is soon enough, and a team that finished costs the server half as much as one playing.
 */
export const FINISHED_POLL_MS = LOCKED_POLL_MS;

/** After a failed request (no signal in the field) the next try comes soon. */
export const RETRY_MS = 10_000;

/** The nominal interval of the team's polls, or false for a device not logged in. */
export const refetchInterval = (view: PlayerView | null | undefined): number | false =>
  view == null
    ? false
    : view.status === 'finished'
      ? FINISHED_POLL_MS
      : view.status === 'locked'
        ? LOCKED_POLL_MS
        : PLAYER_POLL_MS;

/** What a poll needs to know of its query's state. */
export type PollState<T> = {
  readonly status: 'pending' | 'error' | 'success';
  readonly data: T | undefined;
  readonly dataUpdatedAt: number;
  readonly errorUpdatedAt: number;
};

/** The seed of a query's next poll: when it last got an answer or failed. */
export const pollSeed = (state: {
  readonly dataUpdatedAt: number;
  readonly errorUpdatedAt: number;
}): number => Math.max(state.dataUpdatedAt, state.errorUpdatedAt);

/** The jittered delay of the team's next poll, or false when it does not poll. */
export const statePoll = (state: PollState<PlayerView | null>): number | false => {
  const interval = state.status === 'error' ? RETRY_MS : refetchInterval(state.data);
  return interval === false ? false : jittered(interval, pollSeed(state));
};

/** The same delay the query runs on, as the span the waiting screen shows. */
export const nextCheck = (
  state: PollState<unknown>,
  delay: number | false,
): NextCheck | undefined => {
  if (delay === false) {
    return undefined;
  }

  const from = pollSeed(state);
  return { from, at: from + delay };
};

/** The jittered delay of the intro's next poll, or false once the teams can log in. */
export const introPoll = (
  state: PollState<{ readonly started: boolean; readonly closed: boolean }>,
): number | false =>
  state.data !== undefined && (!state.data.started || state.data.closed)
    ? jittered(PLAYER_POLL_MS, pollSeed(state))
    : false;
