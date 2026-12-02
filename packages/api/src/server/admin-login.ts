import { Context, Effect, Layer } from 'effect';

import { Unauthorized } from '../api.ts';
import { ServerConfig } from './config.ts';
import { Store } from './store.ts';
import { createAdminToken, secretsEqual } from './tokens.ts';

/**
 * After this many logins from one address without a success, each further try waits twice as long
 * as the one before (4 s, 8 s, 16 s, …, at most five minutes). On serverless, a pause inside the
 * request alone would not slow down parallel guesses, so the count lives in the store.
 */
const FREE_FAILURES = 3;
const LOGIN_LOCKOUT_BASE_MS = 2000;
const LOGIN_LOCKOUT_MAX_MS = 5 * 60 * 1000;

/** How long after the last counted login the address waits, by the logins counted. */
const lockoutMs = (failures: number) =>
  failures < FREE_FAILURES
    ? 0
    : Math.min(LOGIN_LOCKOUT_BASE_MS * 2 ** (failures - FREE_FAILURES + 1), LOGIN_LOCKOUT_MAX_MS);

/** The admin's login by password, with the lockout of an address that keeps guessing. */
export class AdminLogin extends Context.Service<AdminLogin>()('gamebook/AdminLogin', {
  make: Effect.gen(function* () {
    const store = yield* Store;
    const config = yield* ServerConfig;

    /**
     * Counts the login from `key` unless the address is locked out; the ms it still waits, or 0
     * when the login was counted. The count is checked and raised in one write of the store, so of
     * logins sent at once only as many get through as the lockout lets: one that finds the count
     * raised meanwhile reads it again. Each round counts one of them, so this ends.
     */
    const countAttempt = Effect.fn('AdminLogin.countAttempt')(function* (key: string) {
      for (;;) {
        const seen = yield* store.adminFailures(key);
        const lockedFor =
          seen === undefined ? 0 : seen.lastAt.getTime() + lockoutMs(seen.failures) - Date.now();
        if (lockedFor > 0) {
          return lockedFor;
        }

        if (yield* store.countAdminAttempt(key, seen)) {
          return 0;
        }
      }
    });

    /**
     * Checks the password of a login from `key` (the client's address) and returns the admin's
     * token. The login is counted before the password is compared and the count is cleared on
     * success, so a wrong password stays counted whatever else happens.
     */
    const login = Effect.fn('AdminLogin.login')(function* (key: string, password: string) {
      const lockedFor = yield* countAttempt(key);
      if (lockedFor > 0) {
        return yield* new Unauthorized({
          message: `Příliš mnoho pokusů. Zkuste to za ${Math.ceil(lockedFor / 1000)} s.`,
        });
      }

      if (!secretsEqual(config.adminPassword, password)) {
        yield* Effect.sleep('600 millis');
        return yield* new Unauthorized({ message: 'Špatné heslo.' });
      }

      yield* store.clearAdminFailures(key);
      return yield* Effect.promise(() => createAdminToken(config));
    });

    return { login };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make);
}
