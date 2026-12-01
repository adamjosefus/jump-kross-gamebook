import { PGlite } from '@electric-sql/pglite';
import { encodeQr } from '@gamebook/core';
import { Effect, Layer } from 'effect';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SAMPLE } from '../../core/test/fixtures.ts';
import { LOCK_LEASE_MS } from '../src/server/game.ts';
import { makeHandler, type ServerConfigShape } from '../src/server/index.ts';
import {
  makePostgresStore,
  schemaStatements,
  type Row,
  type SqlClient,
} from '../src/server/store-postgres.ts';
import { Store } from '../src/server/store.ts';
import { COMPACT } from './compact.ts';

/**
 * The store's SQL on a real Postgres, embedded: the same statements the Neon driver sends, run by
 * PGlite in this process. What the driver itself does (HTTP, pooling) is Neon's to test.
 */
const pgliteClient = (db: PGlite): SqlClient => ({
  query: async ({ text, params }) => (await db.query<Row>(text, [...params])).rows,
  transaction: (statements) =>
    db.transaction(async (transaction) => {
      for (const { text, params } of statements) {
        await transaction.query(text, [...params]);
      }
    }),
});

const LEASE = LOCK_LEASE_MS;

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

describe('postgres store', () => {
  let db: PGlite;
  let store: ReturnType<typeof makePostgresStore>;
  beforeAll(async () => {
    db = new PGlite();
    await db.waitReady;
    store = makePostgresStore(pgliteClient(db));
  });
  afterAll(() => db.close());

  it('applies the schema, and applies it again without harm', async () => {
    await run(store.listTeams());
    // A second instance (another function instance) finds the tables there already.
    const again = makePostgresStore(pgliteClient(db));
    expect(await run(again.listTeams())).toEqual([]);
    expect(schemaStatements().every(({ text }) => text !== '')).toBe(true);
  });

  it('creates a team once and keeps its progress', async () => {
    const created = await run(store.ensureTeam(1));
    expect(created).toMatchObject({ id: 1, node: undefined, state: {}, revision: 0 });
    expect(created.startedAt).toBeUndefined();
    expect(created.updatedAt).toBeInstanceOf(Date);

    const moved = await run(
      store.moveTeam(1, 0, { node: 'A1', state: { gold: 100 }, finished: false, action: 'start' }),
    );
    expect(moved).toMatchObject({ node: 'A1', state: { gold: 100 }, revision: 1 });
    expect(await run(store.ensureTeam(1))).toMatchObject({ node: 'A1', revision: 1 });
    expect(await run(store.getTeam(1))).toMatchObject({ node: 'A1', revision: 1 });
    expect(await run(store.getTeam(9))).toBeUndefined();
  });

  it('moves a team only from the expected revision, or from any revision without one', async () => {
    const stale = await run(
      store.moveTeam(1, 0, { node: 'B1', state: {}, finished: false, action: 'choice:0' }),
    );
    expect(stale).toBeUndefined();
    const fresh = await run(
      store.moveTeam(1, 1, {
        node: 'B1',
        state: { gold: 100, hatColor: 'blue' },
        finished: false,
        action: 'choice:0',
      }),
    );
    expect(fresh).toMatchObject({
      node: 'B1',
      revision: 2,
      state: { gold: 100, hatColor: 'blue' },
    });
    const forced = await run(
      store.moveTeam(1, undefined, {
        node: 'OUTRO',
        state: { gold: 150 },
        finished: true,
        action: 'admin',
      }),
    );
    expect(forced).toMatchObject({ node: 'OUTRO', revision: 3, state: { gold: 150 } });
    expect(forced?.finishedAt).toBeInstanceOf(Date);
    // A team without a row cannot be moved.
    expect(
      await run(
        store.moveTeam(9, undefined, { node: 'A1', state: {}, finished: false, action: 'x' }),
      ),
    ).toBeUndefined();

    // The log has every move with the node it came from; the visits count arrivals.
    const log = await run(store.recentLog(10));
    expect(log.map(({ action, fromNode, toNode }) => [action, fromNode, toNode])).toEqual([
      ['admin', 'B1', 'OUTRO'],
      ['choice:0', 'A1', 'B1'],
      ['start', undefined, 'A1'],
    ]);
    expect(log[0]?.state).toEqual({ gold: 150 });
    expect(await run(store.recentLog(1))).toHaveLength(1);
    expect(await run(store.visitCounts())).toEqual(
      new Map([
        ['A1', 1],
        ['B1', 1],
        ['OUTRO', 1],
      ]),
    );
  });

  it('keeps the finish of a finished team and forgets it on a move away', async () => {
    const stillFinished = await run(
      store.moveTeam(1, undefined, { node: 'OUTRO', state: {}, finished: true, action: 'admin' }),
    );
    const first = (await run(store.recentLog(10))).at(-1)!.at;
    expect(stillFinished?.finishedAt?.getTime()).toBeGreaterThanOrEqual(first.getTime());
    const back = await run(
      store.moveTeam(1, undefined, { node: 'A1', state: {}, finished: false, action: 'reset' }),
    );
    expect(back?.finishedAt).toBeUndefined();
  });

  it('starts the game once', async () => {
    expect(await run(store.gameStartedAt())).toBeUndefined();
    const started = await run(store.startGame());
    expect(started).toBeInstanceOf(Date);
    expect(await run(store.startGame())).toEqual(started);
    expect(await run(store.gameStartedAt())).toEqual(started);
  });

  it('records the first login once and clears it with the sessions', async () => {
    await run(
      store.createSession('forgotten', 1, {
        ip: undefined,
        userAgent: undefined,
        deviceId: undefined,
      }),
    );
    await run(store.markStarted(1));
    const started = (await run(store.getTeam(1)))!.startedAt;
    expect(started).toBeInstanceOf(Date);
    await run(store.markStarted(1));
    expect((await run(store.getTeam(1)))!.startedAt).toEqual(started);

    await run(store.ensureTeam(2));
    await run(store.clearTiming(1));
    expect((await run(store.getTeam(1)))!.startedAt).toBeUndefined();
    const old = new Date(Date.now() - 60_000);
    expect(await run(store.touchSession('forgotten', old, LEASE))).toBeUndefined();
  });

  it('resolves sessions created after the limit and counts the devices', async () => {
    await run(
      store.createSession('phone', 1, {
        ip: '203.0.113.7',
        userAgent: 'Mozilla/5.0 (iPhone)',
        deviceId: 'device-phone',
      }),
    );
    await run(
      store.createSession('tablet', 1, {
        ip: undefined,
        userAgent: undefined,
        deviceId: undefined,
      }),
    );
    await run(
      store.createSession('other', 2, { ip: undefined, userAgent: undefined, deviceId: undefined }),
    );
    const old = new Date(Date.now() - 60_000);
    expect(await run(store.touchSession('phone', old, LEASE))).toMatchObject({ teamId: 1 });
    expect(await run(store.touchSession('other', old, LEASE))).toMatchObject({ teamId: 2 });
    expect(await run(store.touchSession('nobody', old, LEASE))).toBeUndefined();
    // A session created before the limit has expired.
    expect(
      await run(store.touchSession('phone', new Date(Date.now() + 60_000), LEASE)),
    ).toBeUndefined();

    expect(await run(store.activeDevices(old))).toEqual(
      new Map([
        [1, 2],
        [2, 1],
      ]),
    );
    expect(await run(store.activeDevices(new Date(Date.now() + 60_000)))).toEqual(new Map());

    // The admin's list has the most recently seen device first.
    await db.query(
      `update session set last_seen_at = now() - interval '30 seconds' where id = 'phone'`,
    );
    await db.query(
      `update session set last_seen_at = now() - interval '10 seconds' where id = 'other'`,
    );
    const listed = await run(store.listSessions(old, LEASE));
    expect(listed.map(({ id }) => id)).toEqual(['tablet', 'other', 'phone']);

    const sessions = await run(store.listSessions(old, LEASE));
    expect(sessions.map(({ id }) => id).toSorted()).toEqual(['other', 'phone', 'tablet']);
    expect(sessions.find(({ id }) => id === 'phone')).toMatchObject({
      teamId: 1,
      ip: '203.0.113.7',
      userAgent: 'Mozilla/5.0 (iPhone)',
      deviceId: 'device-phone',
    });
    expect(sessions.find(({ id }) => id === 'tablet')).toMatchObject({
      ip: undefined,
      userAgent: undefined,
    });
    expect(await run(store.listSessions(new Date(Date.now() + 60_000), LEASE))).toEqual([]);

    await run(store.deleteSession('tablet'));
    expect(await run(store.activeDevices(old))).toEqual(
      new Map([
        [1, 1],
        [2, 1],
      ]),
    );
    expect(await run(store.touchSession('tablet', old, LEASE))).toBeUndefined();
  });

  it('gives the lock of a team to one session and frees it after the lease', async () => {
    await run(store.ensureTeam(7));
    const client = { ip: undefined, userAgent: undefined, deviceId: undefined };
    await run(store.createSession('lock-a', 7, client));
    await run(store.createSession('lock-b', 7, client));
    const old = new Date(Date.now() - 60_000);
    const touch = (id: string) => run(store.touchSession(id, old, LEASE));

    // Both ask for the free lock; exactly one gets it. PGlite runs the two one after the other,
    // so this checks the order, not two instances racing.
    const [first, second] = await Promise.all([touch('lock-a'), touch('lock-b')]);
    expect(
      [first!.holdsLock, second!.holdsLock].toSorted((one, other) => Number(one) - Number(other)),
    ).toEqual([false, true]);
    const holder = first!.holdsLock ? 'lock-a' : 'lock-b';
    const waiter = holder === 'lock-a' ? 'lock-b' : 'lock-a';
    expect(await touch(holder)).toEqual({ teamId: 7, holdsLock: true });
    expect(await touch(waiter)).toEqual({ teamId: 7, holdsLock: false });
    const listed = await run(store.listSessions(old, LEASE));
    expect(listed.find(({ id }) => id === holder)?.holdsLock).toBe(true);
    expect(listed.find(({ id }) => id === waiter)?.holdsLock).toBe(false);

    // Not renewed for the lease, the lock goes to the next session to ask.
    await db.query(
      `update team set lock_seen_at = now() - interval '${LEASE + 1000} milliseconds' where id = 7`,
    );
    const expired = await run(store.listSessions(old, LEASE));
    expect(expired.some(({ teamId, holdsLock }) => teamId === 7 && holdsLock)).toBe(false);
    expect(await touch(waiter)).toEqual({ teamId: 7, holdsLock: true });
    expect(await touch(holder)).toEqual({ teamId: 7, holdsLock: false });

    // Released by the organisers, the lock does not go back to the same session for the lease;
    // with its session deleted, it is free at once.
    await run(store.releaseLock(waiter));
    expect(await touch(waiter)).toEqual({ teamId: 7, holdsLock: false });
    expect(await touch(holder)).toEqual({ teamId: 7, holdsLock: true });
    await run(store.deleteSession(holder));
    await run(store.createSession('lock-c', 7, client));
    expect(await touch('lock-c')).toEqual({ teamId: 7, holdsLock: true });
    // A login sent again from the same attempt replaces the session of its first try.
    const retry = { ...client, attempt: crypto.randomUUID() };
    await run(store.createSession('lock-d', 7, retry));
    await run(store.createSession('lock-e', 7, retry));
    expect(await touch('lock-d')).toBeUndefined();
    expect(await touch('lock-e')).toEqual({ teamId: 7, holdsLock: false });

    // A released device does not take the lock back with another session either.
    const phone = { ...client, deviceId: 'device-lock' };
    await run(store.createSession('lock-f', 7, phone));
    await db.query(`update team set lock_session = 'lock-f', lock_seen_at = now() where id = 7`);
    await run(store.releaseLock('lock-f'));
    await run(store.createSession('lock-g', 7, phone));
    expect(await touch('lock-g')).toEqual({ teamId: 7, holdsLock: false });
    expect(await touch('lock-e')).toEqual({ teamId: 7, holdsLock: true });

    // The later tests count the teams.
    await db.query('delete from team where id = 7');
  });

  it('turns a failed statement into a StoreError and runs the migration again after it', async () => {
    const calls: string[] = [];
    let failing = true;
    const client = pgliteClient(db);
    const flaky: SqlClient = {
      query: client.query,
      transaction: (statements) => {
        calls.push(statements[0]!.text.slice(0, 12));
        if (failing) {
          return Promise.reject(new Error('connection refused'));
        }

        return client.transaction(statements);
      },
    };
    const unlucky = makePostgresStore(flaky);
    const failed = await Effect.runPromise(Effect.flip(unlucky.listTeams()));
    expect(failed).toMatchObject({ _tag: 'StoreError', message: 'connection refused' });
    failing = false;
    expect((await run(unlucky.listTeams())).map(({ id }) => id)).toEqual([1, 2]);
    // The migration was tried on the first call and again on the second, then not anymore.
    await run(unlucky.listTeams());
    expect(calls).toEqual(['select pg_ad', 'select pg_ad']);
  });

  it('does not run the migration again after a failed query', async () => {
    const calls: string[] = [];
    const client = pgliteClient(db);
    const counting: SqlClient = {
      query: client.query,
      transaction: (statements) => {
        calls.push(statements[0]!.text.slice(0, 12));
        return client.transaction(statements);
      },
    };
    const counted = makePostgresStore(counting);
    await run(counted.listTeams());
    const failed = await Effect.runPromise(
      Effect.flip(
        counted.moveTeam(Number.NaN, 0, { node: 'A1', state: {}, finished: false, action: 'x' }),
      ),
    );
    expect(failed._tag).toBe('StoreError');
    await run(counted.listTeams());
    expect(calls).toEqual(['select pg_ad']);
  });

  it('bans a device, ends its sessions and unbans it', async () => {
    const device = { ip: '198.51.100.4', userAgent: 'Android', deviceId: 'device-ban' };
    await run(store.createSession('banned-1', 1, device));
    await run(store.createSession('banned-2', 2, device));
    await run(store.createSession('kept', 2, { ...device, deviceId: 'device-other' }));
    expect(await run(store.isBanned('device-ban'))).toBe(false);

    await run(
      store.banDevice({ deviceId: 'device-ban', teamId: 1, ip: device.ip, userAgent: 'Android' }),
    );
    // A second ban of the same device changes nothing.
    await run(
      store.banDevice({ deviceId: 'device-ban', teamId: 2, ip: undefined, userAgent: undefined }),
    );
    expect(await run(store.isBanned('device-ban'))).toBe(true);
    expect(await run(store.listBans())).toMatchObject([
      { deviceId: 'device-ban', teamId: 1, ip: '198.51.100.4', userAgent: 'Android' },
    ]);
    const old = new Date(Date.now() - 60_000);
    expect(await run(store.touchSession('banned-1', old, LEASE))).toBeUndefined();
    expect(await run(store.touchSession('banned-2', old, LEASE))).toBeUndefined();
    expect(await run(store.touchSession('kept', old, LEASE))).toMatchObject({ teamId: 2 });
    // A session created while the ban was being written is refused all the same.
    await run(store.createSession('late', 1, device));
    expect(await run(store.touchSession('late', old, LEASE))).toBeUndefined();

    await run(store.unbanDevice('device-ban'));
    expect(await run(store.isBanned('device-ban'))).toBe(false);
    expect(await run(store.listBans())).toEqual([]);
  });

  it('keeps whether the game is closed', async () => {
    expect(await run(store.gameSettings())).toEqual({ closed: false, changedAt: undefined });
    const closed = await run(store.setGameClosed(true));
    expect(closed.closed).toBe(true);
    expect(closed.changedAt).toBeInstanceOf(Date);
    expect((await run(store.gameSettings())).closed).toBe(true);
    expect((await run(store.setGameClosed(false))).closed).toBe(false);
    expect((await run(store.gameSettings())).closed).toBe(false);
  });

  it('records a pause from closing the game to opening it, one at a time', async () => {
    const before = (await run(store.listPauses())).length;
    await run(store.setGameClosed(true));
    await run(store.setGameClosed(true));
    const running = (await run(store.listPauses())).slice(before);
    expect(running).toHaveLength(1);
    expect(running[0]!.endedAt).toBeUndefined();
    await run(store.setGameClosed(false));
    await run(store.setGameClosed(false));
    const [ended] = (await run(store.listPauses())).slice(before);
    expect(ended!.endedAt!.getTime()).toBeGreaterThanOrEqual(ended!.startedAt.getTime());
    expect(await run(store.listPauses())).toHaveLength(before + 1);
  });

  it('reads a state with a value it cannot hold leniently', async () => {
    await db.query(
      `update team set state = '{"gold": null, "bag": {"a": 1}, "ok": 3}'::jsonb where id = 2`,
    );
    expect((await run(store.getTeam(2)))?.state).toEqual({ ok: 3 });
    expect((await run(store.listTeams())).map(({ id }) => id)).toEqual([1, 2]);
  });

  it('resets several teams in one go', async () => {
    await run(
      store.createSession('again', 1, { ip: undefined, userAgent: undefined, deviceId: undefined }),
    );
    await run(store.markStarted(1));
    const rows = await run(
      store.resetTeams([1, 2, 3], {
        node: 'A1',
        state: { gold: 100 },
        finished: false,
        action: 'reset',
      }),
    );
    expect(
      rows.map(({ id, node, state, startedAt, finishedAt }) => [
        id,
        node,
        state,
        startedAt,
        finishedAt,
      ]),
    ).toEqual([
      [1, 'A1', { gold: 100 }, undefined, undefined],
      [2, 'A1', { gold: 100 }, undefined, undefined],
      [3, 'A1', { gold: 100 }, undefined, undefined],
    ]);
    expect(rows.map(({ revision }) => revision)).toEqual([rows[0]!.revision, 1, 1]);
    // The devices are logged out and the game waits for the organisers to start it again.
    expect(
      await run(store.touchSession('again', new Date(Date.now() - 60_000), LEASE)),
    ).toBeUndefined();
    expect(await run(store.gameStartedAt())).toBeUndefined();
    const log = await run(store.recentLog(3));
    expect(log.map(({ teamId, action, toNode }) => [teamId, action, toNode])).toEqual([
      [3, 'reset', 'A1'],
      [2, 'reset', 'A1'],
      [1, 'reset', 'A1'],
    ]);
  });

  it('counts failed admin logins per address', async () => {
    expect(await run(store.adminFailures('1.2.3.4'))).toBeUndefined();
    await run(store.recordAdminFailure('1.2.3.4'));
    await run(store.recordAdminFailure('1.2.3.4'));
    const failures = await run(store.adminFailures('1.2.3.4'));
    expect(failures?.failures).toBe(2);
    expect(failures?.lastAt).toBeInstanceOf(Date);
    await run(store.clearAdminFailures('1.2.3.4'));
    expect(await run(store.adminFailures('1.2.3.4'))).toBeUndefined();
  });

  it('resets the timing of a team on its way only', async () => {
    const team = await run(store.ensureTeam(2));
    const moved = await run(
      store.moveTeam(2, team.revision, {
        node: 'A2',
        state: { gold: 80 },
        finished: false,
        action: 'choice:1',
      }),
    );
    await run(store.markStarted(2));
    const now = Date.now();
    await run(
      store.createSession('reset-phone', 2, {
        ip: undefined,
        userAgent: undefined,
        deviceId: undefined,
      }),
    );
    const visits = await run(store.visitCounts());

    expect(await run(store.resetTiming(2))).toBe(true);
    expect(await run(store.getTeam(2))).toMatchObject({
      node: 'A2',
      state: { gold: 80 },
      revision: moved!.revision,
      startedAt: undefined,
    });
    expect(
      await run(store.touchSession('reset-phone', new Date(now - 60_000), LEASE)),
    ).toBeUndefined();
    expect((await run(store.recentLog(1)))[0]).toMatchObject({
      teamId: 2,
      action: 'reset-time',
      fromNode: 'A2',
      toNode: undefined,
    });
    expect(await run(store.visitCounts())).toEqual(visits);

    // At the end the times stay, and so does everything else.
    await run(store.markStarted(2));
    await run(
      store.moveTeam(2, undefined, {
        node: 'END',
        state: { gold: 80 },
        finished: true,
        action: 'choice:0',
      }),
    );
    expect(await run(store.resetTiming(2))).toBe(false);
    expect((await run(store.getTeam(2)))!.startedAt).toBeInstanceOf(Date);
    expect((await run(store.recentLog(1)))[0]!.action).toBe('choice:0');
    expect(await run(store.resetTiming(99))).toBe(false);
  });

  // The last test: it moves the teams the other tests count on.
  it('lists the steps of each team from its last move to the start on', async () => {
    const step = (id: number, node: string, action: string) =>
      run(store.moveTeam(id, undefined, { node, state: {}, finished: false, action }));
    await step(2, 'A1', 'reset');
    await step(2, 'B1', 'choice:0');
    await step(1, 'A1', 'start');
    await step(1, 'B1', 'choice:0');
    await step(1, 'A1', 'reset');
    await step(1, 'A2', 'choice:1');
    const names = (rows: readonly { readonly teamId: number; readonly action: string }[]) =>
      rows.map(({ teamId, action }) => `${teamId}:${action}`);
    // Team 1 was sent back to the start twice: what it did before the last time is left out.
    const both = (await run(store.listMoves())).filter(({ teamId }) => teamId <= 2);
    expect(names(both)).toEqual(['2:reset', '2:choice:0', '1:reset', '1:choice:1']);
    expect(names(await run(store.listMoves(1)))).toEqual(['1:reset', '1:choice:1']);
    expect((await run(store.listMoves(1)))[1]).toMatchObject({ toNode: 'A2' });
  });
});

describe('the api on postgres', () => {
  const config: ServerConfigShape = {
    adminPassword: 'heslo',
    qrSecret: 'qr-secret',
    sessionSecret: 'session-secret',
    insecureCookies: true,
  };

  it('plays the beginning of a game', async () => {
    const db = new PGlite();
    await db.waitReady;
    const api = makeHandler(
      config,
      Layer.succeed(Store, makePostgresStore(pgliteClient(db))),
      SAMPLE,
    );
    const jar = new Map<string, string>();
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await api.handler(
        new Request(`http://localhost${path}`, {
          method,
          headers: {
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      for (const header of response.headers.getSetCookie()) {
        const [name, value] = header.split(';')[0]!.split('=');
        jar.set(name!, value!);
      }

      const text = await response.text();
      const raw: unknown = text === '' ? undefined : JSON.parse(text);
      const fromWire = response.status === 200 ? COMPACT[path] : undefined;
      // oxlint-disable-next-line typescript/no-explicit-any -- the tests read answers loosely.
      const decoded: any = fromWire === undefined ? raw : fromWire(raw);
      return { status: response.status, body: decoded };
    };

    // The organisers start the game first; the admin logs out again so the player's cookie jar
    // stays a player's.
    expect((await call('POST', '/api/admin/login', { password: 'heslo' })).status).toBe(204);
    expect((await call('POST', '/api/admin/game/start')).status).toBe(200);
    const login = await call('POST', '/api/player/login', {
      code: await encodeQr(config.qrSecret, { kind: 'T', id: 1 }),
    });
    expect(login.status).toBe(200);
    expect(login.body).toMatchObject({
      team: { id: 1, name: 'Vlci' },
      revision: 1,
      status: 'playing',
    });
    expect(login.body.node).toMatchObject({ id: 'A1' });

    const chosen = await call('POST', '/api/player/choose', { index: 0, expectedRevision: 1 });
    expect(chosen.status).toBe(200);
    expect(chosen.body).toMatchObject({ revision: 2, node: { id: 'B1' } });
    const late = await call('POST', '/api/player/choose', { index: 0, expectedRevision: 1 });
    expect(late.status).toBe(409);

    expect((await call('POST', '/api/admin/login', { password: 'heslo' })).status).toBe(204);
    const overview = await call('GET', '/api/admin/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.teams).toMatchObject([
      { id: 1, node: 'B1', revision: 2, devices: 1, state: { gold: 100, hatColor: 'blue' } },
      { id: 2, revision: 0, devices: 0 },
    ]);
    expect(overview.body.log.map((entry: { action: string }) => entry.action)).toEqual([
      'choice:0',
      'start',
    ]);
    expect(overview.body.visits).toEqual({ A1: 1, B1: 1 });

    const reset = await call('POST', '/api/admin/teams/1/reset');
    expect(reset.status).toBe(200);
    expect(reset.body).toMatchObject({
      node: 'A1',
      revision: 3,
      state: { gold: 100, hatColor: 'red' },
    });
    // The reset logged the device out; it logs in again and finds the team on the start.
    expect((await call('GET', '/api/player/state')).status).toBe(401);
    const again = await call('POST', '/api/player/login', {
      code: await encodeQr(config.qrSecret, { kind: 'T', id: 1 }),
    });
    expect(again.body).toMatchObject({ revision: 3, node: { id: 'A1' } });

    await api.dispose();
    await db.close();
  });
});

describe('postgres schema', () => {
  it('moves a database of the old schema to the new names and keeps its rows', async () => {
    const db = new PGlite();
    await db.waitReady;
    // The tables as an older deploy left them: the move count was `step`, the log `step_log`.
    await db.exec(`
      create table team (
        id int primary key,
        node text,
        state jsonb not null default '{}',
        step int not null default 0,
        finished_at timestamptz,
        updated_at timestamptz not null default now(),
        started_at timestamptz
      );
      create table step_log (
        id bigserial primary key,
        team_id int not null references team (id) on delete cascade,
        at timestamptz not null default now(),
        action text not null,
        from_node text,
        to_node text,
        state jsonb not null
      );
      create index step_log_at on step_log (at desc);
      create index step_log_team on step_log (team_id, id);
      create table story_interval (
        id bigserial primary key,
        team_id int not null references team (id) on delete cascade,
        started_at timestamptz not null,
        ended_at timestamptz not null
      );
      create table game (id int primary key check (id = 1), started_at timestamptz);
      alter table game add column closed boolean not null default false;
      alter table game add column closed_changed_at timestamptz;
      insert into game (id, closed, closed_changed_at) values (1, true, '2027-05-15T09:00:00Z');
      insert into team (id, node, state, step) values (1, 'A2', '{"gold": 5}', 7);
      insert into step_log (team_id, action, from_node, to_node, state)
        values (1, 'choice:1', 'A1', 'A2', '{"gold": 5}');
    `);
    const migrated = makePostgresStore(pgliteClient(db));
    expect(await run(migrated.getTeam(1))).toMatchObject({ node: 'A2', revision: 7 });
    // The game closed before pauses were recorded has its pause from when it closed.
    expect(await run(migrated.listPauses())).toEqual([
      { startedAt: new Date('2027-05-15T09:00:00Z'), endedAt: undefined },
    ]);
    expect(await run(migrated.recentLog(5))).toMatchObject([
      { teamId: 1, action: 'choice:1', fromNode: 'A1', toNode: 'A2' },
    ]);
    // New rows go on in the renamed log, and a second instance applies the schema without harm.
    const team = await run(migrated.getTeam(1));
    await run(
      migrated.moveTeam(1, team!.revision, {
        node: 'B1',
        state: { gold: 5 },
        finished: false,
        action: 'choice:0',
      }),
    );
    const again = makePostgresStore(pgliteClient(db));
    expect((await run(again.recentLog(5))).map(({ action }) => action)).toEqual([
      'choice:0',
      'choice:1',
    ]);
    const tables = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = current_schema()`,
    );
    const names = tables.rows.map(({ table_name }) => table_name);
    expect(names).toContain('action_log');
    expect(names).not.toContain('step_log');
    expect(names).not.toContain('story_interval');
    await db.close();
  });
});
