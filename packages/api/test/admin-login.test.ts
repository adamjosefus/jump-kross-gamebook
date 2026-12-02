import { Effect, Layer } from 'effect';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AdminLogin } from '../src/server/admin-login.ts';
import { ServerConfig, type ServerConfigShape } from '../src/server/config.ts';
import { Store, type StoreShape } from '../src/server/store.ts';
import { verifyAdminToken } from '../src/server/tokens.ts';
import { storeBackends } from './stores.ts';

const config: ServerConfigShape = {
  adminPassword: 'heslo',
  qrSecret: 'qr-secret',
  sessionSecret: 'session-secret',
  insecureCookies: true,
};

describe.each(storeBackends())('admin login on the $name', (backend) => {
  let store: StoreShape;
  beforeAll(() => backend.setup());
  afterAll(() => backend.teardown());
  beforeEach(async () => {
    store = await backend.open();
  });

  /** The login's token, or the message it was refused with. */
  const login = (key: string, password: string) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const adminLogin = yield* AdminLogin;
        return yield* adminLogin.login(key, password);
      }).pipe(
        Effect.map((token) => ({ token })),
        Effect.catchTag('Unauthorized', ({ message }) => Effect.succeed({ message })),
        Effect.provide(
          AdminLogin.layer.pipe(
            Layer.provide(Layer.succeed(Store, store)),
            Layer.provide(Layer.succeed(ServerConfig, config)),
          ),
        ),
      ),
    );

  it('checks only as many of the guesses sent at once as the lockout lets through', async () => {
    const answers = await Promise.all(Array.from({ length: 30 }, () => login('1.2.3.4', 'wrong')));
    const messages = answers.map((answer) => ('message' in answer ? answer.message : 'token'));
    expect(messages.filter((message) => message === 'Špatné heslo.')).toHaveLength(3);
    expect(messages.filter((message) => message.startsWith('Příliš mnoho pokusů'))).toHaveLength(
      27,
    );
    expect((await Effect.runPromise(store.adminFailures('1.2.3.4')))?.failures).toBe(3);

    // The right password waits too while the address is locked; another address does not.
    expect(await login('1.2.3.4', config.adminPassword)).toMatchObject({
      message: expect.stringMatching(/^Příliš mnoho pokusů/),
    });
    const other = await login('10.0.0.2', config.adminPassword);
    expect('token' in other && (await verifyAdminToken(config, other.token))).toBe(true);
  }, 15_000);

  it('forgets the address’s logins after a success', async () => {
    expect(await login('1.2.3.4', 'wrong')).toEqual({ message: 'Špatné heslo.' });
    expect(await login('1.2.3.4', 'wrong')).toEqual({ message: 'Špatné heslo.' });
    expect('token' in (await login('1.2.3.4', config.adminPassword))).toBe(true);
    expect(await Effect.runPromise(store.adminFailures('1.2.3.4'))).toBeUndefined();
    // The count starts over: three more wrong passwords before the lockout.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await login('1.2.3.4', 'wrong')).toEqual({ message: 'Špatné heslo.' });
    }

    expect(await login('1.2.3.4', 'wrong')).toMatchObject({
      message: expect.stringMatching(/^Příliš mnoho pokusů/),
    });
  }, 15_000);
});
