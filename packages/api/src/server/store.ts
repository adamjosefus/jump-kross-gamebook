import type { State } from '@gamebook/core';
import { Context, type Effect, Schema } from 'effect';

export class StoreError extends Schema.TaggedError<StoreError>()('StoreError', {
  message: Schema.String,
}) {}

/** Progress of a team; its name comes from the story. */
export interface TeamRow {
  readonly id: number;
  /** Undefined until the team starts (or after a reset). */
  readonly node: string | undefined;
  readonly state: State;
  /** Increments with every move; a move from an old revision is refused. */
  readonly revision: number;
  /** The team's first login after the game started; undefined before it and after a reset. */
  readonly startedAt: Date | undefined;
  readonly finishedAt: Date | undefined;
  readonly updatedAt: Date;
}

/** A team's row before its first move: on no node, at revision 0, not started. */
export const newTeamRow = (id: number, updatedAt: Date): TeamRow => ({
  id,
  node: undefined,
  state: {},
  revision: 0,
  startedAt: undefined,
  finishedAt: undefined,
  updatedAt,
});

export interface LogRow {
  readonly teamId: number;
  readonly at: Date;
  readonly action: string;
  readonly fromNode: string | undefined;
  readonly toNode: string | undefined;
  readonly state: State;
}

/** A row of the action log as the teams' times need it, without the state. */
export type MoveRow = Pick<LogRow, 'teamId' | 'at' | 'action' | 'toNode'>;

/** The actions that send a team to the start; what came before them no longer tells where it is. */
export const START_ACTIONS: readonly string[] = ['start', 'reset'];

/** A device logged in to a team, as the admin sees it. */
export interface SessionRow {
  /** The session's id, which is also the device's cookie; never shown as it is. */
  readonly id: string;
  readonly teamId: number;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  /** The device's address at the login, as the proxy reported it. */
  readonly ip: string | undefined;
  readonly userAgent: string | undefined;
  /** The device's own cookie, which outlives its sessions; undefined for older sessions. */
  readonly deviceId: string | undefined;
  /** The session holds its team's lock: it is the one device the team plays on. */
  readonly holdsLock: boolean;
}

/**
 * How long a team's lock outlives the last request of the device holding it. The device asks
 * every 30 s while the game is open in it, so the lock survives a few lost polls; a device that
 * closed the game, went dark or died lets the team's next device take over after this time.
 */
export const LOCK_LEASE_MS = 2 * 60 * 1000;

/**
 * The holder of a team's lock renews it at most this often; both stores use it. The holder asks
 * every 24–36 s, so in practice it renews on each poll; the lease leaves room for lost ones.
 */
export const LOCK_RENEW_MS = 20_000;

/** A session's team and whether it holds the team's lock, as every request of a player needs them. */
export interface TouchedSession {
  readonly teamId: number;
  readonly holdsLock: boolean;
}

/** What the device told about itself when it logged in. */
export interface SessionClient {
  readonly ip: string | undefined;
  readonly userAgent: string | undefined;
  /** An id this server gave the device (see `isDeviceId`); undefined when it has none. */
  readonly deviceId: string | undefined;
  /**
   * The id of this login attempt, the same when the client sends the login again after its answer
   * got lost; undefined from a client that sends none.
   */
  readonly attempt?: string | undefined;
}

/** A device the admin banned; it cannot log in again until it is unbanned. */
export interface BanRow {
  readonly deviceId: string;
  readonly teamId: number;
  readonly ip: string | undefined;
  readonly userAgent: string | undefined;
  readonly bannedAt: Date;
}

/** Whether teams can play; the admin closes the game before it starts or after it ends. */
export interface GameSettingsRow {
  readonly closed: boolean;
  /** The last time the admin opened or closed the game; undefined when it never happened. */
  readonly changedAt: Date | undefined;
}

/** A time the game was closed; the teams' clocks stand still meanwhile. */
export interface PauseRow {
  readonly startedAt: Date;
  /** Undefined while the game is still closed. */
  readonly endedAt: Date | undefined;
}

export interface AdminFailures {
  readonly failures: number;
  readonly lastAt: Date;
}

export interface TeamMove {
  readonly node: string | undefined;
  readonly state: State;
  readonly finished: boolean;
  readonly action: string;
}

/**
 * Persistence. `moveTeam` is the only write on the hot path and must be atomic: it applies only
 * when the team is still at `expectedRevision`, which is how concurrent devices of a team are resolved.
 * Without an expected revision (the admin resets or moves a team) it applies whatever the team does
 * meanwhile, so the admin's word is the last one.
 */
export interface StoreShape {
  readonly listTeams: () => Effect.Effect<readonly TeamRow[], StoreError>;
  readonly getTeam: (id: number) => Effect.Effect<TeamRow | undefined, StoreError>;
  /** The team's row, created (not started) the first time the team is needed. */
  readonly ensureTeam: (id: number) => Effect.Effect<TeamRow, StoreError>;
  /**
   * Returns the updated team, or undefined when the revision did not match or the team has no row.
   * With `expectedRevision` undefined the move applies at any revision.
   */
  readonly moveTeam: (
    id: number,
    expectedRevision: number | undefined,
    move: TeamMove,
  ) => Effect.Effect<TeamRow | undefined, StoreError>;

  /**
   * A new game for these teams in one go: rows created where missing, every team moved to `start`
   * wherever it is, the first login, the devices' sessions and the teams' locks forgotten, the
   * game itself no longer started and its finished pauses forgotten. Returns the rows as they are then.
   */
  readonly resetTeams: (
    ids: readonly number[],
    start: TeamMove,
  ) => Effect.Effect<readonly TeamRow[], StoreError>;

  /** When the organisers started the game; undefined until they do and after a new game. */
  readonly gameStartedAt: () => Effect.Effect<Date | undefined, StoreError>;
  /** Starts the game and returns when it started; a game already started keeps its start. */
  readonly startGame: () => Effect.Effect<Date, StoreError>;

  /**
   * Moves the team to `start` at whatever revision it is, forgets its first login, logs its
   * devices out and frees its lock with any release of it, in one write: its next login starts its
   * clock and plays, and a device's move at the same moment cannot come between the move and the
   * rest. Returns the team as it is then, or undefined when the team has no row.
   */
  readonly resetTeam: (
    id: number,
    start: TeamMove,
  ) => Effect.Effect<TeamRow | undefined, StoreError>;
  /**
   * Forgets the first login, logs the devices out and frees the lock of a team on its way, which
   * keeps where it is: in one write, so a team that reaches the end at the same moment keeps its
   * times. The action log gets a `reset-time` row with no target node, which is not a visit. False
   * when the team is at the end or does not exist, and nothing changed.
   */
  readonly resetTiming: (id: number) => Effect.Effect<boolean, StoreError>;

  /**
   * Creates the session of a login, and in the same write:
   *
   * - records the team's first login, unless it has one;
   * - deletes a session of the same team from the same login attempt (`client.attempt`): its answer
   *   got lost and the client never got its cookie, so it would only hold the team's lock against
   *   the device that made it;
   * - lets `previousSession`, the device's session before this login, go of the lock it may hold:
   *   the device plays for one team. That session may take the lock again at once; it stays logged
   *   in until this login's answer arrives.
   */
  readonly createSession: (
    id: string,
    teamId: number,
    client: SessionClient,
    previousSession?: string,
  ) => Effect.Effect<void, StoreError>;
  /**
   * Resolves a session created after `createdAfter` and records that the device is alive; an
   * older session, or one of a banned device, resolves to undefined.
   *
   * In the same write the session takes its team's lock when nobody holds it: no session has it,
   * or the one that has it is gone or was not seen for `lockLeaseMs`. The holder renews it. A
   * session that is deleted (logout, ban, reset) lets go of the lock with it.
   */
  readonly touchSession: (
    id: string,
    createdAfter: Date,
    lockLeaseMs: number,
  ) => Effect.Effect<TouchedSession | undefined, StoreError>;
  readonly deleteSession: (id: string) => Effect.Effect<void, StoreError>;
  /**
   * The session lets go of its team's lock, if it holds it, and cannot take it again for
   * `lockLeaseMs`: another device of the team takes it, the next one to ask. When the team has
   * another device, no other session of the released one takes it either (logging in anew would
   * otherwise get round the release); a team's only device may, so that releasing a session left
   * behind by a lost login does not lock out the phone itself.
   */
  readonly releaseLock: (sessionId: string) => Effect.Effect<void, StoreError>;
  /** Devices seen since `since`, per team. */
  readonly activeDevices: (since: Date) => Effect.Effect<ReadonlyMap<number, number>, StoreError>;
  /**
   * Sessions created after `createdAfter`, the most recently seen first; a lock not renewed for
   * `lockLeaseMs` is held by none of them.
   */
  readonly listSessions: (
    createdAfter: Date,
    lockLeaseMs: number,
  ) => Effect.Effect<readonly SessionRow[], StoreError>;

  /** Bans the device and ends every session of it, in one go. */
  readonly banDevice: (ban: Omit<BanRow, 'bannedAt'>) => Effect.Effect<void, StoreError>;
  readonly unbanDevice: (deviceId: string) => Effect.Effect<void, StoreError>;
  readonly isBanned: (deviceId: string) => Effect.Effect<boolean, StoreError>;
  /** The most recent ban first. */
  readonly listBans: () => Effect.Effect<readonly BanRow[], StoreError>;

  readonly gameSettings: () => Effect.Effect<GameSettingsRow, StoreError>;
  /**
   * Closes or opens the game. Closing starts a pause unless one runs already, opening ends it, in
   * the same write, so the pauses always match the setting.
   */
  readonly setGameClosed: (closed: boolean) => Effect.Effect<GameSettingsRow, StoreError>;
  /** Every pause of the game, the earliest first. */
  readonly listPauses: () => Effect.Effect<readonly PauseRow[], StoreError>;

  /** Admin logins from `key` (the client's address) counted since the last success. */
  readonly adminFailures: (key: string) => Effect.Effect<AdminFailures | undefined, StoreError>;
  /**
   * Counts a login from `key` before its password is checked, so parallel guesses cannot all get
   * past the lockout: only while the count is still what the caller `seen` (undefined: none), in
   * one write. False when another login was counted first; nothing changed then, and the caller
   * reads the count again.
   */
  readonly countAdminAttempt: (
    key: string,
    seen: AdminFailures | undefined,
  ) => Effect.Effect<boolean, StoreError>;
  readonly clearAdminFailures: (key: string) => Effect.Effect<void, StoreError>;

  readonly recentLog: (limit: number) => Effect.Effect<readonly LogRow[], StoreError>;
  /**
   * The moves the teams' times are worked out from, the oldest first: of one team or of all,
   * each team's from its last move to the start on. Older moves change nothing about where a
   * team is, and the log is never emptied, so they are left out.
   */
  readonly listMoves: (teamId?: number) => Effect.Effect<readonly MoveRow[], StoreError>;
  /** Arrivals per node over the whole game, by choice, scan, start, reset or admin move. */
  readonly visitCounts: () => Effect.Effect<ReadonlyMap<string, number>, StoreError>;
}

export class Store extends Context.Service<Store, StoreShape>()('gamebook/Store') {}
