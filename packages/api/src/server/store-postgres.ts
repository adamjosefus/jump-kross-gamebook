import type { State, Value } from '@gamebook/core';
import { neon } from '@neondatabase/serverless';
import { Effect, Layer, Schema } from 'effect';

import { SCHEMA } from './schema.ts';
import {
  LOCK_RENEW_MS,
  Store,
  StoreError,
  type AdminFailures,
  type BanRow,
  type GameSettingsRow,
  START_ACTIONS,
  type LogRow,
  type MoveRow,
  type PauseRow,
  type SessionRow,
  type TeamRow,
} from './store.ts';

export type Row = Readonly<Record<string, unknown>>;

/** One SQL statement with `$1`, `$2`, … in place of its parameters. */
export interface SqlStatement {
  readonly text: string;
  readonly params: readonly unknown[];
}

/**
 * What the store needs of a database: the two ways Neon's HTTP driver runs statements. Tests run
 * the same store on an embedded Postgres through this.
 */
export interface SqlClient {
  /** Runs one statement and returns its rows. */
  readonly query: (statement: SqlStatement) => Promise<readonly Row[]>;
  /** Runs the statements in order, in one transaction. */
  readonly transaction: (statements: readonly SqlStatement[]) => Promise<void>;
}

/** Writes a statement: the values of the template become its parameters, in order. */
const sql = (strings: TemplateStringsArray, ...values: readonly unknown[]): SqlStatement => ({
  text: strings.slice(1).reduce((text, part, index) => `${text}$${index + 1}${part}`, strings[0]!),
  params: values,
});

/** Neon over HTTP: one round trip per query, no connection to keep warm in a serverless function. */
export const neonClient = (url: string): SqlClient => {
  const run = neon(url);
  return {
    query: async ({ text, params }) => (await run.query(text, [...params])) as readonly Row[],
    transaction: async (statements) =>
      void (await run.transaction(
        statements.map(({ text, params }) => run.query(text, [...params])),
      )),
  };
};

/** The schema as the statements to run, in order. */
export const schemaStatements = (): readonly SqlStatement[] =>
  SCHEMA.split(/;\s*$/m)
    .map((statement) => statement.trim())
    .filter((statement) => statement !== '')
    .map((text) => ({ text, params: [] }));

// Rows come back untyped, so every column is decoded; a mismatch throws and surfaces as StoreError.
const decodeText = Schema.decodeUnknownSync(Schema.String);
const decodeObject = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown));
const decodeTimestamp = Schema.decodeUnknownSync(Schema.Union([Schema.String, Schema.Date]));

const text = (value: unknown) => decodeText(value);
const optionalText = (value: unknown) => (value === null ? undefined : decodeText(value));
const timestamp = (value: unknown) => new Date(decodeTimestamp(value));
/**
 * A state is read leniently: a value the game cannot hold (a `null` from a `NaN`, an object) is
 * dropped rather than making the row, and with it every list of teams, unreadable for good.
 */
const isValue = (entry: unknown): entry is Value =>
  typeof entry === 'string' || typeof entry === 'boolean' || Number.isFinite(entry);
const decodeState = (value: unknown): State =>
  Object.fromEntries(
    Object.entries(decodeObject(value)).flatMap(([key, entry]): readonly [string, Value][] =>
      isValue(entry) ? [[key, entry]] : [],
    ),
  );

const toTeam = (row: Row): TeamRow => ({
  id: Number(row['id']),
  node: optionalText(row['node']),
  state: decodeState(row['state']),
  revision: Number(row['revision']),
  startedAt: row['started_at'] === null ? undefined : timestamp(row['started_at']),
  finishedAt: row['finished_at'] === null ? undefined : timestamp(row['finished_at']),
  updatedAt: timestamp(row['updated_at']),
});

const toLog = (row: Row): LogRow => ({
  teamId: Number(row['team_id']),
  at: timestamp(row['at']),
  action: text(row['action']),
  fromNode: optionalText(row['from_node']),
  toNode: optionalText(row['to_node']),
  state: decodeState(row['state']),
});

const toMove = (row: Row): MoveRow => ({
  teamId: Number(row['team_id']),
  at: timestamp(row['at']),
  action: text(row['action']),
  toNode: optionalText(row['to_node']),
});

const toFailures = (row: Row): AdminFailures => ({
  failures: Number(row['failures']),
  lastAt: timestamp(row['last_at']),
});

const toSession = (row: Row): SessionRow => ({
  id: text(row['id']),
  teamId: Number(row['team_id']),
  createdAt: timestamp(row['created_at']),
  lastSeenAt: timestamp(row['last_seen_at']),
  ip: optionalText(row['ip']),
  userAgent: optionalText(row['user_agent']),
  deviceId: optionalText(row['device_id']),
  holdsLock: row['holds_lock'] === true,
});

const toBan = (row: Row): BanRow => ({
  deviceId: text(row['device_id']),
  teamId: Number(row['team_id']),
  ip: optionalText(row['ip']),
  userAgent: optionalText(row['user_agent']),
  bannedAt: timestamp(row['banned_at']),
});

const toSettings = (row: Row | undefined): GameSettingsRow => ({
  closed: row?.['closed'] === true,
  changedAt:
    row === undefined || row['closed_changed_at'] === null
      ? undefined
      : timestamp(row['closed_changed_at']),
});

const toPause = (row: Row): PauseRow => ({
  startedAt: timestamp(row['started_at']),
  endedAt: row['ended_at'] === null ? undefined : timestamp(row['ended_at']),
});

/** The store on a Postgres database reached through `client`; the schema is applied on the first query. */
export const makePostgresStore = (client: SqlClient) => {
  const { query: run, transaction } = client;
  // The migration runs once per instance and is retried only after it failed itself, so its
  // promise is kept in a `let`. A failed query must not run the DDL (and take its locks) again.
  let ready: Promise<unknown> | undefined;
  const migrate = () =>
    (ready ??= transaction(schemaStatements()).catch((cause: unknown) => {
      ready = undefined;
      throw cause;
    }));

  const query = <A>(compute: () => Promise<A>) =>
    Effect.tryPromise({
      try: async () => {
        await migrate();
        return await compute();
      },
      catch: (cause) =>
        new StoreError({ message: cause instanceof Error ? cause.message : String(cause) }),
    });

  return Store.of({
    listTeams: () =>
      query(async () => (await run(sql`select * from team order by id`)).map(toTeam)),
    getTeam: (id) =>
      query(async () => {
        const [row] = await run(sql`select * from team where id = ${id}`);
        return row === undefined ? undefined : toTeam(row);
      }),
    ensureTeam: (id) =>
      query(async () => {
        // The no-op update makes `returning` yield the row when it already exists.
        const [row] = await run(sql`
          insert into team (id) values (${id})
          on conflict (id) do update set id = excluded.id
          returning *`);
        return toTeam(row!);
      }),
    moveTeam: (id, expectedRevision, move) =>
      query(async () => {
        // CTEs see the table as it was before the update, so `previous` holds the old node. A
        // null expected revision matches any revision.
        const [row] = await run(sql`
          with previous as (select node from team where id = ${id}),
          updated as (
            update team set
              node = ${move.node ?? null},
              state = ${JSON.stringify(move.state)}::jsonb,
              revision = revision + 1,
              finished_at = case when ${move.finished} then coalesce(finished_at, now()) else null end,
              updated_at = now()
            where id = ${id} and (${expectedRevision ?? null}::int is null or revision = ${expectedRevision ?? null}::int)
            returning *
          ),
          logged as (
            insert into action_log (team_id, action, from_node, to_node, state)
            select updated.id, ${move.action}, (select node from previous), updated.node, updated.state from updated
          )
          select * from updated`);
        return row === undefined ? undefined : toTeam(row);
      }),

    resetTeams: (ids, start) =>
      query(async () => {
        const list = [...ids];
        const state = JSON.stringify(start.state);
        await transaction([
          sql`insert into team (id) select unnest(${list}::int[]) on conflict (id) do nothing`,
          sql`
            insert into action_log (team_id, action, from_node, to_node, state)
            select id, ${start.action}, node, ${start.node ?? null}, ${state}::jsonb
            from team where id = any(${list}::int[]) order by id`,
          sql`
            update team set
              node = ${start.node ?? null},
              state = ${state}::jsonb,
              revision = revision + 1,
              finished_at = case when ${start.finished} then coalesce(finished_at, now()) else null end,
              started_at = null,
              lock_session = null,
              lock_seen_at = null,
              lock_released_session = null,
              lock_released_device = null,
              lock_released_at = null,
              updated_at = now()
            where id = any(${list}::int[])`,
          sql`delete from session where team_id = any(${list}::int[])`,
          sql`update game set started_at = null`,
          sql`delete from game_pause where ended_at is not null`,
        ]);
        return (await run(sql`select * from team where id = any(${list}::int[]) order by id`)).map(
          toTeam,
        );
      }),

    gameStartedAt: () =>
      query(async () => {
        const [row] = await run(sql`select started_at from game where id = 1`);
        return row === undefined || row['started_at'] === null
          ? undefined
          : timestamp(row['started_at']);
      }),
    startGame: () =>
      query(async () => {
        const [row] = await run(sql`
          insert into game (id, started_at) values (1, now())
          on conflict (id) do update set started_at = coalesce(game.started_at, now())
          returning started_at`);
        return timestamp(row!['started_at']);
      }),

    markStarted: (id) =>
      query(
        async () =>
          void (await run(
            sql`update team set started_at = coalesce(started_at, now()) where id = ${id}`,
          )),
      ),
    resetTeam: (id, start) =>
      query(async () => {
        // One statement, like `moveTeam`; `previous` holds the node the team left.
        const [row] = await run(sql`
          with previous as (select node from team where id = ${id}),
          updated as (
            update team set
              node = ${start.node ?? null},
              state = ${JSON.stringify(start.state)}::jsonb,
              revision = revision + 1,
              finished_at = case when ${start.finished} then coalesce(finished_at, now()) else null end,
              started_at = null,
              lock_session = null,
              lock_seen_at = null,
              lock_released_session = null,
              lock_released_device = null,
              lock_released_at = null,
              updated_at = now()
            where id = ${id}
            returning *
          ),
          logged as (
            insert into action_log (team_id, action, from_node, to_node, state)
            select updated.id, ${start.action}, (select node from previous), updated.node, updated.state from updated
          ),
          logged_out as (delete from session where team_id in (select id from updated))
          select * from updated`);
        return row === undefined ? undefined : toTeam(row);
      }),
    resetTiming: (id) =>
      query(async () => {
        // One statement, so the check of the end and the clearing cannot be split by a move.
        const rows = await run(sql`
          with cleared as (
            update team set
              started_at = null,
              lock_session = null,
              lock_seen_at = null,
              lock_released_session = null,
              lock_released_device = null,
              lock_released_at = null
            where id = ${id} and finished_at is null
            returning id, node, state
          ),
          logged as (
            insert into action_log (team_id, action, from_node, to_node, state)
            select cleared.id, 'reset-time', cleared.node, null, cleared.state from cleared
          ),
          logged_out as (delete from session where team_id in (select id from cleared))
          select id from cleared`);
        return rows.length > 0;
      }),

    createSession: (id, teamId, { ip, userAgent, deviceId, attempt }) =>
      query(() =>
        transaction([
          sql`
            insert into session (id, team_id, ip, user_agent, device_id, login_attempt)
            values (
              ${id}, ${teamId}, ${ip ?? null}, ${userAgent ?? null}, ${deviceId ?? null},
              ${attempt ?? null}
            )`,
          sql`
            delete from session
            where login_attempt = ${attempt ?? null} and team_id = ${teamId} and id <> ${id}`,
        ]),
      ),
    touchSession: (id, createdAfter, lockLeaseMs) =>
      query(async () => {
        const after = createdAfter.toISOString();
        // One statement, so the lock costs no extra round trip. The session's last touch is written
        // when older than 30 s and the holder's lock renewed after `LOCK_RENEW_MS`, which with the
        // phones' intervals is on most polls. Two sessions taking a free lock at once: the second update
        // waits for the first and rechecks the team's row, which now has a fresh lock. The check
        // that the holder's session still exists reads the statement's snapshot, though: if the
        // first session was created after the second statement began, both may get the lock for
        // this one answer, and the next request of the first sees it lost. Its moves are refused
        // from then on, so two moves never pass.
        //
        // A session the organisers took the lock from, or another session of its device, does not
        // take it back for the lease, so the team's other device gets it even though it asks less
        // often.
        const [row] = await run(sql`
          with own as (
            select team_id, device_id from session
            where id = ${id} and created_at > ${after}::timestamptz
              and not exists (select 1 from device_ban where device_ban.device_id = session.device_id)
          ),
          touched as (
            update session set last_seen_at = now()
            where id = ${id} and created_at > ${after}::timestamptz
              and last_seen_at < now() - interval '30 seconds'
          ),
          locked as (
            update team set lock_session = ${id}, lock_seen_at = now()
            where id = (select team_id from own)
              and (
                lock_session is null
                or lock_seen_at is null
                or lock_seen_at < now() - ${lockLeaseMs}::int * interval '1 millisecond'
                or not exists (select 1 from session holder where holder.id = team.lock_session)
                or (
                  lock_session = ${id}
                  and lock_seen_at < now() - ${LOCK_RENEW_MS}::int * interval '1 millisecond'
                )
              )
              and not (
                (
                  lock_released_session is not distinct from ${id}
                  or coalesce(lock_released_device = (select device_id from own), false)
                )
                and coalesce(
                  lock_released_at >= now() - ${lockLeaseMs}::int * interval '1 millisecond',
                  false
                )
              )
            returning id
          )
          select own.team_id,
            exists (select 1 from locked)
            or exists (
              select 1 from team
              where team.id = own.team_id and team.lock_session = ${id}
                and team.lock_seen_at >= now() - ${lockLeaseMs}::int * interval '1 millisecond'
            ) as holds_lock
          from own`);
        return row === undefined
          ? undefined
          : { teamId: Number(row['team_id']), holdsLock: row['holds_lock'] === true };
      }),
    deleteSession: (id) =>
      query(async () => void (await run(sql`delete from session where id = ${id}`))),
    releaseLock: (sessionId) =>
      query(
        async () =>
          void (await run(sql`
            update team set
              lock_session = null,
              lock_seen_at = null,
              lock_released_session = ${sessionId},
              lock_released_device = (
                select own.device_id from session own
                where own.id = ${sessionId} and exists (
                  select 1 from session other
                  where other.team_id = own.team_id
                    and other.device_id is distinct from own.device_id
                )
              ),
              lock_released_at = now()
            where lock_session = ${sessionId}`)),
      ),
    dropLock: (sessionId) =>
      query(
        async () =>
          void (await run(sql`
            update team set lock_session = null, lock_seen_at = null
            where lock_session = ${sessionId}`)),
      ),
    activeDevices: (since) =>
      query(async () => {
        const rows = await run(sql`
          select team_id, count(*)::int as devices from session
          where last_seen_at >= ${since.toISOString()}::timestamptz group by team_id`);
        return new Map(rows.map((row) => [Number(row['team_id']), Number(row['devices'])]));
      }),
    listSessions: (createdAfter, lockLeaseMs) =>
      query(async () =>
        (
          await run(sql`
            select session.*,
              coalesce(
                team.lock_session = session.id
                  and team.lock_seen_at >= now() - ${lockLeaseMs}::int * interval '1 millisecond',
                false
              ) as holds_lock
            from session join team on team.id = session.team_id
            where session.created_at > ${createdAfter.toISOString()}::timestamptz
            order by session.last_seen_at desc, session.created_at desc`)
        ).map(toSession),
      ),

    banDevice: ({ deviceId, teamId, ip, userAgent }) =>
      query(() =>
        transaction([
          sql`
            insert into device_ban (device_id, team_id, ip, user_agent)
            values (${deviceId}, ${teamId}, ${ip ?? null}, ${userAgent ?? null})
            on conflict (device_id) do nothing`,
          sql`delete from session where device_id = ${deviceId}`,
        ]),
      ),
    unbanDevice: (deviceId) =>
      query(
        async () => void (await run(sql`delete from device_ban where device_id = ${deviceId}`)),
      ),
    isBanned: (deviceId) =>
      query(
        async () =>
          (await run(sql`select 1 from device_ban where device_id = ${deviceId}`)).length > 0,
      ),
    listBans: () =>
      query(async () =>
        (await run(sql`select * from device_ban order by banned_at desc`)).map(toBan),
      ),

    gameSettings: () =>
      query(async () => {
        const [row] = await run(sql`select closed, closed_changed_at from game where id = 1`);
        return toSettings(row);
      }),
    setGameClosed: (closed) =>
      query(async () => {
        // One statement: the setting and its pause change together or not at all. Two closings at
        // once both find no running pause; the index on the running pause lets one of them in.
        const [row] = await run(sql`
          with settings as (
            insert into game (id, closed, closed_changed_at) values (1, ${closed}, now())
            on conflict (id) do update
              set closed = excluded.closed, closed_changed_at = excluded.closed_changed_at
            returning closed, closed_changed_at
          ),
          paused as (
            insert into game_pause (started_at)
            select now() where ${closed}::boolean
              and not exists (select from game_pause where ended_at is null)
            on conflict do nothing
          ),
          resumed as (
            update game_pause set ended_at = now() where not ${closed}::boolean and ended_at is null
          )
          select * from settings`);
        return toSettings(row);
      }),
    listPauses: () =>
      query(async () =>
        (await run(sql`select started_at, ended_at from game_pause order by started_at`)).map(
          toPause,
        ),
      ),

    adminFailures: (key) =>
      query(async () => {
        const [row] = await run(sql`select failures, last_at from admin_login where key = ${key}`);
        return row === undefined ? undefined : toFailures(row);
      }),
    countAdminAttempt: (key, seen) =>
      query(async () => {
        // Compared by the count alone: the time comes back rounded to milliseconds.
        const rows = await run(
          seen === undefined
            ? sql`
                insert into admin_login (key, failures, last_at) values (${key}, 1, now())
                on conflict (key) do nothing
                returning key`
            : sql`
                update admin_login set failures = failures + 1, last_at = now()
                where key = ${key} and failures = ${seen.failures}
                returning key`,
        );
        return rows.length > 0;
      }),
    clearAdminFailures: (key) =>
      query(async () => void (await run(sql`delete from admin_login where key = ${key}`))),

    recentLog: (limit) =>
      query(async () =>
        (await run(sql`select * from action_log order by at desc, id desc limit ${limit}`)).map(
          toLog,
        ),
      ),
    listMoves: (teamId) =>
      query(async () => {
        // Rows are compared by id, which grows with time within a team, so a move written in
        // the same instant as the move to the start is not lost.
        const rows = await run(sql`
          select move.team_id, move.at, move.action, move.to_node from action_log move
          where (${teamId ?? null}::int is null or move.team_id = ${teamId ?? null}::int)
            and move.id >= coalesce(
              (select max(start.id) from action_log start
               where start.team_id = move.team_id and start.action = any(${[...START_ACTIONS]}::text[])),
              0)
          order by move.at, move.id`);
        return rows.map(toMove);
      }),
    visitCounts: () =>
      query(async () => {
        const rows = await run(sql`
          select to_node, count(*)::int as visits from action_log
          where to_node is not null group by to_node`);
        return new Map(rows.map((row) => [text(row['to_node']), Number(row['visits'])]));
      }),
  });
};

export const PostgresStoreLayer = (url: string) =>
  Layer.sync(Store, () => makePostgresStore(neonClient(url)));
