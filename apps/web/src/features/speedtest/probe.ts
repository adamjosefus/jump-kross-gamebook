import { Context, Data, Effect, Layer } from 'effect';

import { type Outcome, transferMbps } from './model';

/**
 * The file the test downloads: random bytes, so no proxy on the way can compress it and the size
 * on the wire is the size measured. Served with `Cache-Control: no-store` (`scripts/build-vercel.ts`).
 */
export const SAMPLE_URL = '/speedtest/sample.bin';
/**
 * The size of the test file. A body of any other size is not the file: the SPA fallback answers a
 * missing file with index.html and status 200, and its few kilobytes must not count as a speed.
 */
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

/** The fields of a `PerformanceResourceTiming` the probe reads. */
export interface NetworkTiming {
  readonly startTime: number;
  readonly requestStart: number;
  readonly responseStart: number;
  readonly responseEnd: number;
}

export interface DownloadTimings {
  /** From the request to the response headers: the round trip. */
  readonly ttfbMs: number;
  /** The whole download, connection set-up included. */
  readonly durationMs: number;
  /** From the response headers to the last byte: the time the speed is computed from. */
  readonly transferMs: number;
}

/**
 * The times of one download, from the browser's Resource Timing when it has them. Those are taken
 * by the network stack, so a busy main thread does not shift them: the moment `fetch` resolves in
 * JavaScript can come long after the headers arrived, while the body keeps streaming in, and the
 * body would then look faster than it was. Without an entry (or with zeros, which a browser gives
 * when it hides the details), the times measured in JavaScript are used instead.
 *
 * The transfer is measured from `responseStart`, never as the duration less the round trip: a new
 * connection (after a cell handover or a pause) spends hundreds of milliseconds on DNS, TCP and TLS
 * before `requestStart`, and that time would count as a slow body.
 */
export const downloadTimings = (
  entry: NetworkTiming | undefined,
  measured: { readonly ttfbMs: number; readonly durationMs: number },
): DownloadTimings =>
  entry === undefined || entry.responseStart <= 0 || entry.responseEnd < entry.responseStart
    ? { ...measured, transferMs: measured.durationMs - measured.ttfbMs }
    : {
        ttfbMs:
          entry.responseStart - (entry.requestStart > 0 ? entry.requestStart : entry.startTime),
        durationMs: entry.responseEnd - entry.startTime,
        transferMs: entry.responseEnd - entry.responseStart,
      };

/** A query no cache has seen, so neither the browser nor anything on the way answers from one. */
const nonce = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const download = Effect.tryPromise({
  try: async (signal) => {
    const url = new URL(`${SAMPLE_URL}?r=${nonce()}`, window.location.href).href;
    const start = performance.now();
    const response = await fetch(url, { cache: 'no-store', signal });
    const measuredTtfbMs = performance.now() - start;
    if (!response.ok) {
      // The body is dropped unread; the connection is free again for the next download.
      await response.body?.cancel();
      throw new HttpFailure({ status: response.status });
    }

    const bytes = (await response.arrayBuffer()).byteLength;
    const measuredDurationMs = performance.now() - start;
    if (bytes !== SAMPLE_BYTES) {
      throw new HttpFailure({ status: response.status });
    }

    const entry = performance
      .getEntriesByName(url, 'resource')
      .findLast((candidate) => candidate instanceof PerformanceResourceTiming);
    // The buffer holds 250 entries by default; one download every 10 seconds fills it in about
    // 40 minutes, and then the browser drops the new ones.
    performance.clearResourceTimings();
    const { ttfbMs, durationMs, transferMs } = downloadTimings(entry, {
      ttfbMs: measuredTtfbMs,
      durationMs: measuredDurationMs,
    });
    return {
      outcome: 'ok',
      httpStatus: response.status,
      bytes,
      ttfbMs,
      durationMs,
      mbps: transferMbps(bytes, transferMs),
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
