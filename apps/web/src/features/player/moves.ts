import { isApiError, isTransient } from '@/lib/api';
import { RETRY_DELAYS_MS, retryDelay } from '@/lib/retry';

/**
 * A move is not sent again once this much time has passed since the player made it: by then the
 * player has long noticed, and the error with its message is more use than another wait.
 */
export const MOVE_DEADLINE_MS = 60_000;

export interface MoveOptions<T extends { readonly revision: number }> {
  /** Sends the move once. */
  readonly send: () => Promise<T>;
  /** The team's state as the server has it now; null when the device is logged out. */
  readonly fetchState: () => Promise<T | null>;
  /** The revision the move was made at. */
  readonly expectedRevision: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sends a move, and again after a failure that may pass (no signal, no answer in time, a crashed
 * server). A move that reached the server while its answer got lost is not made twice: the server
 * takes a move only at the revision it was made at, so the retry is refused as a conflict. The
 * team's state then tells whether it moved on; if it did, that is the move's result. Another
 * device of the team moving at the same moment looks the same, and its result is just as right
 * to show.
 */
export const sendMove = async <T extends { readonly revision: number }>({
  send,
  fetchState,
  expectedRevision,
  sleep = wait,
  now = Date.now,
}: MoveOptions<T>): Promise<T> => {
  const started = now();
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      if (attempt > 0 && isApiError(error, 'RevisionConflict')) {
        const state = await fetchState().catch(() => null);
        if (state !== null && state.revision > expectedRevision) {
          return state;
        }

        throw error;
      }

      const delay = RETRY_DELAYS_MS[attempt];
      if (
        delay === undefined ||
        !isTransient(error) ||
        now() - started + delay > MOVE_DEADLINE_MS
      ) {
        throw error;
      }

      await sleep(retryDelay(attempt));
    }
  }
};
