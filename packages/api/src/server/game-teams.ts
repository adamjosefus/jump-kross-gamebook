import { startPosition, unsoundStateKeys, type State } from '@gamebook/core';
import { Effect } from 'effect';

import {
  TeamFinished,
  type GameInfo,
  type Overview,
  type TeamPhase,
  type TeamStatus,
  type TimeBreakdown,
} from '../api.ts';
import { gapKey } from '../wire.ts';
import { DEVICE_WINDOW_MS, invalidState, notFound, type GameContext } from './game-context.ts';
import {
  newTeamRow,
  type GameSettingsRow,
  type MoveRow,
  type PauseRow,
  type TeamMove,
  type TeamRow,
} from './store.ts';
import { runningMs } from './team-time.ts';
import { teamTimeline, type Gap } from './team-timeline.ts';

/** The game as the admin sees it: its start and whether it is closed. */
const gameInfo = (startedAt: Date | undefined, settings: GameSettingsRow): GameInfo => ({
  ...(startedAt === undefined ? {} : { startedAt: startedAt.toISOString() }),
  closed: settings.closed,
  ...(settings.changedAt === undefined
    ? {}
    : { closedChangedAt: settings.changedAt.toISOString() }),
});

/**
 * The admin's part of the `Game` service for the game and its teams: the overview and the times,
 * starting, closing and opening the game, and resetting and moving teams.
 */
export const makeTeamAdmin = (context: GameContext) => {
  const { store, story, teamName, isEnd, rememberSettings } = context;

  /**
   * The team's status with its times worked out from the moves (of every team, or its own). The
   * phase is where it is now, with how long by the server's clock.
   */
  const teamStatus = (
    team: TeamRow,
    devices: number,
    moves: readonly MoveRow[],
    pauses: readonly PauseRow[],
  ): TeamStatus => {
    const now = Date.now();
    const timeline = teamTimeline(story, team, moves, pauses, now);
    const phase: TeamPhase | undefined =
      timeline.phase === undefined
        ? undefined
        : {
            ...(timeline.phase.chapter === undefined ? {} : { chapter: timeline.phase.chapter }),
            counts: timeline.phase.counts,
            since: timeline.phase.since.toISOString(),
            // Without the pauses, like every time of the team.
            ms: runningMs(timeline.phase.since.getTime(), now, pauses, now),
          };
    return {
      id: team.id,
      name: teamName(team.id),
      ...(team.node === undefined ? {} : { node: team.node }),
      nodeExists: team.node === undefined || Object.hasOwn(story.nodes, team.node),
      state: team.state,
      revision: team.revision,
      finished: team.finishedAt !== undefined,
      // A team without a row never logged in and has no last move.
      ...(team.node === undefined && team.revision === 0
        ? {}
        : { updatedAt: team.updatedAt.toISOString() }),
      devices,
      ...(team.startedAt === undefined
        ? {}
        : {
            startedAt: team.startedAt.toISOString(),
            playtimeMs: timeline.totalMs,
            resultMs: timeline.resultMs,
          }),
      ...(team.finishedAt === undefined ? {} : { finishedAt: team.finishedAt.toISOString() }),
      ...(phase === undefined ? {} : { phase }),
    };
  };

  const startGame = Effect.fn('Game.startGame')(function* () {
    const [startedAt, settings] = yield* Effect.all([store.startGame(), store.gameSettings()], {
      concurrency: 'unbounded',
    });
    return gameInfo(startedAt, settings);
  });

  const singleTeamStatus = Effect.fn('Game.singleTeamStatus')(function* (team: TeamRow) {
    const [devices, moves, pauses] = yield* Effect.all(
      [
        store.activeDevices(new Date(Date.now() - DEVICE_WINDOW_MS)),
        store.listMoves(team.id),
        store.listPauses(),
      ],
      { concurrency: 'unbounded' },
    );
    return teamStatus(team, devices.get(team.id) ?? 0, moves, pauses);
  });

  const overview = Effect.fn('Game.overview')(function* () {
    const [teams, log, moves, devices, visits, gameStartedAt, settings, pauses] = yield* Effect.all(
      [
        store.listTeams(),
        store.recentLog(50),
        store.listMoves(),
        store.activeDevices(new Date(Date.now() - DEVICE_WINDOW_MS)),
        store.visitCounts(),
        store.gameStartedAt(),
        // The admin sees the stored setting, not this instance's cached copy.
        store.gameSettings(),
        store.listPauses(),
      ],
      { concurrency: 'unbounded' },
    );
    const result: Overview = {
      game: gameInfo(gameStartedAt, settings),
      // Every team of the story; one that never logged in has no row yet.
      teams: story.teams.map(({ id }) => {
        const team = teams.find((row) => row.id === id) ?? notStarted(id);
        return teamStatus(team, devices.get(id) ?? 0, moves, pauses);
      }),
      codes: story.codes,
      chapters: story.chapters,
      log: log.map((entry) => ({
        teamId: entry.teamId,
        at: entry.at.toISOString(),
        action: entry.action,
        state: entry.state,
        ...(entry.fromNode === undefined ? {} : { fromNode: entry.fromNode }),
        ...(entry.toNode === undefined ? {} : { toNode: entry.toNode }),
      })),
      visits: Object.fromEntries(visits),
    };
    return result;
  });

  const timeBreakdown = Effect.fn('Game.timeBreakdown')(function* () {
    const [teams, moves, pauses] = yield* Effect.all(
      [store.listTeams(), store.listMoves(), store.listPauses()],
      { concurrency: 'unbounded' },
    );
    const now = Date.now();
    const timelines = story.teams.map(({ id }) => ({
      id,
      timeline: teamTimeline(
        story,
        teams.find((row) => row.id === id) ?? notStarted(id),
        moves,
        pauses,
        now,
      ),
    }));
    // The gaps any team went through, each once, between the chapters in the story's order: the
    // start before every chapter, the end after.
    const position = (chapter: string, missing: number) => {
      const index = story.chapters.findIndex((known) => known.id === chapter);
      return index < 0 ? missing : index;
    };

    const gaps = [
      ...new Map(
        timelines.flatMap(({ timeline }) =>
          timeline.gapsSeen.map((gap): readonly [string, Gap] => [gapKey(gap), gap]),
        ),
      ).values(),
    ].toSorted(
      (first, second) =>
        position(first.from, -1) - position(second.from, -1) ||
        position(first.to, Infinity) - position(second.to, Infinity),
    );
    const result: TimeBreakdown = {
      chapters: story.chapters,
      timers: story.timers,
      gaps,
      teams: timelines.map(({ id, timeline }) => ({
        id,
        chapters: Object.fromEntries(timeline.chapters),
        gaps: Object.fromEntries(timeline.gaps),
      })),
    };
    return result;
  });

  /** A team of the story that never logged in and has no row yet. */
  const notStarted = (id: number) => newTeamRow(id, new Date(0));

  const requireTeam = Effect.fn('Game.requireTeam')(function* (id: number) {
    if (!story.teams.some((team) => team.id === id)) {
      return yield* notFound('Tým');
    }

    return yield* store.ensureTeam(id);
  });

  /**
   * The admin's move of a team, whatever its devices do at the same moment: a player's move in
   * between must not make the admin's one silently vanish. The row exists, so the move applies.
   */
  const adminMove = Effect.fn('Game.adminMove')(function* (team: TeamRow, move: TeamMove) {
    const moved = yield* store.moveTeam(team.id, undefined, move);
    if (moved === undefined) {
      return yield* Effect.die(new Error(`Tým ${team.id} zmizel.`));
    }

    return moved;
  });

  /** Puts the team back on the start with the initial state, on every device. */
  const resetTeam = Effect.fn('Game.resetTeam')(function* (id: number) {
    const team = yield* requireTeam(id);
    const start = startPosition(story);
    // Whatever the team's devices do meanwhile, like `adminMove`.
    const reset = yield* store.resetTeam(team.id, {
      node: start?.node,
      state: start?.state ?? {},
      finished: false,
      action: 'reset',
    });
    if (reset === undefined) {
      return yield* Effect.die(new Error(`Tým ${team.id} zmizel.`));
    }

    return yield* singleTeamStatus(reset);
  });

  /**
   * Forgets when the team started and what it read, and logs its devices out; where the team is
   * stays. The clock then runs from the next login, as at the start of the game. A team at the
   * end is refused: its end would come before its new start.
   */
  const resetTeamTime = Effect.fn('Game.resetTeamTime')(function* (id: number) {
    const team = yield* requireTeam(id);
    // The store checks the end itself, in the same write: the team may finish right now.
    if (!(yield* store.resetTiming(id))) {
      return yield* new TeamFinished({
        message: 'Tým už je v cíli. Jeho čas jde vynulovat jen restartem hry týmu.',
      });
    }

    // The row read before the write may be a move behind the team.
    return yield* singleTeamStatus({
      ...((yield* store.getTeam(id)) ?? team),
      startedAt: undefined,
    });
  });

  /**
   * A new game: every team back on the start, in one write, so no team is left behind. The game
   * is no longer started and every device is logged out, so the teams log in again once the
   * organisers start it and their clocks run from then.
   */
  const resetAll = Effect.fn('Game.resetAll')(function* () {
    const start = startPosition(story);
    const rows = yield* store.resetTeams(
      story.teams.map(({ id }) => id),
      { node: start?.node, state: start?.state ?? {}, finished: false, action: 'reset' },
    );
    // The first logins and the devices of every team were just cleared.
    return rows.map((row) => teamStatus(row, 0, [], []));
  });

  const moveTeam = Effect.fn('Game.moveTeam')(function* (id: number, node: string, given: State) {
    const team = yield* requireTeam(id);
    // `story.nodes[node]` alone would find `toString` and the like on the prototype.
    if (!Object.hasOwn(story.nodes, node)) {
      return yield* notFound(`Uzel ${node}`);
    }

    // A key the admin leaves out keeps the start's value, so the story does not count with a
    // missing one later (`state.gold - 20` of nothing is `NaN`).
    const state: State = { ...startPosition(story)?.state, ...given };
    if (unsoundStateKeys(state).length > 0) {
      return yield* invalidState(state);
    }

    const moved = yield* adminMove(team, {
      node,
      state,
      finished: isEnd(node),
      action: 'admin',
    });
    return yield* singleTeamStatus(moved);
  });

  /** Opens or closes the game for every team at once; the admin's own test runs go on. */
  const setClosed = Effect.fn('Game.setClosed')(function* (closed: boolean) {
    const [row, startedAt] = yield* Effect.all(
      [store.setGameClosed(closed), store.gameStartedAt()],
      { concurrency: 'unbounded' },
    );
    // This instance knows at once; the others within `SETTINGS_TTL_MS`.
    rememberSettings(row);
    return gameInfo(startedAt, row);
  });

  return {
    overview,
    timeBreakdown,
    startGame,
    setClosed,
    resetTeam,
    resetTeamTime,
    resetAll,
    moveTeam,
  };
};
