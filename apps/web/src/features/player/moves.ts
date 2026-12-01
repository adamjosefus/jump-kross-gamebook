import { isApiError, isTransient, MOVE_TIMEOUT_MS, READ_TIMEOUT_MS } from '@/lib/api';
import { RETRY_DELAYS_MS, retryDelay } from '@/lib/retry';

/**
 * How long a move may take in all, its tries and the waits between them included: by then the
 * player has long noticed, and the error with its message is more use than another wait.
 */
export const MOVE_DEADLINE_MS = 60_000;

/** A try with less time than this left before the deadline is not started. */
const MIN_TRY_MS = 5_000;

export interface MoveOptions<T extends { readonly revision: number }> {
  /** Sends the move once, giving up after `timeoutMs`. */
  readonly send: (timeoutMs: number) => Promise<T>;
  /** The team's state as the server has it now, or null when the device is logged out. */
  readonly fetchState: (timeoutMs: number) => Promise<T | null>;
  /** The revision the move was made at. */
  readonly expectedRevision: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sends a move, and again after a failure that may pass (no signal, no answer in time, a crashed
 * server). Each try gets at most the time left before the deadline, so the player waits for the
 * move no longer than `MOVE_DEADLINE_MS`, give or take the last check of the team's state.
 *
 * A move that reached the server while its answer got lost is not made twice: the server takes a
 * move only at the revision it was made at, so the retry is refused as a conflict. The team's
 * state then tells whether it moved on; if it did, that is the move's result. The organisers moving
 * the team at the same moment looks the same, and the team's new place is just as right to show.
 */
export const sendMove = async <T extends { readonly revision: number }>({
  send,
  fetchState,
  expectedRevision,
  sleep = wait,
  now = Date.now,
}: MoveOptions<T>): Promise<T> => {
  const started = now();
  const left = () => MOVE_DEADLINE_MS - (now() - started);
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await send(Math.min(MOVE_TIMEOUT_MS, left()));
    } catch (error) {
      if (attempt > 0 && isApiError(error, 'RevisionConflict')) {
        const timeoutMs = Math.min(READ_TIMEOUT_MS, Math.max(left(), MIN_TRY_MS));
        const state = await fetchState(timeoutMs).catch(() => null);
        if (state !== null && state.revision > expectedRevision) {
          return state;
        }

        throw error;
      }

      const delay = attempt < RETRY_DELAYS_MS.length ? retryDelay(attempt) : undefined;
      if (delay === undefined || !isTransient(error) || left() - delay < MIN_TRY_MS) {
        throw error;
      }

      await sleep(delay);
    }
  }
};
