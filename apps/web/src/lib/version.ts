declare const __APP_VERSION__: string | undefined;

/** When and from what commit the app was built, e.g. `26-11-14-05-2d4aefd`; set by Vite. */
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** The version the page last reloaded for; kept across the reload, so it reloads only once. */
const RELOADED_FOR = 'reloaded-for-version';

/** The build the API last named, when it is another than this page's. */
let serverVersion: string | undefined;

/** Notes the build the API names in its answer (the `x-app-version` header). */
export const noteServerVersion = (version: string | null) => {
  serverVersion =
    version === null || version === '' || version === APP_VERSION || APP_VERSION === 'dev'
      ? undefined
      : version;
};

/**
 * Loads the page again when the API runs a newer build than the page, so a phone that kept the
 * game open since before a deploy gets the new app too. Called only at moments that do not tear
 * the player out of reading. If the reload does not bring the new build (a cache in the way), the
 * page does not try again for the same version.
 */
export const reloadIfOutdated = () => {
  if (serverVersion === undefined) {
    return;
  }

  try {
    if (sessionStorage.getItem(RELOADED_FOR) === serverVersion) {
      return;
    }

    sessionStorage.setItem(RELOADED_FOR, serverVersion);
  } catch {
    // Without the storage a reload could repeat; staying on the old build is the lesser harm.
    return;
  }

  window.location.reload();
};
