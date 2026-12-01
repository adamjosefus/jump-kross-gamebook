import { Effect, Fiber, Layer, ManagedRuntime, Schedule } from 'effect';

import { compass } from './compass';
import { type Fix, freshFix, Location, BrowserLocation } from './location';
import type { Sample, Session } from './model';
import { FetchProbe, Probe } from './probe';
import { LocalSampleStore, SampleStore } from './sample-store';
import { screenLock } from './screen-lock';

/** The pause between the end of one download and the start of the next. */
export const INTERVAL = '5 seconds';

/**
 * How long one run measures before it stops by itself. A phone left on a charger would otherwise
 * download about 180 MB an hour for days, and the game shares the hosting plan's monthly transfer.
 */
export const MAX_RUN_HOURS = 3;

export type Phase =
  /** Reading what the phone kept. */
  | 'loading'
  /** Nothing kept: what the test does and the button to start. */
  | 'intro'
  /** A measurement was left running (a reload, a closed tab): go on, or start again. */
  | 'resume'
  /** Waiting for the location permission after the tap. */
  | 'starting'
  | 'running'
  | 'stopped';

export interface State {
  readonly phase: Phase;
  readonly session: Session | undefined;
  readonly samples: readonly Sample[];
  /**
   * The newest position while measuring, as long as it is fresh (`MAX_FIX_AGE_MS`). Checked again
   * with every download, so a watch that went quiet leaves it empty.
   */
  readonly fix: Fix | undefined;
  /** A download is under way right now. */
  readonly measuring: boolean;
  readonly locationError: 'denied' | 'unsupported' | undefined;
  /** The phone stopped keeping samples; they stay in memory until exported. */
  readonly storageFailed: boolean;
}

const INITIAL: State = {
  phase: 'loading',
  session: undefined,
  samples: [],
  fix: undefined,
  measuring: false,
  locationError: undefined,
  storageFailed: false,
};

const runtime = ManagedRuntime.make(Layer.mergeAll(BrowserLocation, FetchProbe, LocalSampleStore));

interface ConnectionInfo {
  readonly type?: string;
  readonly effectiveType?: string;
}

const connection = (): ConnectionInfo | undefined =>
  (navigator as Navigator & { readonly connection?: ConnectionInfo }).connection;

/** Whether the browser says the phone is on Wi-Fi; only Chromium on Android knows. */
export const onWifi = () => connection()?.type === 'wifi';

const now = () => new Date().toISOString();

/** Waits until the page is in view; at once when it is. */
const untilVisible = Effect.callback<void>((resume) => {
  const onChange = () => {
    if (document.visibilityState === 'visible') {
      document.removeEventListener('visibilitychange', onChange);
      resume(Effect.void);
    }
  };

  document.addEventListener('visibilitychange', onChange);
  // Already in view: done at once, through the same path.
  onChange();
  return Effect.sync(() => document.removeEventListener('visibilitychange', onChange));
});

/**
 * The measurement, held outside React so it keeps running whatever the page renders. The page
 * reads `getState` through `useSyncExternalStore` and calls the actions.
 */
const createController = () => {
  let state = INITIAL;
  const listeners = new Set<() => void>();
  let fiber: Fiber.Fiber<unknown, unknown> | undefined;
  /** When the page was last hidden (epoch ms); 0 while it has not been. */
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
      hiddenAt = Date.now();
    }
  });

  const set = (patch: Partial<State>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener();
    }
  };

  /**
   * Where a run that did not start goes back to („Zrušit“, a refused location): the stopped
   * measurement it was to go on from, the kept samples, or the start.
   */
  const idlePhase = (): Phase =>
    state.session?.status === 'stopped' ? 'stopped' : state.samples.length > 0 ? 'resume' : 'intro';

  /** A write that fails marks the storage as failed and goes on: the samples stay in memory. */
  const keep = <E>(write: Effect.Effect<void, E>) =>
    write.pipe(Effect.catch(() => Effect.sync(() => set({ storageFailed: true }))));

  const measureOnce = (session: Session, latest: () => Fix | undefined) =>
    Effect.gen(function* () {
      const store = yield* SampleStore;
      const probe = yield* Probe;
      // A hidden page is suspended or throttled (a locked phone, another app): a download then
      // fails or stretches over the pause, and would mark a dead spot where the signal was fine.
      // The loop waits for the page to come back, and a download the page was hidden during is
      // dropped.
      yield* untilVisible;
      const startedAt = Date.now();
      const fix = freshFix(latest(), startedAt);
      const info = connection();
      set({ measuring: true, fix });
      const result = yield* probe.run;
      if (document.visibilityState !== 'visible' || hiddenAt >= startedAt) {
        set({ measuring: false, fix: freshFix(latest(), Date.now()) });
        return;
      }

      const sample: Sample = {
        id: `${startedAt.toString(36)}-${crypto.randomUUID().slice(0, 8)}`,
        sessionId: session.id,
        startedAt: new Date(startedAt).toISOString(),
        position:
          fix === undefined
            ? null
            : {
                lat: fix.lat,
                lon: fix.lon,
                accuracyM: fix.accuracyM,
                ageMs: Math.max(0, startedAt - fix.at),
              },
        ...result,
        ...(info?.type === undefined ? {} : { connectionType: info.type }),
        ...(info?.effectiveType === undefined ? {} : { effectiveType: info.effectiveType }),
      };
      set({
        measuring: false,
        samples: [...state.samples, sample],
        fix: freshFix(latest(), Date.now()),
      });
      yield* keep(store.append(sample));
    });

  const measure = (session: Session) =>
    Effect.gen(function* () {
      const location = yield* Location;
      const store = yield* SampleStore;
      const watch = yield* location.watch((fix) => set({ fix: freshFix(fix, Date.now()) }));
      yield* keep(store.saveSession(session));
      set({ phase: 'running', session, locationError: undefined });
      yield* measureOnce(session, watch.latest).pipe(
        Effect.repeat(Schedule.spaced(INTERVAL)),
        Effect.timeoutOption(`${MAX_RUN_HOURS} hours`),
      );
    }).pipe(
      Effect.scoped,
      // The loop only ends at the time limit; the location watch is closed by now.
      Effect.andThen(Effect.promise(() => finish('time-limit'))),
      Effect.catchTag('LocationDenied', (error) =>
        Effect.sync(() => {
          screenLock.disable();
          compass.disable();
          set({ phase: idlePhase(), locationError: error.reason });
        }),
      ),
      Effect.ensuring(Effect.sync(() => set({ measuring: false, fix: undefined }))),
    );

  const halt = async () => {
    const running = fiber;
    fiber = undefined;
    if (running !== undefined) {
      await runtime.runPromise(Fiber.interrupt(running));
    }
  };

  /** Ends the run: the screen and the compass are let go and the session is kept as stopped. */
  const finish = async (stoppedBy: NonNullable<Session['stoppedBy']>) => {
    screenLock.disable();
    compass.disable();
    const session: Session | undefined =
      state.session === undefined
        ? undefined
        : { ...state.session, status: 'stopped', endedAt: now(), stoppedBy };
    if (session !== undefined) {
      await runtime.runPromise(
        Effect.gen(function* () {
          const store = yield* SampleStore;
          yield* keep(store.saveSession(session));
        }),
      );
    }

    set({ phase: 'stopped', session });
  };

  const launch = (session: Session) => {
    set({ phase: 'starting', locationError: undefined });
    // Two quick taps must not leave a measurement running that nothing can stop.
    const previous = fiber;
    if (previous !== undefined) {
      runtime.runFork(Fiber.interrupt(previous));
    }

    fiber = runtime.runFork(measure(session));
  };

  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Reads what the phone kept; once, when the page opens. Never asks for the location. */
    load: async () => {
      if (state.phase !== 'loading') {
        return;
      }

      const loaded = await runtime.runPromise(
        Effect.gen(function* () {
          const store = yield* SampleStore;
          return yield* store.load;
        }).pipe(
          Effect.catch(() =>
            Effect.succeed({ session: undefined, samples: [] as readonly Sample[] }),
          ),
        ),
      );
      const { session, samples } = loaded;
      set({
        session,
        samples,
        phase:
          session === undefined
            ? samples.length > 0
              ? 'resume'
              : 'intro'
            : session.status === 'running'
              ? 'resume'
              : 'stopped',
      });
    },
    /** A new measurement; what was kept before is dropped. */
    start: async () => {
      // Synchronously, while the tap still lets a video start and the compass be allowed.
      screenLock.enable();
      compass.enable();
      // At once, so the start button is gone before a second tap can reach it.
      set({ phase: 'starting', locationError: undefined });
      await halt();
      await runtime.runPromise(
        Effect.gen(function* () {
          const store = yield* SampleStore;
          yield* keep(store.clear);
        }),
      );
      set({ session: undefined, samples: [], storageFailed: false });
      // „Zrušit“ came while the old data was being cleared: nothing is started.
      if (state.phase !== 'starting') {
        return;
      }

      launch({ id: crypto.randomUUID(), startedAt: now(), status: 'running' });
    },
    /** Goes on with the kept measurement. */
    resume: () => {
      screenLock.enable();
      compass.enable();
      // A run that stopped (at the time limit) goes on: it is running again, not ended.
      const {
        endedAt: _endedAt,
        stoppedBy: _stoppedBy,
        ...kept
      } = state.session ?? {
        id: crypto.randomUUID(),
        startedAt: now(),
      };
      launch({ ...kept, status: 'running' });
    },
    /** Gives up waiting for the location; what the phone kept stays. */
    cancel: async () => {
      await halt();
      screenLock.disable();
      compass.disable();
      set({ phase: idlePhase() });
    },
    stop: async () => {
      await halt();
      await finish('user');
    },
    reset: async () => {
      await halt();
      screenLock.disable();
      compass.disable();
      await runtime.runPromise(
        Effect.gen(function* () {
          const store = yield* SampleStore;
          yield* keep(store.clear);
        }),
      );
      set({ ...INITIAL, phase: 'intro' });
    },
  };
};

export const controller = createController();
export type Controller = typeof controller;
