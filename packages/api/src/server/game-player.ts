import {
  applyChoice,
  applyScan,
  introSegments,
  loginMessages,
  renderNode,
  startPosition,
  unsoundStateKeys,
  type MoveResult,
  nodeOf,
} from '@gamebook/core';
import { Effect } from 'effect';

import {
  DEVICE_LOCKED_MESSAGE,
  DeviceBanned,
  DeviceLocked,
  GAME_CLOSED_MESSAGE,
  GameClosed,
  GAME_NOT_STARTED_MESSAGE,
  GameNotStarted,
  InvalidMove,
  RevisionConflict,
  type PlayerView,
} from '../api.ts';
import {
  isDeviceId,
  MOVE_MESSAGES,
  notFound,
  PLAYER_SESSION_TTL_MS,
  reasonOf,
  type GameContext,
} from './game-context.ts';
import { LOCK_LEASE_MS, type SessionClient, type TeamMove, type TeamRow } from './store.ts';

const gameClosed = () => new GameClosed({ message: GAME_CLOSED_MESSAGE });

const BANNED_MESSAGE = 'Toto zařízení organizátoři zablokovali. Pokud jde o omyl, ozvěte se jim.';

/** The longest address and browser description kept of a device; both come from the client. */
const MAX_IP_LENGTH = 64;
const MAX_USER_AGENT_LENGTH = 400;

const clip = (value: string | undefined, length: number) => {
  const trimmed = value?.trim().slice(0, length);
  return trimmed === '' ? undefined : trimmed;
};

/** The players' part of the `Game` service: the intro, the login, the team's view and its moves. */
export const makePlayerGame = (context: GameContext) => {
  const { store, story, gameSettings, identityOf, isEnd, teamOf, qrCodeOf } = context;

  const introNode = nodeOf(story, story.introNode);
  const introContent = {
    segments: introSegments(story),
    ...(introNode?.scanTitle === undefined ? {} : { scanTitle: introNode.scanTitle }),
    ...(introNode?.scanText === undefined ? {} : { scanText: introNode.scanText }),
  };

  const moveOf = (result: Extract<MoveResult, { ok: true }>, action: string): TeamMove => ({
    ...result.position,
    finished: isEnd(result.position.node),
    action,
  });

  const view = (team: TeamRow): PlayerView => {
    const identity = identityOf(team);
    const { loggedIn, sameTeam, switchTitle, switchText, switchConfirm, switchCancel } =
      loginMessages(story, identity);
    const base = {
      team: identity,
      revision: team.revision,
      loginMessages: { loggedIn, sameTeam, switchTitle, switchText, switchConfirm, switchCancel },
    };
    const node =
      team.node === undefined
        ? undefined
        : renderNode(story, { node: team.node, state: team.state }, identity);
    if (node === undefined) {
      return { ...base, status: 'not-ready' };
    }

    return {
      ...base,
      status: node.type === 'end' ? 'finished' : 'playing',
      node: {
        id: node.id,
        type: node.type,
        segments: node.segments,
        choices: node.choices,
        scan: node.scan,
        ...(node.scanTitle === undefined ? {} : { scanTitle: node.scanTitle }),
        ...(node.scanText === undefined ? {} : { scanText: node.scanText }),
        timeStops: node.timeStops,
      },
    };
  };

  /** Puts a team that has not started yet on the start node. */
  const ensureStarted = Effect.fn('Game.ensureStarted')(function* (team: TeamRow) {
    if (team.node !== undefined) {
      return team;
    }

    const start = startPosition(story);
    if (start === undefined) {
      return team;
    }

    const moved = yield* store.moveTeam(team.id, team.revision, {
      ...start,
      finished: false,
      action: 'start',
    });
    // Another device may have started it in the meantime; either way read the fresh row.
    return moved ?? (yield* store.getTeam(team.id)) ?? team;
  });

  const loadTeam = Effect.fn('Game.loadTeam')(function* (teamId: number) {
    const team = yield* store.getTeam(teamId);
    if (team === undefined) {
      return yield* notFound('Tým');
    }

    return yield* ensureStarted(team);
  });

  /** What the players see before the login; it says whether the game started and is closed. */
  const intro = Effect.fn('Game.intro')(function* () {
    const [startedAt, { closed }] = yield* Effect.all([store.gameStartedAt(), gameSettings()], {
      concurrency: 'unbounded',
    });
    return { started: startedAt !== undefined, closed, ...introContent };
  });

  /** Fails when the admin closed the game. */
  const requireOpen = Effect.fn('Game.requireOpen')(function* () {
    const { closed } = yield* gameSettings();
    if (closed) {
      yield* gameClosed();
    }
  });

  /**
   * A closed game shows the team without its node; the devices keep polling until it opens. A
   * team that has finished keeps its ending: the closing is for the teams still on their way.
   */
  const closedView = (team: TeamRow): PlayerView => {
    const open = view(team);
    if (open.status === 'finished') {
      return open;
    }

    const { node: _node, ...rest } = open;
    return { ...rest, status: 'closed' };
  };

  /**
   * A device whose team plays on another one sees the team without its node until the lock is
   * free. The ending is for every device of the team: there is nothing left to play.
   */
  const lockedView = (team: TeamRow): PlayerView => {
    const open = view(team);
    if (open.status === 'finished') {
      return open;
    }

    const { node: _node, ...rest } = open;
    return { ...rest, status: 'locked' };
  };

  /** The team as the device sees it; `holdsLock` says whether the team plays on this device. */
  const playerView = Effect.fn('Game.playerView')(function* (teamId: number, holdsLock: boolean) {
    const [team, settings] = yield* Effect.all([loadTeam(teamId), gameSettings()], {
      concurrency: 'unbounded',
    });
    return settings.closed ? closedView(team) : holdsLock ? view(team) : lockedView(team);
  });

  /** Fails when the team plays on another device. */
  const requireLock = (holdsLock: boolean) =>
    holdsLock ? Effect.void : Effect.fail(new DeviceLocked({ message: DEVICE_LOCKED_MESSAGE }));

  const commit = Effect.fn('Game.commit')(function* (
    team: TeamRow,
    result: MoveResult,
    action: string,
  ) {
    if (!result.ok) {
      return yield* new InvalidMove({
        reason: reasonOf(result.error),
        message: MOVE_MESSAGES[result.error],
      });
    }

    // A `NaN` or an object in the state is a mistake in the story (or an admin's state without a
    // key the story counts on). Stored, it would make the team's row unreadable; refused, the
    // team stays where it is and the admin can mend the state.
    const broken = unsoundStateKeys(result.position.state);
    if (broken.length > 0) {
      console.error(
        `Tah ${action} týmu ${team.id} z uzlu ${team.node} dal neplatný stav (${broken.join(', ')}): ${JSON.stringify(result.position.state)}`,
      );
      return yield* new InvalidMove({
        reason: 'broken-state',
        message: MOVE_MESSAGES['broken-state'],
      });
    }

    const moved = yield* store.moveTeam(team.id, team.revision, moveOf(result, action));
    if (moved === undefined) {
      return yield* new RevisionConflict({ message: 'Váš tým už mezitím rozhodl.' });
    }

    return view(moved);
  });

  const prepareMove = Effect.fn('Game.prepareMove')(function* (
    teamId: number,
    expectedRevision: number,
  ) {
    const [team] = yield* Effect.all([loadTeam(teamId), requireOpen()], {
      concurrency: 'unbounded',
    });
    if (team.revision !== expectedRevision) {
      return yield* new RevisionConflict({ message: 'Váš tým už mezitím rozhodl.' });
    }

    if (team.node === undefined) {
      return yield* new InvalidMove({
        reason: 'not-started',
        message: MOVE_MESSAGES['not-started'],
      });
    }

    const position = { node: team.node, state: team.state };
    return { team, position };
  });

  const choose = Effect.fn('Game.choose')(function* (
    teamId: number,
    holdsLock: boolean,
    index: number,
    expectedRevision: number,
  ) {
    yield* requireLock(holdsLock);
    const { team, position } = yield* prepareMove(teamId, expectedRevision);
    return yield* commit(
      team,
      applyChoice(story, position, identityOf(team), index),
      `choice:${index}`,
    );
  });

  const scan = Effect.fn('Game.scan')(function* (
    teamId: number,
    holdsLock: boolean,
    code: string,
    expectedRevision: number,
  ) {
    yield* requireLock(holdsLock);
    const qrCode = yield* qrCodeOf(code);
    const { team, position } = yield* prepareMove(teamId, expectedRevision);
    return yield* commit(
      team,
      applyScan(story, position, identityOf(team), qrCode.id),
      `scan:${qrCode.id}`,
    );
  });

  /**
   * Any device joins a team by its code and continues where the team is. Only once the
   * organisers started the game, and while it is not closed: the team's clock runs from its
   * first login after the start.
   *
   * The device's previous session, when it sends one, lets go of the lock it may hold: a device
   * plays for one team. The new session takes the team's lock unless
   * another device of the team holds it; then this one waits until it is free.
   */
  const login = Effect.fn('Game.login')(function* (
    code: string,
    client: SessionClient,
    previousSession?: string,
  ) {
    const { id } = yield* teamOf(code);
    if ((yield* store.gameStartedAt()) === undefined) {
      return yield* new GameNotStarted({ message: GAME_NOT_STARTED_MESSAGE });
    }

    const { deviceId } = client;
    const [, banned] = yield* Effect.all(
      [requireOpen(), deviceId === undefined ? Effect.succeed(false) : store.isBanned(deviceId)],
      { concurrency: 'unbounded' },
    );
    if (banned) {
      return yield* new DeviceBanned({ message: BANNED_MESSAGE });
    }

    const team = yield* store.ensureTeam(id);
    const sessionId = crypto.randomUUID();
    // The first login starts the team's clock. The session the device came with stays: if this
    // login's answer gets lost, the phone is still logged in where it was. It only lets go of
    // the lock it may hold there.
    yield* store.createSession(
      sessionId,
      team.id,
      {
        ip: clip(client.ip, MAX_IP_LENGTH),
        userAgent: clip(client.userAgent, MAX_USER_AGENT_LENGTH),
        deviceId,
        // A random UUID like a device id; anything else is not a login attempt this app made.
        attempt: isDeviceId(client.attempt) ? client.attempt : undefined,
      },
      previousSession === '' ? undefined : previousSession,
    );

    const touched = yield* resolveSession(sessionId);
    return { sessionId, view: yield* playerView(team.id, touched?.holdsLock ?? false) };
  });

  /**
   * The team of a device's session, and whether the team plays on it; undefined when the session
   * expired, was logged out or its device banned. The session takes the team's lock when free.
   */
  const resolveSession = (sessionId: string) =>
    store.touchSession(sessionId, new Date(Date.now() - PLAYER_SESSION_TTL_MS), LOCK_LEASE_MS);

  /** Logs the device out; the team's lock it may hold is free at once. */
  const logout = (sessionId: string) => store.deleteSession(sessionId);

  return { intro, login, resolveSession, logout, playerView, choose, scan };
};
