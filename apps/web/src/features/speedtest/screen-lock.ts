import keepAwakeVideo from './keep-awake.mp4';

/**
 * How the screen is kept on: the Wake Lock API, a looping video as the fallback, or nothing.
 */
export type ScreenLockMode = 'wake-lock' | 'video' | 'none';

/**
 * Keeps the screen from turning off while measuring: with the screen off the browser suspends the
 * page, and with it the timer and the location.
 *
 * The Wake Lock API does it where it works (Chromium, Safari 16.4+). Where it is missing or
 * refused (older iOS, an installed web app on iOS before 18.4), the fallback is the trick known
 * from NoSleep.js and recipe sites: a tiny muted video playing in a loop, which the phone treats
 * as something being watched. A video may start only from a tap, so `enable` must be called
 * synchronously in the click handler, before anything is awaited.
 *
 * The browser drops the wake lock and pauses the video whenever the page is hidden, so both are
 * asked for again each time the page comes back.
 */
const createScreenLock = () => {
  let enabled = false;
  /**
   * Counts `disable` calls. A wake lock arrives asynchronously; one asked for before „Zrušit“ and a
   * new start must not be kept as the current lock, or the one it replaced is never released and
   * the screen stays on after the measurement ends.
   */
  let generation = 0;
  let mode: ScreenLockMode = 'none';
  let sentinel: WakeLockSentinel | undefined;
  let video: HTMLVideoElement | undefined;
  const listeners = new Set<() => void>();

  const setMode = (next: ScreenLockMode) => {
    if (next !== mode) {
      mode = next;
      for (const listener of listeners) {
        listener();
      }
    }
  };

  const playVideo = () => {
    if (video === undefined) {
      // Created in place, as the DOM API requires; it never enters the layout.
      video = document.createElement('video');
      video.src = keepAwakeVideo;
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('aria-hidden', 'true');
      video.style.cssText =
        'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0';
      document.body.append(video);
    }

    video.play().then(
      () => {
        if (enabled && mode !== 'wake-lock') {
          setMode('video');
        }
      },
      () => {
        if (enabled && mode !== 'wake-lock') {
          setMode('none');
        }
      },
    );
  };

  const stopVideo = () => {
    video?.pause();
    video?.remove();
    video = undefined;
  };

  const acquire = () => {
    if (!enabled || document.visibilityState !== 'visible') {
      return;
    }

    if (!('wakeLock' in navigator)) {
      playVideo();
      return;
    }

    // The video starts too, while the tap still allows it, and stops once the wake lock holds;
    // a refused wake lock (an iOS home screen app) keeps it playing.
    playVideo();
    const askedIn = generation;
    navigator.wakeLock.request('screen').then(
      (lock) => {
        // Disabled since, or another request already holds the screen (the page came back into
        // view twice): this lock is surplus.
        if (!enabled || askedIn !== generation || sentinel !== undefined) {
          void lock.release().catch(() => {});
          return;
        }

        sentinel = lock;
        stopVideo();
        setMode('wake-lock');
        lock.addEventListener('release', () => {
          if (sentinel !== lock) {
            return;
          }

          sentinel = undefined;
          // The lock is gone, whatever the reason: the page was hidden, or Android dropped it with
          // the page in view (battery saver, a system dialog). The badge must not go on claiming
          // the screen stays on until a new lock or the video holds it. A page in view asks again
          // at once, with the muted video as the fallback, which may play without a tap; a hidden
          // page asks when it comes back.
          setMode('none');
          if (enabled && document.visibilityState === 'visible') {
            acquire();
          }
        });
      },
      () => {},
    );
  };

  const onVisibility = () => {
    if (document.visibilityState === 'visible') {
      acquire();
    }
  };

  return {
    getMode: () => mode,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Call from the tap that starts measuring; calling it again while enabled does nothing. */
    enable: () => {
      if (enabled) {
        return;
      }

      enabled = true;
      document.addEventListener('visibilitychange', onVisibility);
      acquire();
    },
    disable: () => {
      enabled = false;
      generation += 1;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release().catch(() => {});
      sentinel = undefined;
      stopVideo();
      setMode('none');
    },
  };
};

export const screenLock = createScreenLock();
