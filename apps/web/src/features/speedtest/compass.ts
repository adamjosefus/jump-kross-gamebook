/**
 * The direction the top of the screen faces, in degrees clockwise from north, from the phone's
 * compass. Undefined until the phone reports one, and always on a computer without a compass.
 *
 * iOS gives the heading as `webkitCompassHeading`, but only after
 * `DeviceOrientationEvent.requestPermission()`, which must be called from a tap; so `enable` is
 * called synchronously in the click handler that starts measuring. Chromium on Android gives an
 * absolute `alpha` (counter-clockwise) in `deviceorientationabsolute`, with no permission.
 */

/** How much of each new reading goes into the shown heading; the compass jitters by degrees. */
const SMOOTHING = 0.25;
/** Readings closer than this to the shown heading do not redraw the track. */
const MIN_CHANGE_DEG = 2;

const normalize = (degrees: number) => ((degrees % 360) + 360) % 360;

/** The shortest signed turn from `from` to `to`, in -180…180. */
const turn = (from: number, to: number) => normalize(to - from + 180) - 180;

const screenAngle = () =>
  typeof screen !== 'undefined' && screen.orientation !== undefined ? screen.orientation.angle : 0;

const createCompass = () => {
  let heading: number | undefined;
  let smoothed: number | undefined;
  let enabled = false;
  const listeners = new Set<() => void>();

  const publish = (next: number | undefined) => {
    if (next === heading) {
      return;
    }

    heading = next;
    for (const listener of listeners) {
      listener();
    }
  };

  const onReading = (raw: number) => {
    // The heading of the top of the screen: a phone turned on its side faces 90° further.
    const reading = normalize(raw + screenAngle());
    smoothed =
      smoothed === undefined ? reading : normalize(smoothed + turn(smoothed, reading) * SMOOTHING);
    if (heading === undefined || Math.abs(turn(heading, smoothed)) >= MIN_CHANGE_DEG) {
      publish(Math.round(smoothed));
    }
  };

  const onOrientation = (event: Event) => {
    if (!(event instanceof DeviceOrientationEvent)) {
      return;
    }

    if ('webkitCompassHeading' in event && typeof event.webkitCompassHeading === 'number') {
      onReading(event.webkitCompassHeading);
    } else if (event.absolute && event.alpha !== null) {
      onReading(360 - event.alpha);
    }
  };

  const listen = () => {
    // Android gives an absolute heading only in its own event; iOS only in the plain one.
    window.addEventListener('deviceorientationabsolute', onOrientation);
    window.addEventListener('deviceorientation', onOrientation);
  };

  return {
    getHeading: () => heading,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    enable: () => {
      if (enabled || typeof DeviceOrientationEvent === 'undefined') {
        return;
      }

      enabled = true;
      // Events come only once allowed; where nothing asks (Android), they come at once.
      listen();
      if (
        'requestPermission' in DeviceOrientationEvent &&
        typeof DeviceOrientationEvent.requestPermission === 'function'
      ) {
        // Called on its class, as Safari requires, and right away, while the tap allows it.
        Promise.resolve(DeviceOrientationEvent.requestPermission()).catch(() => {});
      }
    },
    disable: () => {
      enabled = false;
      window.removeEventListener('deviceorientationabsolute', onOrientation);
      window.removeEventListener('deviceorientation', onOrientation);
      smoothed = undefined;
      publish(undefined);
    },
  };
};

export const compass = createCompass();
