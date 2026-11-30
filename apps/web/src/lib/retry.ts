import { jittered } from '@/features/player/poll';

import { isTransient } from './api';

/**
 * How long to wait before sending a failed request again, one entry per retry. Short, since a
 * dropped packet or a busy cell is often gone a second later; jittered, so the phones that lost
 * the signal together do not all come back at the same moment.
 */
export const RETRY_DELAYS_MS = [1_000, 3_000] as const;

/** The jittered delay before the retry after `failures` failed tries (0 for the first retry). */
export const retryDelay = (failures: number): number =>
  jittered(
    RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)] ?? 0,
    Date.now() + failures,
  );

/** Whether a query that failed `failures` times so far is tried again: only a passing failure. */
export const shouldRetry = (failures: number, error: unknown): boolean =>
  failures < RETRY_DELAYS_MS.length && isTransient(error);
