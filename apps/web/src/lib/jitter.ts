/** How far a delay may land from its nominal length, as a share of it, either way. */
const JITTER = 0.2;

/** Maps a number to a well-spread fraction in [0, 1). */
const spread = (seed: number): number => {
  let hash = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 2 ** 32;
};

/**
 * Spreads the requests of all phones over time, so they do not hit the server in lockstep, above
 * all when they all retry after the same outage. The same seed gives the same delay: a poll seeded
 * with the time of its query's last answer keeps its delay across re-renders, which would
 * otherwise restart the timer with a new delay each time, and changes with every request, which
 * differs from phone to phone.
 */
export const jittered = (ms: number, seed: number): number =>
  Math.round(ms * (1 + JITTER * (2 * spread(seed) - 1)));
