import { Effect } from 'effect';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  LOCK_LEASE_MS,
  type AdminFailures,
  type SessionClient,
  type StoreShape,
} from '../src/server/store.ts';
import { storeBackends } from './stores.ts';

/**
 * What every store has to do the same way (see `storeBackends`). Each test starts from an empty
 * store. Times are not set back by hand, which only one of the stores would allow: a lease of a
 * millisecond, with a short wait, stands for a lease that ran out.
 */
const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const LEASE = LOCK_LEASE_MS;
/** A lease the test lets run out by waiting `EXPIRED_WAIT_MS`. */
const SHORT_LEASE = 1;
const EXPIRED_WAIT_MS = 10;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const anonymous: SessionClient = { ip: undefined, userAgent: undefined, deviceId: undefined };
const deviceClient = (deviceId: string): SessionClient => ({ ...anonymous, deviceId });

describe.each(storeBackends())('$name', (backend) => {
  let store: StoreShape;
  beforeAll(() => backend.setup());
  afterAll(() => backend.teardown());
  beforeEach(async () => {
    store = await backend.open();
  });

  const old = () => new Date(Date.now() - 60_000);
  const touch = (id: string, lease = LEASE) => run(store.touchSession(id, old(), lease));

  describe('team lock', () => {
    it('goes to one session of the team and stays with it', async () => {
      await run(store.ensureTeam(1));
      await run(store.createSession('a', 1, deviceClient('device-a')));
      await run(store.createSession('b', 1, deviceClient('device-b')));
      expect(await touch('a')).toEqual({ teamId: 1, holdsLock: true });
      expect(await touch('b')).toEqual({ teamId: 1, holdsLock: false });
      expect(await touch('a')).toEqual({ teamId: 1, holdsLock: true });
      const listed = await run(store.listSessions(old(), LEASE));
      const holders = new Map(listed.map(({ id, holdsLock }) => [id, holdsLock]));
      expect(holders).toEqual(
        new Map([
          ['a', true],
          ['b', false],
        ]),
      );
    });

    it('goes to the next session to ask once it is not renewed for the lease', async () => {
      await run(store.ensureTeam(1));
      await run(store.createSession('a', 1, deviceClient('device-a')));
      await run(store.createSession('b', 1, deviceClient('device-b')));
      expect((await touch('a'))?.holdsLock).toBe(true);
      await wait(EXPIRED_WAIT_MS);
      const expired = await run(store.listSessions(old(), SHORT_LEASE));
      expect(expired.some(({ holdsLock }) => holdsLock)).toBe(false);
      expect(await touch('b', SHORT_LEASE)).toEqual({ teamId: 1, holdsLock: true });
      expect((await touch('a'))?.holdsLock).toBe(false);
    });

    it('is free at once when its session is deleted', async () => {
      await run(store.ensureTeam(1));
      await run(store.createSession('a', 1, anonymous));
      await run(store.createSession('b', 1, anonymous));
      expect((await touch('a'))?.holdsLock).toBe(true);
      await run(store.deleteSession('a'));
      expect(await touch('a')).toBeUndefined();
      expect((await touch('b'))?.holdsLock).toBe(true);
    });

    it('is dropped by a device moving on and may be taken again at once', async () => {
      await run(store.ensureTeam(1));
      await run(store.ensureTeam(2));
      await run(store.createSession('a', 1, deviceClient('device-a')));
      await run(store.createSession('b', 1, deviceClient('device-b')));
      expect((await touch('a'))?.holdsLock).toBe(true);
      // Device A logs in to another team; its session here lets go of the lock.
      await run(store.createSession('a-elsewhere', 2, deviceClient('device-a'), 'a'));
      expect((await touch('b'))?.holdsLock).toBe(true);
      await run(store.createSession('b-elsewhere', 2, deviceClient('device-b'), 'b'));
      expect((await touch('a'))?.holdsLock).toBe(true);
      // A session without the lock drops nothing.
      await run(store.createSession('b-again', 2, deviceClient('device-b'), 'b'));
      expect((await touch('a'))?.holdsLock).toBe(true);
    });

    it('is not taken back by the session the organisers released it from, for the lease', async () => {
      await run(store.ensureTeam(1));
      await run(store.createSession('a', 1, deviceClient('device-a')));
      await run(store.createSession('b', 1, deviceClient('device-b')));
      expect((await touch('a'))?.holdsLock).toBe(true);
      await run(store.releaseLock('a'));
      expect((await touch('a'))?.holdsLock).toBe(false);
      expect((await touch('b'))?.holdsLock).toBe(true);

      // Once the lease after the release has passed, the session may take a free lock again.
      await run(store.deleteSession('b'));
      expect((await touch('a'))?.holdsLock).toBe(false);
      await wait(EXPIRED_WAIT_MS);
      expect((await touch('a', SHORT_LEASE))?.holdsLock).toBe(true);
    });

    it('is not taken back by another session of a released device while the team has another', async () => {
      await run(store.ensureTeam(1));
      await run(store.createSession('phone-1', 1, deviceClient('device-phone')));
      await run(store.createSession('tablet', 1, deviceClient('device-tablet')));
      expect((await touch('phone-1'))?.holdsLock).toBe(true);
      await run(store.releaseLock('phone-1'));
      // The phone logs in anew; its new session does not get round the release.
      await run(store.createSession('phone-2', 1, deviceClient('device-phone')));
      expect((await touch('phone-2'))?.holdsLock).toBe(false);
      expect((await touch('tablet'))?.holdsLock).toBe(true);
    });

    it('goes back to the team’s only device when it logs in anew after a release', async () => {
      await run(store.ensureTeam(1));
      await run(store.createSession('solo-1', 1, deviceClient('device-solo')));
      expect((await touch('solo-1'))?.holdsLock).toBe(true);
      await run(store.releaseLock('solo-1'));
      expect((await touch('solo-1'))?.holdsLock).toBe(false);
      await run(store.createSession('solo-2', 1, deviceClient('device-solo')));
      expect((await touch('solo-2'))?.holdsLock).toBe(true);
    });
  });

  describe('sessions', () => {
    it('replaces the session of the same login attempt to the same team', async () => {
      await run(store.ensureTeam(1));
      await run(store.ensureTeam(2));
      const attempt = { ...deviceClient('device-a'), attempt: crypto.randomUUID() };
      await run(store.createSession('first', 1, attempt));
      expect((await touch('first'))?.holdsLock).toBe(true);
      await run(store.createSession('retry', 1, attempt));
      expect(await touch('first')).toBeUndefined();
      expect(await touch('retry')).toEqual({ teamId: 1, holdsLock: true });
      // The same attempt sent to another team keeps the session it has here.
      await run(store.createSession('elsewhere', 2, attempt));
      expect(await touch('retry')).toEqual({ teamId: 1, holdsLock: true });
      expect(await touch('elsewhere')).toEqual({ teamId: 2, holdsLock: true });
    });

    it('bans a device, ends its sessions, refuses one that slipped in, and unbans it', async () => {
      await run(store.ensureTeam(1));
      await run(store.ensureTeam(2));
      const banned = { ip: '198.51.100.4', userAgent: 'Android', deviceId: 'device-ban' };
      await run(store.createSession('banned-1', 1, banned));
      await run(store.createSession('banned-2', 2, banned));
      await run(store.createSession('kept', 2, deviceClient('device-other')));
      expect(await run(store.isBanned('device-ban'))).toBe(false);

      await run(store.banDevice({ ...banned, teamId: 1 }));
      // A second ban of the same device changes nothing.
      await run(
        store.banDevice({ deviceId: 'device-ban', teamId: 2, ip: undefined, userAgent: undefined }),
      );
      expect(await run(store.isBanned('device-ban'))).toBe(true);
      expect(await run(store.listBans())).toMatchObject([{ ...banned, teamId: 1 }]);
      expect(await touch('banned-1')).toBeUndefined();
      expect(await touch('banned-2')).toBeUndefined();
      expect(await touch('kept')).toMatchObject({ teamId: 2 });
      // A session created while the ban was being written is refused all the same.
      await run(store.createSession('late', 1, banned));
      expect(await touch('late')).toBeUndefined();

      await run(store.unbanDevice('device-ban'));
      expect(await run(store.isBanned('device-ban'))).toBe(false);
      expect(await run(store.listBans())).toEqual([]);
    });
  });

  describe('timing', () => {
    it('records the first login once, with the session', async () => {
      await run(store.ensureTeam(1));
      expect((await run(store.getTeam(1)))!.startedAt).toBeUndefined();
      await run(store.createSession('first', 1, anonymous));
      const started = (await run(store.getTeam(1)))!.startedAt;
      expect(started).toBeInstanceOf(Date);
      await wait(EXPIRED_WAIT_MS);
      await run(store.createSession('second', 1, anonymous));
      expect((await run(store.getTeam(1)))!.startedAt).toEqual(started);
    });

    it('resets a team to the start with its first login, sessions and lock in one go', async () => {
      const team = await run(store.ensureTeam(1));
      await run(
        store.moveTeam(1, team.revision, {
          node: 'B1',
          state: { gold: 5 },
          finished: true,
          action: 'choice:0',
        }),
      );
      await run(store.createSession('a', 1, deviceClient('device-a')));
      await run(store.createSession('b', 1, deviceClient('device-b')));
      expect((await touch('a'))?.holdsLock).toBe(true);
      await run(store.releaseLock('a'));

      const reset = await run(
        store.resetTeam(1, { node: 'A1', state: { gold: 100 }, finished: false, action: 'reset' }),
      );
      expect(reset).toMatchObject({ node: 'A1', state: { gold: 100 }, revision: 2 });
      expect(reset?.startedAt).toBeUndefined();
      expect(reset?.finishedAt).toBeUndefined();
      expect(await run(store.getTeam(1))).toEqual(reset);
      expect(await touch('a')).toBeUndefined();
      expect(await touch('b')).toBeUndefined();
      expect((await run(store.recentLog(1)))[0]).toMatchObject({
        teamId: 1,
        action: 'reset',
        fromNode: 'B1',
        toNode: 'A1',
      });
      // The release went with the lock: the device logs in again and plays.
      await run(store.createSession('again', 1, deviceClient('device-a')));
      expect((await touch('again'))?.holdsLock).toBe(true);
      // A team without a row is not created.
      expect(
        await run(store.resetTeam(9, { node: 'A1', state: {}, finished: false, action: 'reset' })),
      ).toBeUndefined();
      expect(await run(store.getTeam(9))).toBeUndefined();
    });

    it('resets the timing of a team on its way only', async () => {
      const team = await run(store.ensureTeam(1));
      const moved = await run(
        store.moveTeam(1, team.revision, {
          node: 'A2',
          state: { gold: 80 },
          finished: false,
          action: 'choice:1',
        }),
      );
      await run(store.createSession('phone', 1, anonymous));
      const visits = await run(store.visitCounts());

      expect(await run(store.resetTiming(1))).toBe(true);
      expect(await run(store.getTeam(1))).toMatchObject({
        node: 'A2',
        state: { gold: 80 },
        revision: moved!.revision,
        startedAt: undefined,
      });
      expect(await touch('phone')).toBeUndefined();
      expect((await run(store.recentLog(1)))[0]).toMatchObject({
        teamId: 1,
        action: 'reset-time',
        fromNode: 'A2',
        toNode: undefined,
      });
      // The row in the log is not a visit and not a move to the start.
      expect(await run(store.visitCounts())).toEqual(visits);
      expect((await run(store.listMoves(1))).map(({ action }) => action)).toEqual([
        'choice:1',
        'reset-time',
      ]);

      // At the end the times stay, and so does everything else.
      await run(store.createSession('phone-again', 1, anonymous));
      await run(
        store.moveTeam(1, undefined, {
          node: 'END',
          state: { gold: 80 },
          finished: true,
          action: 'choice:0',
        }),
      );
      expect(await run(store.resetTiming(1))).toBe(false);
      expect((await run(store.getTeam(1)))!.startedAt).toBeInstanceOf(Date);
      expect((await run(store.recentLog(1)))[0]!.action).toBe('choice:0');
      expect(await run(store.resetTiming(99))).toBe(false);
    });

    it('frees the lock and its release with the timing of a team on its way', async () => {
      await run(store.ensureTeam(1));
      await run(store.createSession('phone', 1, deviceClient('device-phone')));
      await run(store.createSession('tablet', 1, deviceClient('device-tablet')));
      expect((await touch('phone'))?.holdsLock).toBe(true);
      // The organisers took the lock from the phone, then the tablet is put away.
      await run(store.releaseLock('phone'));
      expect((await touch('tablet'))?.holdsLock).toBe(true);
      expect(await run(store.resetTiming(1))).toBe(true);
      // The phone, now the team's only device, logs in again and plays at once.
      await run(store.createSession('phone-again', 1, deviceClient('device-phone')));
      expect((await touch('phone-again'))?.holdsLock).toBe(true);
    });

    it('resets several teams in one go', async () => {
      await run(store.ensureTeam(1));
      await run(
        store.moveTeam(1, undefined, { node: 'B1', state: {}, finished: false, action: 'x' }),
      );
      await run(store.createSession('again', 1, anonymous));
      await run(store.startGame());
      await run(store.setGameClosed(true));
      await run(store.setGameClosed(false));
      await run(store.setGameClosed(true));
      const rows = await run(
        store.resetTeams([1, 2, 3], {
          node: 'A1',
          state: { gold: 100 },
          finished: false,
          action: 'reset',
        }),
      );
      expect(
        rows.map(({ id, node, state, revision, startedAt, finishedAt }) => [
          id,
          node,
          state,
          revision,
          startedAt,
          finishedAt,
        ]),
      ).toEqual([
        [1, 'A1', { gold: 100 }, 2, undefined, undefined],
        [2, 'A1', { gold: 100 }, 1, undefined, undefined],
        [3, 'A1', { gold: 100 }, 1, undefined, undefined],
      ]);
      // The devices are logged out and the game waits for the organisers to start it again; the
      // running pause stays, the finished one is forgotten.
      expect(await touch('again')).toBeUndefined();
      expect(await run(store.gameStartedAt())).toBeUndefined();
      expect((await run(store.listPauses())).map(({ endedAt }) => endedAt)).toEqual([undefined]);
      const log = await run(store.recentLog(3));
      expect(log.map(({ teamId, action, toNode }) => [teamId, action, toNode])).toEqual([
        [3, 'reset', 'A1'],
        [2, 'reset', 'A1'],
        [1, 'reset', 'A1'],
      ]);
    });
  });

  describe('pauses', () => {
    it('records a pause from closing the game to opening it, one at a time', async () => {
      expect(await run(store.gameSettings())).toEqual({ closed: false, changedAt: undefined });
      const closed = await run(store.setGameClosed(true));
      expect(closed.closed).toBe(true);
      expect(closed.changedAt).toBeInstanceOf(Date);
      await run(store.setGameClosed(true));
      const running = await run(store.listPauses());
      expect(running).toHaveLength(1);
      expect(running[0]!.endedAt).toBeUndefined();
      expect((await run(store.gameSettings())).closed).toBe(true);

      expect((await run(store.setGameClosed(false))).closed).toBe(false);
      await run(store.setGameClosed(false));
      const [ended, ...rest] = await run(store.listPauses());
      expect(rest).toEqual([]);
      expect(ended!.endedAt!.getTime()).toBeGreaterThanOrEqual(ended!.startedAt.getTime());
      expect((await run(store.gameSettings())).closed).toBe(false);
    });
  });

  describe('pauses at once', () => {
    it('starts one pause when the game is closed twice at once', async () => {
      await Promise.all([run(store.setGameClosed(true)), run(store.setGameClosed(true))]);
      expect((await run(store.listPauses())).map(({ endedAt }) => endedAt)).toEqual([undefined]);
      await Promise.all([run(store.setGameClosed(false)), run(store.setGameClosed(false))]);
      const [ended, ...rest] = await run(store.listPauses());
      expect(rest).toEqual([]);
      expect(ended!.endedAt).toBeInstanceOf(Date);
    });
  });

  describe('admin logins', () => {
    it('counts the logins per address until a success', async () => {
      const adminFailures = (key: string) => run(store.adminFailures(key));
      const count = (seen: AdminFailures | undefined) =>
        run(store.countAdminAttempt('1.2.3.4', seen));
      expect(await adminFailures('1.2.3.4')).toBeUndefined();
      expect(await count(undefined)).toBe(true);
      const once = await adminFailures('1.2.3.4');
      expect(once?.failures).toBe(1);
      expect(once?.lastAt).toBeInstanceOf(Date);
      expect(await count(once)).toBe(true);
      expect((await adminFailures('1.2.3.4'))?.failures).toBe(2);
      expect(await adminFailures('10.0.0.2')).toBeUndefined();
      await run(store.clearAdminFailures('1.2.3.4'));
      expect(await adminFailures('1.2.3.4')).toBeUndefined();
    });

    it('counts a login only from the count its caller saw', async () => {
      expect(await run(store.countAdminAttempt('1.2.3.4', undefined))).toBe(true);
      // Another login was counted since: a first login, and one that saw none, are not counted.
      expect(await run(store.countAdminAttempt('1.2.3.4', undefined))).toBe(false);
      const seen = await run(store.adminFailures('1.2.3.4'));
      expect(await run(store.countAdminAttempt('1.2.3.4', seen))).toBe(true);
      expect(await run(store.countAdminAttempt('1.2.3.4', seen))).toBe(false);
      expect((await run(store.adminFailures('1.2.3.4')))?.failures).toBe(2);
    });

    it('counts one of the logins sent at once from the same count', async () => {
      const seen = await run(store.adminFailures('1.2.3.4'));
      const counted = await Promise.all(
        Array.from({ length: 10 }, () => run(store.countAdminAttempt('1.2.3.4', seen))),
      );
      expect(counted.filter(Boolean)).toHaveLength(1);
      expect((await run(store.adminFailures('1.2.3.4')))?.failures).toBe(1);
    });
  });
});
