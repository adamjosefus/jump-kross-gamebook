import { Context, Data, Effect, Layer } from 'effect';

import type { Sample, Session } from './model';

/** The phone did not keep a write: storage is full, blocked or missing (a private window). */
export class StorageError extends Data.TaggedError('StorageError')<{ readonly cause: unknown }> {}

/**
 * Where the measurement survives a reload or a closed tab: localStorage on the phone, never the
 * server. An hour's walk is some 720 samples of about 300 bytes, far below the few megabytes the
 * browser allows. Every sample has a key of its own, so an append writes one small value however
 * long the walk; nothing is rewritten.
 */
export class SampleStore extends Context.Service<
  SampleStore,
  {
    readonly load: Effect.Effect<
      { readonly session: Session | undefined; readonly samples: readonly Sample[] },
      StorageError
    >;
    readonly saveSession: (session: Session) => Effect.Effect<void, StorageError>;
    readonly append: (sample: Sample) => Effect.Effect<void, StorageError>;
    readonly clear: Effect.Effect<void, StorageError>;
  }
>()('speedtest/SampleStore') {}

const SESSION_KEY = 'speedtest:session';
const SAMPLE_PREFIX = 'speedtest:sample:';

const attempt = <T>(run: () => T) =>
  Effect.try({ try: run, catch: (cause) => new StorageError({ cause }) });

const parse = (text: string | null): unknown => {
  if (text === null) {
    return undefined;
  }

  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

/** What this page wrote; anything else under its keys (an older shape, a broken value) is skipped. */
const isSample = (value: unknown): value is Sample =>
  isObject(value) &&
  typeof value['id'] === 'string' &&
  typeof value['startedAt'] === 'string' &&
  typeof value['outcome'] === 'string' &&
  (value['position'] === null || isObject(value['position']));

const isSession = (value: unknown): value is Session =>
  isObject(value) &&
  typeof value['id'] === 'string' &&
  (value['status'] === 'running' || value['status'] === 'stopped');

const sampleKeys = () => {
  const keys: string[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(SAMPLE_PREFIX) === true) {
      keys.push(key);
    }
  }

  return keys;
};

const byStart = (first: Sample, second: Sample) => first.startedAt.localeCompare(second.startedAt);

export const LocalSampleStore = Layer.succeed(SampleStore, {
  load: attempt(() => ({
    session: ((session) => (isSession(session) ? session : undefined))(
      parse(localStorage.getItem(SESSION_KEY)),
    ),
    samples: sampleKeys()
      .flatMap((key) => {
        const sample = parse(localStorage.getItem(key));
        return isSample(sample) ? [sample] : [];
      })
      .toSorted(byStart),
  })),
  saveSession: (session) =>
    attempt(() => localStorage.setItem(SESSION_KEY, JSON.stringify(session))),
  append: (sample) =>
    attempt(() => localStorage.setItem(SAMPLE_PREFIX + sample.id, JSON.stringify(sample))),
  clear: attempt(() => {
    for (const key of sampleKeys()) {
      localStorage.removeItem(key);
    }

    localStorage.removeItem(SESSION_KEY);
  }),
});
