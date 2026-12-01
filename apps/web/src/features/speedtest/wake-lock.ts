import { Effect } from 'effect';

/**
 * Keeps the screen on while the scope is open: with the screen off the browser suspends the page,
 * and with it the timer and the location. The browser drops the lock whenever the page is hidden,
 * so it is asked for again each time the page comes back. Where there is no Wake Lock API (older
 * iOS), nothing happens and the page says to keep the screen on.
 */
export const keepScreenOn = Effect.acquireRelease(
  Effect.sync(() => {
    let sentinel: WakeLockSentinel | undefined;
    let closed = false;
    const request = () => {
      if (closed || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) {
        return;
      }

      navigator.wakeLock
        .request('screen')
        .then((lock) => {
          if (closed) {
            void lock.release();
          } else {
            sentinel = lock;
          }
        })
        .catch(() => {});
    };

    document.addEventListener('visibilitychange', request);
    request();
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', request);
      void sentinel?.release().catch(() => {});
    };
  }),
  (release) => Effect.sync(release),
);
