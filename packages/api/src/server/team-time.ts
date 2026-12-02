import type { PauseRow } from './store.ts';

/**
 * How much of `from`–`to` (ms since the epoch) the game was closed; a running pause lasts till
 * `now`. Pauses that overlap (two closings of the game at once, from before only one pause could
 * run) count their common time once.
 */
export const pausedMs = (
  from: number,
  to: number,
  pauses: readonly PauseRow[],
  now: number,
): number =>
  pauses
    .map((pause) => ({
      start: Math.max(pause.startedAt.getTime(), from),
      end: Math.min(pause.endedAt?.getTime() ?? now, to),
    }))
    .filter(({ start, end }) => end > start)
    .toSorted((first, second) => first.start - second.start)
    .reduce(
      // `covered` is where the pauses counted so far end; only what lies beyond it is added.
      ({ sum, covered }, { start, end }) => ({
        sum: sum + Math.max(0, end - Math.max(start, covered)),
        covered: Math.max(covered, end),
      }),
      { sum: 0, covered: -Infinity },
    ).sum;

/** The time the clock ran from `from` to `to`: all of it but the pauses. */
export const runningMs = (
  from: number,
  to: number,
  pauses: readonly PauseRow[],
  now: number,
): number => Math.max(0, to - from - pausedMs(from, to, pauses, now));
