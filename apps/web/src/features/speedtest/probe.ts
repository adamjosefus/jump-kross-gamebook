import { Context, Data, Effect, Layer } from 'effect';

import { megabitsPerSecond, type Outcome } from './model';

/**
 * The file the test downloads: random bytes, so no proxy on the way can compress it and the size
 * on the wire is the size measured. Served with `Cache-Control: no-store` (`scripts/build-vercel.ts`).
 */
export const SAMPLE_URL = '/speedtest/sample.bin';
export const SAMPLE_BYTES = 262_144;

/** A download that takes longer than this counts as failed: on foot, that is a dead spot. */
export const PROBE_TIMEOUT_MS = 15_000;

export interface ProbeResult {
  readonly outcome: Outcome;
  readonly httpStatus?: number;
  readonly bytes?: number;
  readonly ttfbMs?: number;
  readonly durationMs?: number;
  readonly mbps?: number;
}

class HttpFailure extends Data.TaggedError('HttpFailure')<{ readonly status: number }> {}
class NetworkFailure extends Data.TaggedError('NetworkFailure')<{ readonly cause: unknown }> {}

/** One download of the test file. Never fails: a failed download is a result too. */
export class Probe extends Context.Service<Probe, { readonly run: Effect.Effect<ProbeResult> }>()(
  'speedtest/Probe',
) {}

/** A query no cache has seen, so neither the browser nor anything on the way answers from one. */
const nonce = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const download = Effect.tryPromise({
  try: async (signal) => {
    const start = performance.now();
    const response = await fetch(`${SAMPLE_URL}?r=${nonce()}`, {
      cache: 'no-store',
      signal,
    });
    const ttfbMs = performance.now() - start;
    if (!response.ok) {
      // The body is dropped unread; the connection is free again for the next download.
      await response.body?.cancel();
      throw new HttpFailure({ status: response.status });
    }

    const bytes = (await response.arrayBuffer()).byteLength;
    const durationMs = performance.now() - start;
    return {
      outcome: 'ok',
      httpStatus: response.status,
      bytes,
      ttfbMs,
      durationMs,
      mbps: megabitsPerSecond(bytes, durationMs),
    } satisfies ProbeResult;
  },
  catch: (cause) => (cause instanceof HttpFailure ? cause : new NetworkFailure({ cause })),
});

export const FetchProbe = Layer.succeed(Probe, {
  run: Effect.suspend(() =>
    navigator.onLine
      ? download.pipe(
          Effect.timeout(PROBE_TIMEOUT_MS),
          Effect.catch((error) =>
            Effect.succeed<ProbeResult>(
              error._tag === 'HttpFailure'
                ? { outcome: 'http-error', httpStatus: error.status }
                : error._tag === 'TimeoutError'
                  ? { outcome: 'timeout' }
                  : { outcome: navigator.onLine ? 'network-error' : 'offline' },
            ),
          ),
        )
      : Effect.succeed<ProbeResult>({ outcome: 'offline' }),
  ),
});
