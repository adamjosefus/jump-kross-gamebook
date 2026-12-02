import { Effect } from 'effect';

import { DeviceNotBannable, type BannedDevice, type Device, type Devices } from '../api.ts';
import {
  DEVICE_WINDOW_MS,
  notFound,
  PLAYER_SESSION_TTL_MS,
  type GameContext,
} from './game-context.ts';
import { LOCK_LEASE_MS, type BanRow, type SessionRow } from './store.ts';

/**
 * What stands for a device or a ban in the admin: a short hash of the session or of the device's
 * id. Both are cookies of the device, so they never leave the server as they are.
 */
const publicId = async (kind: 'session' | 'ban', secret: string) => {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${kind}:${secret}`)),
  );
  return Array.from(digest.slice(0, 6), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

/** The admin's part of the `Game` service that lists, logs out, frees and bans the devices. */
export const makeDeviceAdmin = (context: GameContext) => {
  const { store, teamName } = context;

  const deviceOf = async (session: SessionRow, activeSince: number): Promise<Device> => ({
    id: await publicId('session', session.id),
    teamId: session.teamId,
    teamName: teamName(session.teamId),
    loggedInAt: session.createdAt.toISOString(),
    lastSeenAt: session.lastSeenAt.toISOString(),
    active: session.lastSeenAt.getTime() >= activeSince,
    ...(session.ip === undefined ? {} : { ip: session.ip }),
    ...(session.userAgent === undefined ? {} : { userAgent: session.userAgent }),
    bannable: session.deviceId !== undefined,
    holdsLock: session.holdsLock,
  });

  const banOf = async (ban: BanRow): Promise<BannedDevice> => ({
    id: await publicId('ban', ban.deviceId),
    teamId: ban.teamId,
    teamName: teamName(ban.teamId),
    bannedAt: ban.bannedAt.toISOString(),
    ...(ban.ip === undefined ? {} : { ip: ban.ip }),
    ...(ban.userAgent === undefined ? {} : { userAgent: ban.userAgent }),
  });

  /** The live session the admin's device list names by `id`. */
  const sessionOf = Effect.fn('Game.sessionOf')(function* (id: string) {
    const sessions = yield* store.listSessions(
      new Date(Date.now() - PLAYER_SESSION_TTL_MS),
      LOCK_LEASE_MS,
    );
    const ids = yield* Effect.promise(() =>
      Promise.all(sessions.map((session) => publicId('session', session.id))),
    );
    const session = sessions[ids.indexOf(id)];
    if (session === undefined) {
      return yield* notFound('Zařízení');
    }

    return session;
  });

  /** Logs the device out; its next request finds no session and it shows the team login. */
  const logoutDevice = Effect.fn('Game.logoutDevice')(function* (id: string) {
    const session = yield* sessionOf(id);
    yield* store.deleteSession(session.id);
  });

  /** Frees the team's lock the device holds; the team's next device to ask takes it. */
  const releaseLock = Effect.fn('Game.releaseLock')(function* (id: string) {
    const session = yield* sessionOf(id);
    yield* store.releaseLock(session.id);
  });

  /** Logs the device out of every team and refuses its logins until it is unbanned. */
  const banDevice = Effect.fn('Game.banDevice')(function* (id: string) {
    const session = yield* sessionOf(id);
    if (session.deviceId === undefined) {
      yield* new DeviceNotBannable({
        message: 'Zařízení se přihlásilo před zavedením blokování; jde ho jen odhlásit.',
      });
      return;
    }

    yield* store.banDevice({
      deviceId: session.deviceId,
      teamId: session.teamId,
      ip: session.ip,
      userAgent: session.userAgent,
    });
  });

  const unbanDevice = Effect.fn('Game.unbanDevice')(function* (id: string) {
    const bans = yield* store.listBans();
    const ids = yield* Effect.promise(() =>
      Promise.all(bans.map((ban) => publicId('ban', ban.deviceId))),
    );
    const ban = bans[ids.indexOf(id)];
    if (ban === undefined) {
      yield* notFound('Blokované zařízení');
      return;
    }

    yield* store.unbanDevice(ban.deviceId);
  });

  const deviceList = Effect.fn('Game.devices')(function* () {
    const now = Date.now();
    const [sessions, bans] = yield* Effect.all(
      // Only sessions that still work; an expired one is a device that has to log in again.
      [store.listSessions(new Date(now - PLAYER_SESSION_TTL_MS), LOCK_LEASE_MS), store.listBans()],
      { concurrency: 'unbounded' },
    );
    const [devices, banned] = yield* Effect.promise(() =>
      Promise.all([
        Promise.all(sessions.map((session) => deviceOf(session, now - DEVICE_WINDOW_MS))),
        Promise.all(bans.map(banOf)),
      ]),
    );
    const result: Devices = { devices, bans: banned };
    return result;
  });

  return { devices: deviceList, logoutDevice, releaseLock, banDevice, unbanDevice };
};
