import { encodeQr } from '@gamebook/core';
import { Effect, Layer } from 'effect';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { SAMPLE } from '../../core/test/fixtures.ts';
import { LOCK_LEASE_MS } from '../src/server/game.ts';
import {
  emptyMemoryData,
  handlerFromEnv,
  makeHandler,
  MemoryStoreLayer,
  type ServerConfigShape,
} from '../src/server/index.ts';
import { makeMemoryStore } from '../src/server/store-memory.ts';
import { Store, StoreError, type StoreShape } from '../src/server/store.ts';
import { COMPACT, readPlayerView } from './compact.ts';

const LEASE = LOCK_LEASE_MS;

const config: ServerConfigShape = {
  adminPassword: 'heslo',
  qrSecret: 'qr-secret',
  sessionSecret: 'session-secret',
  insecureCookies: true,
};
/** The data behind the shared handler, so a test can put a team's first scan into the past. */
const shared = emptyMemoryData();
const { handler, dispose } = makeHandler(config, MemoryStoreLayer(shared), SAMPLE);
afterAll(() => dispose());

/** Minimal client with its own cookie jar, like one phone. */
const device = (
  handle = handler,
  extraHeaders: Readonly<Record<string, string>> = {},
  // The jar is updated in place as cookies arrive, like a browser's.
  jar = new Map<string, string>(),
) => {
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...extraHeaders,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(';');
      const [name, value] = pair!.split('=');
      jar.set(name!, value!);
    }

    const text = await response.text();
    // oxlint-disable-next-line typescript/no-explicit-any -- the tests read answers loosely.
    const raw: any = text === '' ? undefined : JSON.parse(text);
    // The polled answers come compact; the tests read them as the objects the client decodes.
    const fromWire = response.status === 200 ? COMPACT[path] : undefined;
    return { status: response.status, body: fromWire === undefined ? raw : fromWire(raw), raw };
  };

  return Object.assign(call, { jar });
};

describe('api', () => {
  const admin = device();

  it('protects admin endpoints', async () => {
    expect((await admin('GET', '/api/admin/overview')).status).toBe(401);
    expect((await admin('POST', '/api/admin/login', { password: 'špatně' })).status).toBe(401);
    expect((await admin('POST', '/api/admin/login', { password: 'heslo' })).status).toBe(204);
    expect((await admin('GET', '/api/admin/overview')).status).toBe(200);
  });

  it('serves the story graph to the admin', async () => {
    const graph = (await admin('GET', '/api/admin/story')).body;
    expect(graph.order).toEqual(['INTRO', 'A1', 'A2', 'B1', 'OUTRO']);
    expect(graph).toMatchObject({ start: 'A1', nodes: { A1: { type: 'start', reached: true } } });
    expect(graph.nodes.B1.preview.segments[0]).toContain('chudou pokrývku hlavy');
  });

  it('shows the intro to anyone', async () => {
    expect((await device()('GET', '/api/player/intro')).body).toEqual({
      started: false,
      closed: false,
      segments: [{ theme: 'intro', content: '# Hra\n\nNaskenujte kód svého týmu.' }],
    });
  });

  it('plays a test run without storing anything', async () => {
    const play = (body: unknown) => admin('POST', '/api/admin/playtest', body);
    const at = (step: { readonly node: string; readonly state: unknown }) => ({
      node: step.node,
      state: step.state,
    });
    // From the intro a team's login code (or skipping it) leads to the start.
    const start = (await play({})).body;
    expect(start).toMatchObject({ node: 'A1', state: { gold: 100 }, view: { choices: [{}, {}] } });
    const lisky = await encodeQr(config.qrSecret, { kind: 'T', id: 2 });
    // The login code decides the team the content is shown for; skipping it means the first one.
    expect(start.team).toEqual({ id: 1, name: 'Vlci' });
    const asLisky = (await play({ move: { code: lisky } })).body;
    expect(asLisky).toEqual({ ...start, team: { id: 2, name: 'Lišky' } });
    const b1Path = (await play({ position: at(start), team: 2, move: { choice: 0 } })).body;
    expect(b1Path.team.name).toBe('Lišky');
    const c1 = await play({ position: at(b1Path), team: 2, move: { choice: 0 } });
    expect(c1.body.view.segments[0].content).toBe('Prohráli jste, týme Lišky.');
    const qrCode = await encodeQr(config.qrSecret, { kind: 'L', id: 32 });
    expect((await play({ move: { code: qrCode } })).body._tag).toBe('InvalidCode');

    const a2 = (await play({ position: at(start), move: { choice: 1 } })).body;
    // The test run names the codes, so the admin can skip scanning one.
    expect(a2).toMatchObject({
      node: 'A2',
      state: { gold: 80, hatColor: 'green' },
      view: { scan: true, scans: [{ id: 32, name: 'Místo 32' }, { id: 33 }] },
    });
    // A real code works too and is checked like in the game.
    expect((await play({ position: at(a2), move: { code: qrCode } })).body.node).toBe('B1');
    expect((await play({ position: at(a2), move: { code: 'L-32-AAAA' } })).body._tag).toBe(
      'InvalidCode',
    );
    const b1 = (await play({ position: at(a2), move: { scan: 33 } })).body;
    expect(b1).toMatchObject({ node: 'B1', state: { gold: 130 } });
    expect(b1.view.choices.map((choice: { readonly label: string }) => choice.label)).toEqual([
      'Bojovat',
      'Koupit meč',
    ]);

    expect((await play({ position: at(b1), move: { scan: 32 } })).body.reason).toBe('no-scan');
    // Sent under its former name, so phones on the previous build still decode it.
    expect((await play({ position: at(a2), move: { scan: 34 } })).body).toMatchObject({
      reason: 'wrong-location',
      message: 'Tento kód vás teď nikam nevede.',
    });
    expect((await admin('GET', '/api/admin/overview')).body.log).toEqual([]);
  });

  it('plays a game end to end', async () => {
    await admin('POST', '/api/admin/game/start');
    // Teams come from the story; one that never logged in has not started.
    const before = (await admin('GET', '/api/admin/overview')).body.teams;
    expect(before).toMatchObject([
      { id: 1, name: 'Vlci', revision: 0 },
      { id: 2, name: 'Lišky', revision: 0 },
    ]);
    expect(before[0].node).toBeUndefined();

    const codes: readonly { readonly kind: string; readonly id: number; readonly code: string }[] =
      (await admin('GET', '/api/admin/codes')).body;
    const login = codes.find((entry) => entry.kind === 'T')!.code;
    const studna = codes.find((entry) => entry.kind === 'L' && entry.id === 32)!.code;
    // Codes come from the story; a validly signed code it does not have is refused.
    expect(codes.filter((entry) => entry.kind === 'L').map((entry) => entry.id)).toEqual([32, 33]);
    expect(codes.filter((entry) => entry.kind === 'T').map((entry) => entry.id)).toEqual([1, 2]);
    const gone = await encodeQr(config.qrSecret, { kind: 'T', id: 3 });
    const sklep = await encodeQr(config.qrSecret, { kind: 'L', id: 34 });
    expect(studna).toBe(await encodeQr(config.qrSecret, { kind: 'L', id: 32 }));

    const phone = device();
    const tablet = device();
    expect((await phone('GET', '/api/player/state')).status).toBe(401);
    expect((await phone('POST', '/api/player/login', { code: studna })).status).toBe(400);
    expect((await phone('POST', '/api/player/login', { code: 'T-1-AAAA' })).status).toBe(400);
    expect((await phone('POST', '/api/player/login', { code: gone })).body.message).toBe(
      'Tento tým už ve hře není.',
    );

    const start = await phone('POST', '/api/player/login', { code: login });
    expect(start.status).toBe(200);
    expect(start.body).toMatchObject({
      team: { name: 'Vlci' },
      status: 'playing',
      node: { id: 'A1', segments: [{ theme: 'intro' }] },
    });
    // The team plays on the phone, which logged in first; the tablet waits without the node.
    const waiting = await tablet('POST', '/api/player/login', { code: login });
    expect(waiting.body).toMatchObject({ team: { name: 'Vlci' }, status: 'locked' });
    expect(waiting.body.node).toBeUndefined();

    const revision = start.body.revision;
    expect(
      await tablet('POST', '/api/player/choose', { index: 1, expectedRevision: revision }),
    ).toMatchObject({
      status: 409,
      body: { _tag: 'DeviceLocked', message: 'Tento telefon teď za váš tým nehraje.' },
    });
    const moved = await phone('POST', '/api/player/choose', {
      index: 1,
      expectedRevision: revision,
    });
    // Which codes lead where stays on the server; the client only learns it has to scan.
    expect(moved.body.node).toEqual({
      id: 'A2',
      type: 'passage',
      segments: [
        { theme: 'default', content: 'Jděte ke studni na nádvoří, nebo k bráně.' },
        { theme: 'description', content: 'Setmělo se.' },
      ],
      choices: [],
      scan: true,
      timeStops: false,
    });
    // A move sent again from the old revision (its answer was lost) gets a conflict.
    const late = await phone('POST', '/api/player/choose', {
      index: 0,
      expectedRevision: revision,
    });
    expect(late).toMatchObject({ status: 409, body: { _tag: 'RevisionConflict' } });

    const view = (await phone('GET', '/api/player/state')).body;
    expect(view.node.id).toBe('A2');
    expect(
      (await phone('POST', '/api/player/choose', { index: 0, expectedRevision: view.revision }))
        .body.reason,
    ).toBe('scan-required');
    expect(
      (await phone('POST', '/api/player/scan', { code: login, expectedRevision: view.revision }))
        .status,
    ).toBe(400);
    expect(
      (await phone('POST', '/api/player/scan', { code: sklep, expectedRevision: view.revision }))
        .body,
    ).toMatchObject({ _tag: 'InvalidCode', message: 'Tento QR kód už neplatí.' });

    const b1 = await phone('POST', '/api/player/scan', {
      code: studna,
      expectedRevision: view.revision,
    });
    expect(b1.body).toMatchObject({ status: 'playing', node: { id: 'B1', scan: false } });
    expect(
      (
        await phone('POST', '/api/player/scan', {
          code: studna,
          expectedRevision: b1.body.revision,
        })
      ).body.reason,
    ).toBe('no-scan');
    expect(b1.body.node.segments[0].content).toContain('chudou pokrývku hlavy');
    expect(b1.body.node.choices).toEqual([{ index: 0, label: 'Bojovat' }]);

    const end = await phone('POST', '/api/player/choose', {
      index: 0,
      expectedRevision: b1.body.revision,
    });
    expect(end.body).toMatchObject({ status: 'finished', node: { id: 'OUTRO', type: 'end' } });
    expect(end.body.node.segments[0].content).toBe('Prohráli jste, týme Vlci.');
    // The ending is for every device of the team, the waiting one too.
    expect((await tablet('GET', '/api/player/state')).body).toMatchObject({
      status: 'finished',
      node: { id: 'OUTRO' },
    });

    const overview = (await admin('GET', '/api/admin/overview')).body;
    expect(overview.teams[0]).toMatchObject({
      node: 'OUTRO',
      finished: true,
      devices: 2,
      state: { gold: 80 },
    });
    expect(overview.visits).toEqual({ A1: 1, A2: 1, B1: 1, OUTRO: 1 });
    expect(overview.log.map((entry: { readonly action: string }) => entry.action)).toEqual([
      'choice:0',
      'scan:32',
      'choice:1',
      'start',
    ]);
  });

  it('measures the game from the first login to the end', async () => {
    const lisky = await encodeQr(config.qrSecret, { kind: 'T', id: 2 });
    const team = async () => (await admin('GET', '/api/admin/overview')).body.teams[1];
    expect((await team()).playtimeMs).toBeUndefined();
    expect((await team()).resultMs).toBeUndefined();

    // The clock runs from the first login.
    const phone = device();
    const start = (await phone('POST', '/api/player/login', { code: lisky })).body;
    expect(start.node.timeStops).toBe(false);
    expect((await team()).playtimeMs).toBeGreaterThanOrEqual(0);
    // Phones no longer report reading.
    expect((await phone('POST', '/api/player/story-time', { intervals: [] })).status).toBe(404);

    // The clock stops at the end.
    const a2 = await phone('POST', '/api/player/choose', {
      index: 1,
      expectedRevision: start.revision,
    });
    const studna = await encodeQr(config.qrSecret, { kind: 'L', id: 32 });
    const b1 = await phone('POST', '/api/player/scan', {
      code: studna,
      expectedRevision: a2.body.revision,
    });
    await phone('POST', '/api/player/choose', { index: 0, expectedRevision: b1.body.revision });
    const done = await team();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect((await team()).playtimeMs).toBe(done.playtimeMs);
    // The times themselves are sent too, so the admin can count to the second.
    expect(Date.parse(done.finishedAt) - Date.parse(done.startedAt)).toBe(done.playtimeMs);
    // The sample story has no chapters, so all of the time counts.
    expect(done.resultMs).toBe(done.playtimeMs);
    expect(done.phase).toBeUndefined();

    // A reset starts over and logs the phones out, so the next login starts the clock.
    const reset = (await admin('POST', '/api/admin/teams/2/reset')).body;
    expect(reset).toMatchObject({ devices: 0 });
    expect(reset.playtimeMs).toBeUndefined();
    expect(reset.startedAt).toBeUndefined();
    expect(
      (await phone('POST', '/api/player/scan', { code: studna, expectedRevision: reset.revision }))
        .status,
    ).toBe(401);
    expect((await team()).playtimeMs).toBeUndefined();
    await phone('POST', '/api/player/login', { code: lisky });
    expect((await team()).playtimeMs).toBeGreaterThanOrEqual(0);
  });

  it('splits the times between the chapters and tells where a team is', async () => {
    const lisky = await encodeQr(config.qrSecret, { kind: 'T', id: 2 });
    await device()('POST', '/api/player/login', { code: lisky });
    const overview = (await admin('GET', '/api/admin/overview')).body;
    // The sample story has no chapters: the team is between them, and that counts.
    expect(overview.chapters).toEqual([]);
    expect(overview.teams[1].phase).toMatchObject({ counts: true });
    expect(overview.teams[1].phase.chapter).toBeUndefined();
    expect(overview.teams[1].phase.ms).toBeGreaterThanOrEqual(0);

    const breakdown = (await admin('GET', '/api/admin/time-breakdown')).body;
    expect(breakdown.chapters).toEqual([]);
    // The whole game so far lies between the start and the end.
    expect(breakdown.gaps).toEqual([{ from: '', to: '' }]);
    expect(breakdown.teams.map((team: { readonly id: number }) => team.id)).toEqual([1, 2]);
    expect(Object.keys(breakdown.teams[1].gaps)).toEqual(['>']);
  });

  it('keeps the first login as the start, whoever logs in later', async () => {
    const vlci = await encodeQr(config.qrSecret, { kind: 'T', id: 1 });
    const team = async () => (await admin('GET', '/api/admin/overview')).body.teams[0];
    await admin('POST', '/api/admin/teams/1/reset');
    const phone = device();
    await phone('POST', '/api/player/login', { code: vlci });
    // For the test the first login was a minute ago, so a later one would visibly move it.
    const first = new Date(Date.now() - 60_000);
    shared.teams.set(1, { ...shared.teams.get(1)!, startedAt: first });

    // The same phone again, and another one.
    await phone('POST', '/api/player/login', { code: vlci });
    await device()('POST', '/api/player/login', { code: vlci });
    expect((await team()).startedAt).toBe(first.toISOString());
    expect((await team()).playtimeMs).toBeGreaterThanOrEqual(60_000);
  });

  it('resets the time of a team and keeps its progress', async () => {
    const vlci = await encodeQr(config.qrSecret, { kind: 'T', id: 1 });
    const team = async () => (await admin('GET', '/api/admin/overview')).body.teams[0];
    await admin('POST', '/api/admin/teams/1/reset');
    const phone = device();
    const start = (await phone('POST', '/api/player/login', { code: vlci })).body;
    const a2 = (
      await phone('POST', '/api/player/choose', { index: 1, expectedRevision: start.revision })
    ).body;
    shared.teams.set(1, { ...shared.teams.get(1)!, startedAt: new Date(Date.now() - 600_000) });
    const before = await team();
    expect(before.playtimeMs).toBeGreaterThanOrEqual(600_000);

    // The times are gone and the phones logged out; the node, the state and the revision stay.
    const reset = await admin('POST', '/api/admin/teams/1/reset-time');
    expect(reset.status).toBe(200);
    expect(reset.body).toMatchObject({
      node: before.node,
      state: before.state,
      revision: before.revision,
      devices: 0,
    });
    expect(reset.body.startedAt).toBeUndefined();
    expect(reset.body.playtimeMs).toBeUndefined();
    expect((await phone('GET', '/api/player/state')).status).toBe(401);
    expect((await team()).startedAt).toBeUndefined();
    // The organisers can see later why the team's time is shorter; it is no visit of the node.
    const overview = (await admin('GET', '/api/admin/overview')).body;
    expect(overview.log[0]).toMatchObject({
      teamId: 1,
      action: 'reset-time',
      fromNode: before.node,
    });
    expect(overview.log[0].toNode).toBeUndefined();

    // The next login starts the clock and the team goes on where it was.
    const back = (await phone('POST', '/api/player/login', { code: vlci })).body;
    expect(back).toMatchObject({ revision: a2.revision, node: { id: a2.node.id } });
    expect((await team()).playtimeMs).toBeLessThan(60_000);

    // A team at the end keeps its time: only a restart of its game clears it.
    const studna = await encodeQr(config.qrSecret, { kind: 'L', id: 32 });
    const b1 = await phone('POST', '/api/player/scan', {
      code: studna,
      expectedRevision: back.revision,
    });
    await phone('POST', '/api/player/choose', { index: 0, expectedRevision: b1.body.revision });
    expect((await team()).finished).toBe(true);
    const refused = await admin('POST', '/api/admin/teams/1/reset-time');
    expect(refused).toMatchObject({ status: 409, body: { _tag: 'TeamFinished' } });
    expect((await team()).startedAt).toBeDefined();

    expect((await admin('POST', '/api/admin/teams/3/reset-time')).status).toBe(404);
    expect((await device()('POST', '/api/admin/teams/1/reset-time')).status).toBe(401);
    await admin('POST', '/api/admin/teams/1/reset');
  });

  it('resets a team to the start', async () => {
    const reset = (await admin('POST', '/api/admin/teams/1/reset')).body;
    expect(reset).toMatchObject({ node: 'A1', finished: false, state: { gold: 100 } });
    expect((await admin('GET', '/api/admin/overview')).body.teams[0].node).toBe('A1');
    expect((await admin('POST', '/api/admin/teams/3/reset')).status).toBe(404);
  });

  it('resets every team for a new game', async () => {
    const vlci = await encodeQr(config.qrSecret, { kind: 'T', id: 1 });
    const phone = device();
    expect((await phone('POST', '/api/player/login', { code: vlci })).status).toBe(200);

    const teams = (await admin('POST', '/api/admin/teams/reset')).body;
    expect(teams).toMatchObject([
      { id: 1, node: 'A1', state: { gold: 100 }, devices: 0 },
      { id: 2, node: 'A1', state: { gold: 100 }, devices: 0 },
    ]);
    // The game is not started any more: the phones are logged out and cannot log in until the
    // organisers start it again.
    expect((await admin('GET', '/api/admin/overview')).body.game).toEqual({ closed: false });
    expect((await phone('GET', '/api/player/state')).status).toBe(401);
    expect((await phone('POST', '/api/player/login', { code: vlci })).status).toBe(409);
    await admin('POST', '/api/admin/game/start');
    expect((await phone('POST', '/api/player/login', { code: vlci })).status).toBe(200);
  });
});

describe('game start', () => {
  it('lets teams in only once the organisers start the game', async () => {
    const fresh = makeHandler(config, MemoryStoreLayer(), SAMPLE);
    const admin = device(fresh.handler);
    await admin('POST', '/api/admin/login', { password: config.adminPassword });
    const vlci = await encodeQr(config.qrSecret, { kind: 'T', id: 1 });
    const phone = device(fresh.handler);
    expect((await admin('GET', '/api/admin/overview')).body.game).toEqual({ closed: false });
    const early = await phone('POST', '/api/player/login', { code: vlci });
    expect(early).toMatchObject({ status: 409, body: { _tag: 'GameNotStarted' } });
    expect((await admin('GET', '/api/admin/overview')).body.teams[0].startedAt).toBeUndefined();

    const started = (await admin('POST', '/api/admin/game/start')).body;
    expect(typeof started.startedAt).toBe('string');
    // Starting again changes nothing.
    expect((await admin('POST', '/api/admin/game/start')).body).toEqual(started);
    expect((await admin('GET', '/api/admin/overview')).body.game).toEqual(started);

    // The team's clock runs from its first login after the start.
    expect((await phone('POST', '/api/player/login', { code: vlci })).status).toBe(200);
    const team = (await admin('GET', '/api/admin/overview')).body.teams[0];
    expect(Date.parse(team.startedAt)).toBeGreaterThanOrEqual(Date.parse(started.startedAt));
    expect(team.playtimeMs).toBeGreaterThanOrEqual(0);
    expect(team.finishedAt).toBeUndefined();
    await fresh.dispose();
  });
});

describe('admin against the players', () => {
  it('resets and moves a team whatever its devices do at the same moment', async () => {
    // Between the admin's read of the team and its write, a player's move gets in: the memory
    // store's `ensureTeam` (how the admin reads the team) moves the team right after reading it.
    const inner = makeMemoryStore();
    const racing: StoreShape = {
      ...inner,
      ensureTeam: (id) =>
        Effect.gen(function* () {
          const team = yield* inner.ensureTeam(id);
          yield* inner.moveTeam(id, team.revision, {
            node: 'B1',
            state: { gold: 0 },
            finished: false,
            action: 'choice:0',
          });
          return team;
        }),
    };
    const raced = makeHandler(config, Layer.succeed(Store, racing), SAMPLE);
    const call = device(raced.handler);
    await call('POST', '/api/admin/login', { password: config.adminPassword });

    const reset = await call('POST', '/api/admin/teams/1/reset');
    expect(reset.status).toBe(200);
    expect(reset.body).toMatchObject({ node: 'A1', state: { gold: 100 } });
    const afterReset = await Effect.runPromise(inner.getTeam(1));
    expect(afterReset).toMatchObject({ node: 'A1', state: { gold: 100 }, revision: 2 });

    const moved = await call('POST', '/api/admin/teams/1/move', { node: 'A2', state: { gold: 5 } });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ node: 'A2', state: { gold: 5 } });
    const afterMove = await Effect.runPromise(inner.getTeam(1));
    expect(afterMove).toMatchObject({ node: 'A2', state: { gold: 5 }, revision: 4 });

    const log = await Effect.runPromise(inner.recentLog(10));
    expect(log.map((entry) => entry.action)).toEqual(['admin', 'choice:0', 'reset', 'choice:0']);
    await raced.dispose();
  });
});

describe('a state the game cannot hold', () => {
  const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

  it('fills the keys an admin leaves out from the start and refuses NaN', async () => {
    const data = emptyMemoryData();
    const fresh = makeHandler(config, MemoryStoreLayer(data), SAMPLE);
    const admin = device(fresh.handler);
    await admin('POST', '/api/admin/login', { password: config.adminPassword });
    await admin('POST', '/api/admin/game/start');
    // `{}` alone would make the story count `gold - 20` of nothing: the start's gold fills in.
    const moved = await admin('POST', '/api/admin/teams/1/move', { node: 'A1', state: {} });
    expect(moved.status).toBe(200);
    expect(moved.body.state).toEqual({ gold: 100, hatColor: 'red' });
    expect(
      (await admin('POST', '/api/admin/teams/1/move', { node: 'toString', state: {} })).status,
    ).toBe(404);
    expect(
      (await admin('POST', '/api/admin/playtest', { position: { node: '__proto__', state: {} } }))
        .status,
    ).toBe(404);

    // A move whose nextState gives NaN is refused and the team stays; the row stays readable.
    const phone = device(fresh.handler);
    const login = (await admin('GET', '/api/admin/codes')).body.find(
      (entry: { kind: string; id: number }) => entry.kind === 'T' && entry.id === 1,
    ).code;
    await phone('POST', '/api/player/login', { code: login });
    const before = await run(makeMemoryStore(data).getTeam(1));
    const broken = { ...before!, state: { gold: 'sto' } };
    data.teams.set(1, broken);
    const chosen = await phone('POST', '/api/player/choose', {
      index: 1,
      expectedRevision: broken.revision,
    });
    expect(chosen.status).toBe(422);
    expect(chosen.body).toMatchObject({ _tag: 'InvalidMove', reason: 'broken-state' });
    expect((await run(makeMemoryStore(data).getTeam(1)))?.revision).toBe(broken.revision);
    expect((await admin('GET', '/api/admin/overview')).status).toBe(200);
    await fresh.dispose();
  });
});

describe('closed game', () => {
  it('lets nobody play while closed and lists the logged-in devices', async () => {
    const fresh = makeHandler(config, MemoryStoreLayer(), SAMPLE);
    const admin = device(fresh.handler);
    await admin('POST', '/api/admin/login', { password: config.adminPassword });
    // Before the start the intro says so and the login is refused.
    const intro = () => device(fresh.handler)('GET', '/api/player/intro');
    expect((await intro()).body).toMatchObject({ started: false, closed: false });
    await admin('POST', '/api/admin/game/start');
    expect((await intro()).body).toMatchObject({ started: true, closed: false });
    const login = await encodeQr(config.qrSecret, { kind: 'T', id: 1 });
    const studna = await encodeQr(config.qrSecret, { kind: 'L', id: 32 });
    const phone = device(fresh.handler, {
      'x-forwarded-for': '203.0.113.7, 10.0.0.1',
      'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
    });
    const started = await phone('POST', '/api/player/login', { code: login });
    expect(started.status).toBe(200);

    expect((await admin('GET', '/api/admin/overview')).body.game).toMatchObject({
      closed: false,
      startedAt: expect.any(String),
    });
    const before = (await admin('GET', '/api/admin/devices')).body;
    expect(before.bans).toEqual([]);
    expect(before.devices).toMatchObject([
      {
        teamId: 1,
        teamName: 'Vlci',
        active: true,
        ip: '203.0.113.7',
        userAgent: expect.stringContaining('iPhone'),
      },
    ]);
    // The device stands for its session without revealing the cookie.
    expect(before.devices[0].id).toMatch(/^[0-9a-f]{12}$/);
    expect(phone.jar.get('gb_session')).not.toContain(before.devices[0].id);

    const closed = await admin('POST', '/api/admin/game/closed', { closed: true });
    expect(closed.body).toMatchObject({ closed: true, closedChangedAt: expect.any(String) });
    expect((await device(fresh.handler)('GET', '/api/player/intro')).body.closed).toBe(true);

    // A logged-in device stays logged in but sees no node and cannot move.
    const state = (await phone('GET', '/api/player/state')).body;
    expect(state).toMatchObject({ status: 'closed', revision: started.body.revision });
    expect(state.node).toBeUndefined();
    const scan = await phone('POST', '/api/player/scan', {
      code: studna,
      expectedRevision: started.body.revision,
    });
    expect(scan).toMatchObject({ status: 423, body: { _tag: 'GameClosed' } });
    expect(
      (
        await phone('POST', '/api/player/choose', {
          index: 0,
          expectedRevision: started.body.revision,
        })
      ).status,
    ).toBe(423);
    // A new device cannot log in, but a wrong code is still named as such.
    const tablet = device(fresh.handler);
    expect((await tablet('POST', '/api/player/login', { code: login })).status).toBe(423);
    expect((await tablet('POST', '/api/player/login', { code: studna })).status).toBe(400);
    // A refused login gives the device no id yet.
    expect(tablet.jar.get('gb_device')).toBeUndefined();
    // The admin's test run goes on.
    expect((await admin('POST', '/api/admin/playtest', {})).status).toBe(200);
    // A team that has finished keeps its ending while the game is closed.
    await admin('POST', '/api/admin/teams/2/move', { node: 'OUTRO', state: {} });
    const laptop = device(fresh.handler);
    await admin('POST', '/api/admin/game/closed', { closed: false });
    const other = await encodeQr(config.qrSecret, { kind: 'T', id: 2 });
    expect((await laptop('POST', '/api/player/login', { code: other })).status).toBe(200);
    await admin('POST', '/api/admin/game/closed', { closed: true });
    expect((await laptop('GET', '/api/player/state')).body).toMatchObject({
      status: 'finished',
      node: { id: 'OUTRO' },
    });

    await admin('POST', '/api/admin/game/closed', { closed: false });
    const reopened = (await phone('GET', '/api/player/state')).body;
    expect(reopened).toMatchObject({ status: 'playing', node: { id: 'A1' } });
    expect((await tablet('POST', '/api/player/login', { code: login })).status).toBe(200);
    // The phone, the tablet and the laptop of the finished team.
    expect((await admin('GET', '/api/admin/devices')).body.devices).toHaveLength(3);
    await fresh.dispose();
  });
});

describe('game time and pauses', () => {
  it('leaves the times the game was closed out of the play time', async () => {
    const data = emptyMemoryData();
    const fresh = makeHandler(config, MemoryStoreLayer(data), SAMPLE);
    const admin = device(fresh.handler);
    await admin('POST', '/api/admin/login', { password: config.adminPassword });
    await admin('POST', '/api/admin/game/start');
    const phone = device(fresh.handler);
    await phone('POST', '/api/player/login', {
      code: await encodeQr(config.qrSecret, { kind: 'T', id: 1 }),
    });
    const playtime = async (): Promise<number> =>
      (await admin('GET', '/api/admin/overview')).body.teams[0].playtimeMs;

    // Ten minutes on the way, of which the game was closed for three.
    const now = Date.now();
    data.teams.set(1, { ...data.teams.get(1)!, startedAt: new Date(now - 600_000) });
    data.pauses = [{ startedAt: new Date(now - 400_000), endedAt: new Date(now - 220_000) }];
    expect(await playtime()).toBeGreaterThanOrEqual(420_000);
    expect(await playtime()).toBeLessThan(421_000);

    // A pause that runs now stops the clock; one before the first login counts for nothing.
    data.pauses = [{ startedAt: new Date(now - 900_000), endedAt: new Date(now - 700_000) }];
    await admin('POST', '/api/admin/game/closed', { closed: true });
    const stopped = await playtime();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await playtime()).toBe(stopped);
    expect(data.pauses).toHaveLength(2);
    // Closing again keeps the one pause; opening ends it and the clock runs on.
    await admin('POST', '/api/admin/game/closed', { closed: true });
    expect(data.pauses).toHaveLength(2);
    await admin('POST', '/api/admin/game/closed', { closed: false });
    expect(data.pauses.every(({ endedAt }) => endedAt !== undefined)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await playtime()).toBeGreaterThan(stopped);
    await fresh.dispose();
  });
});

describe('devices from the admin', () => {
  it('logs a device out, bans one and unbans it', async () => {
    const fresh = makeHandler(config, MemoryStoreLayer(), SAMPLE);
    const admin = device(fresh.handler);
    await admin('POST', '/api/admin/login', { password: config.adminPassword });
    // Before the start the intro says so and the login is refused.
    const intro = () => device(fresh.handler)('GET', '/api/player/intro');
    expect((await intro()).body).toMatchObject({ started: false, closed: false });
    await admin('POST', '/api/admin/game/start');
    expect((await intro()).body).toMatchObject({ started: true, closed: false });
    const login = await encodeQr(config.qrSecret, { kind: 'T', id: 1 });
    const other = await encodeQr(config.qrSecret, { kind: 'T', id: 2 });
    type Listed = readonly { readonly id: string; readonly bannable: boolean }[];
    const devices = async (): Promise<Listed> =>
      (await admin('GET', '/api/admin/devices')).body.devices;
    const phone = device(fresh.handler);
    const tablet = device(fresh.handler);
    // Each device is told apart by logging in one at a time, not by the order of the list.
    await phone('POST', '/api/player/login', { code: login });
    const [phoneDevice] = await devices();
    await tablet('POST', '/api/player/login', { code: login });
    const tabletDevice = (await devices()).find(({ id }) => id !== phoneDevice!.id);
    expect([phoneDevice?.bannable, tabletDevice?.bannable]).toEqual([true, true]);
    // Every device gets its own id that outlives the session.
    expect(phone.jar.get('gb_device')).toMatch(/^[0-9a-f-]{36}$/);
    expect(phone.jar.get('gb_device')).not.toBe(tablet.jar.get('gb_device'));

    expect((await admin('POST', '/api/admin/devices/nobody/logout')).status).toBe(404);
    expect((await admin('POST', `/api/admin/devices/${phoneDevice!.id}/logout`)).status).toBe(204);
    expect((await phone('GET', '/api/player/state')).status).toBe(401);
    expect(await devices()).toHaveLength(1);
    // A logged-out device logs in again, with the same id.
    const deviceCookie = phone.jar.get('gb_device');
    expect((await phone('POST', '/api/player/login', { code: login })).status).toBe(200);
    expect(phone.jar.get('gb_device')).toBe(deviceCookie);

    expect((await admin('POST', `/api/admin/devices/${tabletDevice!.id}/ban`)).status).toBe(204);
    expect((await tablet('GET', '/api/player/state')).status).toBe(401);
    // Banned, the device logs in to no team.
    const refused = await tablet('POST', '/api/player/login', { code: other });
    expect(refused).toMatchObject({ status: 403, body: { _tag: 'DeviceBanned' } });
    expect((await phone('GET', '/api/player/state')).status).toBe(200);
    const overview = (await admin('GET', '/api/admin/devices')).body;
    expect(overview.devices).toHaveLength(1);
    expect(overview.bans).toMatchObject([{ teamId: 1, teamName: 'Vlci' }]);
    expect(overview.bans[0].id).toMatch(/^[0-9a-f]{12}$/);

    expect((await admin('POST', `/api/admin/bans/${overview.bans[0].id}/remove`)).status).toBe(204);
    expect((await admin('POST', `/api/admin/bans/${overview.bans[0].id}/remove`)).status).toBe(404);
    expect((await tablet('POST', '/api/player/login', { code: other })).status).toBe(200);
    await fresh.dispose();
  });

  it('gives a device that sends a foreign id its own, so it can be banned', async () => {
    const fresh = makeHandler(config, MemoryStoreLayer(), SAMPLE);
    const admin = device(fresh.handler);
    await admin('POST', '/api/admin/login', { password: config.adminPassword });
    await admin('POST', '/api/admin/game/start');
    const forged = device(fresh.handler, {}, new Map([['gb_device', 'x']]));
    const login = await encodeQr(config.qrSecret, { kind: 'T', id: 1 });
    expect((await forged('POST', '/api/player/login', { code: login })).status).toBe(200);
    expect(forged.jar.get('gb_device')).toMatch(/^[0-9a-f-]{36}$/);
    const [listed] = (await admin('GET', '/api/admin/devices')).body.devices;
    expect(listed.bannable).toBe(true);
    await fresh.dispose();
  });

  it('refuses a session that slipped in while its device was being banned', async () => {
    const store = makeMemoryStore();
    const old = new Date(Date.now() - 60_000);
    await Effect.runPromise(store.ensureTeam(1));
    const client = { ip: undefined, userAgent: undefined, deviceId: 'device-late' };
    await Effect.runPromise(
      store.banDevice({ deviceId: 'device-late', teamId: 1, ip: undefined, userAgent: undefined }),
    );
    // The login checked the ban before it existed and creates its session only now.
    await Effect.runPromise(store.createSession('late', 1, client));
    expect(await Effect.runPromise(store.touchSession('late', old, LEASE))).toBeUndefined();
  });

  it('lets one device of a team play at a time and hands the lock over', async () => {
    const data = emptyMemoryData();
    const fresh = makeHandler(config, MemoryStoreLayer(data), SAMPLE);
    const admin = device(fresh.handler);
    await admin('POST', '/api/admin/login', { password: config.adminPassword });
    await admin('POST', '/api/admin/game/start');
    const vlci = await encodeQr(config.qrSecret, { kind: 'T', id: 1 });
    const lisky = await encodeQr(config.qrSecret, { kind: 'T', id: 2 });
    const status = async (phone: ReturnType<typeof device>) =>
      (await phone('GET', '/api/player/state')).body.status;

    // The first device to log in plays; the second waits.
    const phone = device(fresh.handler);
    const tablet = device(fresh.handler);
    expect((await phone('POST', '/api/player/login', { code: vlci })).body.status).toBe('playing');
    expect((await tablet('POST', '/api/player/login', { code: vlci })).body.status).toBe('locked');
    expect(await status(tablet)).toBe('locked');
    const holders = async () =>
      (await admin('GET', '/api/admin/devices')).body.devices.map(
        (listed: { readonly holdsLock: boolean }) => listed.holdsLock,
      );
    // The most recently seen device first: the tablet, which waits.
    expect(await holders()).toEqual([false, true]);

    // A closed game says so on every device, the waiting one too.
    await admin('POST', '/api/admin/game/closed', { closed: true });
    expect(await status(tablet)).toBe('closed');
    await admin('POST', '/api/admin/game/closed', { closed: false });

    // The phone went silent: once its lock is not renewed for the lease, the tablet takes it.
    const lock = data.locks.get(1)!;
    data.locks.set(1, { ...lock, seenAt: new Date(Date.now() - LOCK_LEASE_MS - 1000) });
    expect(await status(tablet)).toBe('playing');
    expect(await status(phone)).toBe('locked');

    // A device that logs out lets go of the lock at once.
    await tablet('POST', '/api/player/logout');
    expect(await status(phone)).toBe('playing');

    // A device that switches to another team leaves the lock of the first one free.
    expect((await tablet('POST', '/api/player/login', { code: vlci })).body.status).toBe('locked');
    expect((await phone('POST', '/api/player/login', { code: lisky })).body.status).toBe('playing');
    expect(await status(tablet)).toBe('playing');

    // The organisers free the lock; the team's next device to ask takes it.
    const other = device(fresh.handler);
    expect((await other('POST', '/api/player/login', { code: lisky })).body.status).toBe('locked');
    const listed: readonly {
      readonly id: string;
      readonly teamId: number;
      readonly holdsLock: boolean;
    }[] = (await admin('GET', '/api/admin/devices')).body.devices;
    const holder = listed.find((entry) => entry.teamId === 2 && entry.holdsLock)!;
    expect((await admin('POST', `/api/admin/devices/${holder.id}/release-lock`)).status).toBe(204);
    // The phone asks more often, but does not take back the lock it was released from.
    expect(await status(phone)).toBe('locked');
    expect(await status(other)).toBe('playing');
    // Once the lease has passed, the released phone may take a free lock again.
    data.releases.set(2, {
      ...data.releases.get(2)!,
      at: new Date(Date.now() - LOCK_LEASE_MS - 1000),
    });
    await other('POST', '/api/player/logout');
    expect(await status(phone)).toBe('playing');

    // A released device does not get round the release by logging in anew, as long as the team
    // has another device to take over.
    const third = device(fresh.handler);
    expect((await third('POST', '/api/player/login', { code: lisky })).body.status).toBe('locked');
    const held: readonly {
      readonly id: string;
      readonly teamId: number;
      readonly holdsLock: boolean;
    }[] = (await admin('GET', '/api/admin/devices')).body.devices;
    const phoneId = held.find((entry) => entry.teamId === 2 && entry.holdsLock)!.id;
    await admin('POST', `/api/admin/devices/${phoneId}/release-lock`);
    expect((await phone('POST', '/api/player/login', { code: lisky })).body.status).toBe('locked');
    expect(await status(third)).toBe('playing');

    // A team's only device may log in anew after a release: there is nobody else to play.
    const solo = device(fresh.handler);
    await admin('POST', '/api/admin/teams/1/reset');
    expect((await solo('POST', '/api/player/login', { code: vlci })).body.status).toBe('playing');
    const soloId = (await admin('GET', '/api/admin/devices')).body.devices.find(
      (entry: { readonly teamId: number; readonly holdsLock: boolean }) =>
        entry.teamId === 1 && entry.holdsLock,
    ).id;
    await admin('POST', `/api/admin/devices/${soloId}/release-lock`);
    expect(await status(solo)).toBe('locked');
    expect((await solo('POST', '/api/player/login', { code: vlci })).body.status).toBe('playing');
    await admin('POST', '/api/admin/teams/1/reset');

    // A login whose answer got lost, sent again with the same attempt, replaces its first
    // session instead of waiting for its lock.
    await tablet('POST', '/api/player/logout');
    const attempt = crypto.randomUUID();
    const weak = device(fresh.handler);
    expect((await weak('POST', '/api/player/login', { code: vlci, attempt })).body.status).toBe(
      'playing',
    );
    weak.jar.clear();
    expect((await weak('POST', '/api/player/login', { code: vlci, attempt })).body.status).toBe(
      'playing',
    );
    expect(await status(weak)).toBe('playing');
    const vlciDevices = (await admin('GET', '/api/admin/devices')).body.devices.filter(
      (entry: { readonly teamId: number }) => entry.teamId === 1,
    );
    expect(vlciDevices).toHaveLength(1);
    await fresh.dispose();
  });

  it('says why a device from before the device ids cannot be banned', async () => {
    const data = emptyMemoryData();
    const fresh = makeHandler(config, MemoryStoreLayer(data), SAMPLE);
    const admin = device(fresh.handler);
    await admin('POST', '/api/admin/login', { password: config.adminPassword });
    await admin('POST', '/api/admin/game/start');
    const phone = device(fresh.handler);
    await phone('POST', '/api/player/login', {
      code: await encodeQr(config.qrSecret, { kind: 'T', id: 1 }),
    });
    // As if the session had been created before the device cookie existed.
    for (const [id, session] of data.sessions) {
      data.sessions.set(id, { ...session, deviceId: undefined });
    }

    const [listed] = (await admin('GET', '/api/admin/devices')).body.devices;
    expect(listed.bannable).toBe(false);
    const refused = await admin('POST', `/api/admin/devices/${listed.id}/ban`);
    expect(refused).toMatchObject({ status: 409, body: { _tag: 'DeviceNotBannable' } });
    await fresh.dispose();
  });
});

describe('admin password', () => {
  it('locks an address out after repeated wrong passwords and lets the right one in', async () => {
    const fresh = makeHandler(config, MemoryStoreLayer(), SAMPLE);
    const attacker = device(fresh.handler);
    const wrong = () => attacker('POST', '/api/admin/login', { password: 'nope' });
    const statuses = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      statuses.push((await wrong()).body.message);
    }

    expect(statuses.slice(0, 3)).toEqual(['Špatné heslo.', 'Špatné heslo.', 'Špatné heslo.']);
    expect(statuses[3]).toMatch(/^Příliš mnoho pokusů/);
    // Even the right password waits while the address is locked.
    const right = await attacker('POST', '/api/admin/login', { password: config.adminPassword });
    expect(right.status).toBe(401);
    expect(right.body.message).toMatch(/^Příliš mnoho pokusů/);
    // Another address is not affected.
    const other = device(fresh.handler, { 'x-forwarded-for': '10.0.0.2, 10.0.0.1' });
    expect(
      (await other('POST', '/api/admin/login', { password: config.adminPassword })).status,
    ).toBe(204);
    await fresh.dispose();
  }, 15_000);

  it('logs every admin out when the password changes', async () => {
    const first = makeHandler(config, MemoryStoreLayer(), SAMPLE);
    const admin = device(first.handler);
    await admin('POST', '/api/admin/login', { password: config.adminPassword });
    expect((await admin('GET', '/api/admin/me')).status).toBe(204);
    const changed = makeHandler({ ...config, adminPassword: 'jiné' }, MemoryStoreLayer(), SAMPLE);
    // The same cookie jar against the server with the new password.
    const sameJar = device(changed.handler, undefined, admin.jar);
    expect((await sameJar('GET', '/api/admin/me')).status).toBe(401);
    await first.dispose();
    await changed.dispose();
  });
});

describe('memory data', () => {
  it('outlives the handler, as when the code reloads in development', async () => {
    const memory = emptyMemoryData();
    memory.gameStartedAt = new Date();
    const login = async (send: (request: Request) => Promise<Response>) => {
      const code = await encodeQr(config.qrSecret, { kind: 'T', id: 1 });
      return send(
        new Request('http://localhost/api/player/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code }),
        }),
      );
    };

    const before = makeHandler(config, MemoryStoreLayer(memory), SAMPLE);
    const response = await login(before.handler);
    const cookie = response.headers
      .getSetCookie()
      .find((header) => header.startsWith('gb_session='))!
      .split(';')[0]!;
    await before.handler(
      new Request('http://localhost/api/player/choose', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ index: 1, expectedRevision: 1 }),
      }),
    );
    await before.dispose();

    const after = makeHandler(config, MemoryStoreLayer(memory), SAMPLE);
    const state = await after.handler(
      new Request('http://localhost/api/player/state', { headers: { cookie } }),
    );
    expect(readPlayerView(await state.json())).toMatchObject({
      team: { id: 1 },
      node: { id: 'A2' },
    });
    await after.dispose();
  });
});

describe('player session', () => {
  it('expires two days after the login, even when the cookie is kept', async () => {
    const memory = emptyMemoryData();
    memory.gameStartedAt = new Date();
    const { handler: send, dispose: close } = makeHandler(config, MemoryStoreLayer(memory), SAMPLE);
    const code = await encodeQr(config.qrSecret, { kind: 'T', id: 1 });
    const response = await send(
      new Request('http://localhost/api/player/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      }),
    );
    const [cookie, ...attributes] = response.headers
      .getSetCookie()
      .find((header) => header.startsWith('gb_session='))!
      .split('; ');
    expect(attributes).toContain(`Max-Age=${2 * 24 * 60 * 60}`);
    const state = () =>
      send(new Request('http://localhost/api/player/state', { headers: { cookie: cookie! } }));
    expect((await state()).status).toBe(200);

    const [sessionId, session] = [...memory.sessions][0]!;
    const almostTwoDays = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000 + 60_000);
    memory.sessions.set(sessionId, { ...session, createdAt: almostTwoDays });
    expect((await state()).status).toBe(200);

    const overTwoDays = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000 - 60_000);
    memory.sessions.set(sessionId, { ...session, createdAt: overTwoDays });
    expect((await state()).status).toBe(401);
    await close();
  });
});

describe('server failures', () => {
  it('answers 503 naming the missing secrets of a deployment', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { handler: stand } = handlerFromEnv({ VERCEL: '1', ADMIN_PASSWORD: 'heslo' });
    const response = await stand(new Request('http://localhost/api/player/intro'));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      _tag: 'ServerMisconfigured',
      message: expect.stringContaining('QR_SECRET, SESSION_SECRET, DATABASE_URL'),
    });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('refuses to run a deployment on the memory store', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const secrets = { ADMIN_PASSWORD: 'heslo', QR_SECRET: 'qr', SESSION_SECRET: 'session' };
    const deployed = handlerFromEnv({ ...secrets, NODE_ENV: 'production' });
    const response = await deployed.handler(new Request('http://localhost/api/player/intro'));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      message: expect.stringContaining('DATABASE_URL'),
    });
    // Local development keeps the memory store and the known fallbacks.
    const local = handlerFromEnv({});
    expect((await local.handler(new Request('http://localhost/api/player/intro'))).status).toBe(
      200,
    );
    await local.dispose();
    log.mockRestore();
  });

  it('logs a defect such as a failed database call', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // Every call fails, as with an unreachable database.
    const fail = () => Effect.fail(new StoreError({ message: 'connection refused' }));
    const broken: StoreShape = {
      listTeams: fail,
      getTeam: fail,
      ensureTeam: fail,
      moveTeam: fail,
      resetTeams: fail,
      markStarted: fail,
      clearTiming: fail,
      resetTiming: fail,
      gameStartedAt: fail,
      startGame: fail,
      createSession: fail,
      touchSession: fail,
      releaseLock: fail,
      dropLock: fail,
      deleteSession: fail,
      activeDevices: fail,
      listSessions: fail,
      gameSettings: fail,
      setGameClosed: fail,
      listPauses: fail,
      banDevice: fail,
      unbanDevice: fail,
      isBanned: fail,
      listBans: fail,
      adminFailures: fail,
      recordAdminFailure: fail,
      clearAdminFailures: fail,
      recentLog: fail,
      listMoves: fail,
      visitCounts: fail,
    };
    const failing = makeHandler(config, Layer.succeed(Store, broken), SAMPLE);
    const response = await failing.handler(
      new Request('http://localhost/api/player/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: await encodeQr(config.qrSecret, { kind: 'T', id: 1 }) }),
      }),
    );
    await failing.dispose();
    expect(response.status).toBe(500);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('connection refused'));
    log.mockRestore();
  });
});

describe('http cache', () => {
  const cached = makeHandler(
    { ...config, appVersion: '26-11-09-30-abc1234' },
    MemoryStoreLayer(),
    SAMPLE,
  );
  afterAll(() => cached.dispose());

  /** A GET with the device's cookies and, when given, the tag of what it already has. */
  const get = (phone: ReturnType<typeof device>, path: string, etag?: string | null) =>
    cached.handler(
      new Request(`http://localhost${path}`, {
        headers: {
          cookie: [...phone.jar].map(([name, value]) => `${name}=${value}`).join('; '),
          ...(etag == null ? {} : { 'if-none-match': etag }),
        },
      }),
    );

  it('answers an unchanged GET with a bodyless 304', async () => {
    const admin = device(cached.handler);
    await admin('POST', '/api/admin/login', { password: 'heslo' });
    await admin('POST', '/api/admin/game/start');
    const phone = device(cached.handler);
    const login = await phone('POST', '/api/player/login', {
      code: await encodeQr(config.qrSecret, { kind: 'T', id: 1 }),
    });

    const first = await get(phone, '/api/player/state');
    const etag = first.headers.get('etag');
    expect(first.status).toBe(200);
    expect(etag).toMatch(/^W\/"[\w-]+"$/);
    expect(first.headers.get('cache-control')).toBe('private, no-cache');
    expect(first.headers.get('x-app-version')).toBe('26-11-09-30-abc1234');

    const again = await get(phone, '/api/player/state', etag);
    expect(again.status).toBe(304);
    expect(await again.text()).toBe('');
    expect(again.headers.get('etag')).toBe(etag);
    // A proxy may hand the tag back strong; it still matches.
    expect((await get(phone, '/api/player/state', etag!.slice(2))).status).toBe(304);

    // A move changes the body, and with it the tag.
    await phone('POST', '/api/player/choose', { index: 1, expectedRevision: login.body.revision });
    const moved = await get(phone, '/api/player/state', etag);
    expect(moved.status).toBe(200);
    expect(moved.headers.get('etag')).not.toBe(etag);
    expect(readPlayerView(await moved.json()).node.id).toBe('A2');
  });

  it('caches the intro the same way and leaves errors and POSTs alone', async () => {
    const phone = device(cached.handler);
    const intro = await get(phone, '/api/player/intro');
    expect((await get(phone, '/api/player/intro', intro.headers.get('etag'))).status).toBe(304);

    const unauthorized = await get(phone, '/api/player/state');
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get('etag')).toBeNull();
    expect(unauthorized.headers.get('x-app-version')).toBe('26-11-09-30-abc1234');

    const posted = await cached.handler(
      new Request('http://localhost/api/player/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'T-1-AAAA' }),
      }),
    );
    expect(posted.headers.get('etag')).toBeNull();
  });
});
