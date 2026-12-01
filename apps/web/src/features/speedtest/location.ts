import { Context, Data, Effect, Layer, type Scope } from 'effect';

export interface Fix {
  readonly lat: number;
  readonly lon: number;
  readonly accuracyM: number;
  /**
   * When the page received the fix (epoch ms, the phone's clock). Not `position.timestamp`: on
   * Android that can come from the location provider's clock, and a phone whose own clock is off
   * by more than `MAX_FIX_AGE_MS` would then find every fix too old, or none old enough. The watch
   * asks for no cached fixes (`maximumAge: 0`), so a fix is as new as its arrival.
   */
  readonly at: number;
}

/**
 * A fix older than this no longer says where the phone is. In a tunnel or a building the watch
 * goes quiet, and its last fix would otherwise pin a whole stretch of the walk to one point.
 */
export const MAX_FIX_AGE_MS = 30_000;

/** `fix` when it is recent enough at `now` (epoch ms) to stand for where the phone is. */
export const freshFix = (fix: Fix | undefined, now: number): Fix | undefined =>
  fix !== undefined && now - fix.at <= MAX_FIX_AGE_MS ? fix : undefined;

/** The person refused the location, or the browser cannot give one at all. */
export class LocationDenied extends Data.TaggedError('LocationDenied')<{
  readonly reason: 'denied' | 'unsupported';
}> {}

/** The newest fix of a running watch, and a way to hear about the next ones. */
export interface Watch {
  readonly latest: () => Fix | undefined;
}

/**
 * Follows the phone's position while the scope is open. It is asked for only from the action that
 * starts a measurement, so the browser's permission prompt appears after the tap on the button and
 * never on its own when the page opens. It waits for the first answer: a refusal fails, any other
 * trouble (no fix yet, a timeout) lets the measurement start without a position.
 */
export class Location extends Context.Service<
  Location,
  {
    readonly watch: (
      onFix: (fix: Fix) => void,
    ) => Effect.Effect<Watch, LocationDenied, Scope.Scope>;
  }
>()('speedtest/Location') {}

const toFix = (position: GeolocationPosition): Fix => ({
  lat: position.coords.latitude,
  lon: position.coords.longitude,
  accuracyM: position.coords.accuracy,
  at: Date.now(),
});

export const BrowserLocation = Layer.succeed(Location, {
  watch: (onFix) =>
    Effect.gen(function* () {
      let latest: Fix | undefined;
      const record = (position: GeolocationPosition) => {
        latest = toFix(position);
        onFix(latest);
      };

      if (!('geolocation' in navigator)) {
        return yield* new LocationDenied({ reason: 'unsupported' });
      }

      // `acquireRelease` runs the acquisition uninterruptibly; the wait for the first answer must
      // stay interruptible, or „Zrušit“ would hang as long as the browser leaves the prompt open.
      yield* Effect.acquireRelease(
        Effect.callback<number, LocationDenied>((resume) => {
          let settled = false;
          const id = navigator.geolocation.watchPosition(
            (position) => {
              record(position);
              if (!settled) {
                settled = true;
                resume(Effect.succeed(id));
              }
            },
            (error) => {
              if (settled) {
                return;
              }

              settled = true;
              if (error.code === error.PERMISSION_DENIED) {
                navigator.geolocation.clearWatch(id);
                resume(Effect.fail(new LocationDenied({ reason: 'denied' })));
              } else {
                resume(Effect.succeed(id));
              }
            },
            { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
          );
          // Interrupted while waiting for the first answer: the watch goes with it.
          return Effect.sync(() => navigator.geolocation.clearWatch(id));
        }).pipe(Effect.interruptible),
        (id) => Effect.sync(() => navigator.geolocation.clearWatch(id)),
      );

      return { latest: () => latest } satisfies Watch;
    }),
});
