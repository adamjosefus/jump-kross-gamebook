import { Effect, Layer, Redacted } from 'effect';
import { HttpServerRequest } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';

import {
  AdminAuth,
  AdminSessionCookie,
  Api,
  CurrentTeam,
  DeviceCookie,
  PlayerAuth,
  PlayerSessionCookie,
  Unauthorized,
} from '../api.ts';
import { AdminLogin } from './admin-login.ts';
import { ServerConfig } from './config.ts';
import { Game, isDeviceId, PLAYER_SESSION_TTL_MS } from './game.ts';
import { ADMIN_MAX_AGE, verifyAdminToken } from './tokens.ts';

const PLAYER_MAX_AGE = `${PLAYER_SESSION_TTL_MS / 1000} seconds` as const;

/** The device's own cookie outlives every game it plays, so a ban outlives the session. */
const DEVICE_MAX_AGE = `${365 * 24 * 60 * 60} seconds` as const;

/** Store failures are bugs or outages, not API errors: they surface as 500s. */
const orDie = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.catchIf(
      (error): error is Extract<E, { readonly _tag: 'StoreError' }> => error._tag === 'StoreError',
      (error) => Effect.die(error),
    ),
  );

/** The client's address, as the proxy in front of the function reports it. */
const clientKey = (request: HttpServerRequest.HttpServerRequest) =>
  request.headers['x-forwarded-for']?.split(',')[0]?.trim() ??
  request.headers['x-real-ip'] ??
  'unknown';

const cookieOptions = (config: ServerConfig['Service']) => ({
  path: '/',
  sameSite: 'lax' as const,
  secure: !config.insecureCookies,
});

const PlayerAuthLive = Layer.effect(
  PlayerAuth,
  Effect.gen(function* () {
    const game = yield* Game;
    return PlayerAuth.of({
      session: Effect.fn(function* (httpEffect, { credential }) {
        const sessionId = Redacted.value(credential);
        if (sessionId === '') {
          return yield* new Unauthorized({ message: 'Nejste přihlášeni.' });
        }

        const touched = yield* orDie(game.resolveSession(sessionId));
        if (touched === undefined) {
          return yield* new Unauthorized({ message: 'Přihlášení vypršelo.' });
        }

        return yield* Effect.provideService(httpEffect, CurrentTeam, { sessionId, ...touched });
      }),
    });
  }),
);

const AdminAuthLive = Layer.effect(
  AdminAuth,
  Effect.gen(function* () {
    const config = yield* ServerConfig;
    return AdminAuth.of({
      cookie: Effect.fn(function* (httpEffect, { credential }) {
        const valid = yield* Effect.promise(() =>
          verifyAdminToken(config, Redacted.value(credential)),
        );
        if (!valid) {
          return yield* new Unauthorized({ message: 'Přihlaste se heslem tvůrce.' });
        }

        return yield* httpEffect;
      }),
    });
  }),
);

const PlayerHandlers = HttpApiBuilder.group(
  Api,
  'player',
  Effect.fn(function* (handlers) {
    const game = yield* Game;
    const cookie = cookieOptions(yield* ServerConfig);
    return handlers.handleAll({
      intro: () => orDie(game.intro()),
      login: Effect.fn(function* ({ payload }) {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const key = clientKey(request);
        // A device without its own id (or with one this server did not give) gets one with its
        // first successful login; every later login renews the cookie.
        const sent = request.cookies[DeviceCookie.key];
        const deviceId = isDeviceId(sent) ? sent : crypto.randomUUID();
        const { sessionId, view } = yield* orDie(
          game.login(
            payload.code,
            {
              ip: key === 'unknown' ? undefined : key,
              userAgent: request.headers['user-agent'],
              deviceId,
              attempt: payload.attempt,
            },
            request.cookies[PlayerSessionCookie.key],
          ),
        );
        yield* HttpApiBuilder.securitySetCookie(DeviceCookie, deviceId, {
          ...cookie,
          maxAge: DEVICE_MAX_AGE,
        });
        yield* HttpApiBuilder.securitySetCookie(PlayerSessionCookie, sessionId, {
          ...cookie,
          maxAge: PLAYER_MAX_AGE,
        });
        return view;
      }),
      state: Effect.fn(function* () {
        const { teamId, holdsLock } = yield* CurrentTeam;
        return yield* orDie(game.playerView(teamId, holdsLock));
      }),
      choose: Effect.fn(function* ({ payload }) {
        const { teamId, holdsLock } = yield* CurrentTeam;
        return yield* orDie(
          game.choose(teamId, holdsLock, payload.index, payload.expectedRevision),
        );
      }),
      scan: Effect.fn(function* ({ payload }) {
        const { teamId, holdsLock } = yield* CurrentTeam;
        return yield* orDie(game.scan(teamId, holdsLock, payload.code, payload.expectedRevision));
      }),
      logout: Effect.fn(function* () {
        const { sessionId } = yield* CurrentTeam;
        yield* orDie(game.logout(sessionId));
        yield* HttpApiBuilder.securitySetCookie(PlayerSessionCookie, '', { ...cookie, maxAge: 0 });
      }),
    });
  }),
);

const AdminHandlers = HttpApiBuilder.group(
  Api,
  'admin',
  Effect.fn(function* (handlers) {
    const game = yield* Game;
    const adminLogin = yield* AdminLogin;
    const cookie = cookieOptions(yield* ServerConfig);

    return handlers.handleAll({
      login: Effect.fn(function* ({ payload }) {
        const key = clientKey(yield* HttpServerRequest.HttpServerRequest);
        const token = yield* orDie(adminLogin.login(key, payload.password));
        yield* HttpApiBuilder.securitySetCookie(AdminSessionCookie, token, {
          ...cookie,
          maxAge: ADMIN_MAX_AGE,
        });
      }),
      me: () => Effect.void,
      logout: Effect.fn(function* () {
        yield* HttpApiBuilder.securitySetCookie(AdminSessionCookie, '', { ...cookie, maxAge: 0 });
      }),
      story: () => Effect.succeed(game.graph()),
      playtest: ({ payload }) => game.playtest(payload),
      overview: () => orDie(game.overview()),
      timeBreakdown: () => orDie(game.timeBreakdown()),
      startGame: () => orDie(game.startGame()),
      setClosed: ({ payload }) => orDie(game.setClosed(payload.closed)),
      devices: () => orDie(game.devices()),
      logoutDevice: ({ params }) => orDie(game.logoutDevice(params.id)),
      releaseLock: ({ params }) => orDie(game.releaseLock(params.id)),
      banDevice: ({ params }) => orDie(game.banDevice(params.id)),
      unbanDevice: ({ params }) => orDie(game.unbanDevice(params.id)),
      resetAll: () => orDie(game.resetAll()),
      resetTeam: ({ params }) => orDie(game.resetTeam(params.id)),
      resetTeamTime: ({ params }) => orDie(game.resetTeamTime(params.id)),
      moveTeam: ({ params, payload }) =>
        orDie(game.moveTeam(params.id, payload.node, payload.state)),
      codes: () => orDie(game.codes()),
    });
  }),
);

/**
 * Every handler with its dependencies, except `Store`, `ServerConfig` and `CurrentStory`. The
 * handlers and the authentication speak HTTP and leave the rest to the services: `Game` and
 * `AdminLogin`, which reach the store.
 */
export const HandlersLayer = Layer.mergeAll(PlayerHandlers, AdminHandlers).pipe(
  Layer.provide([PlayerAuthLive, AdminAuthLive]),
  Layer.provideMerge(Layer.mergeAll(Game.layer, AdminLogin.layer)),
);
