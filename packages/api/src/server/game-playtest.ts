import {
  applyChoice,
  applyScan,
  availableScans,
  renderNode,
  sampleTeam,
  startPosition,
  unsoundStateKeys,
  type MoveResult,
  nodeOf,
} from '@gamebook/core';
import { Effect } from 'effect';

import { InvalidMove, type PlaytestView } from '../api.ts';
import {
  invalidState,
  MOVE_MESSAGES,
  notFound,
  reasonOf,
  type GameContext,
} from './game-context.ts';
import type { TeamRow } from './store.ts';

/** The admin's test runs, part of the `Game` service. */
export const makePlaytest = (context: GameContext) => {
  const { story, teamOf, qrCodeOf } = context;

  /** A test run: the same rules as the game, but the position comes from the client. */
  const playtest = Effect.fn('Game.playtest')(function* (input: {
    readonly position?: { readonly node: string; readonly state: TeamRow['state'] };
    readonly team?: number;
    readonly move?:
      | { readonly choice: number }
      | { readonly scan: number }
      | { readonly code: string };
  }) {
    // At the intro only a team's login code (or no move, which skips it) goes on, to the start.
    const scanned =
      input.position === undefined && input.move !== undefined && 'code' in input.move
        ? yield* teamOf(input.move.code)
        : undefined;
    const team =
      scanned ?? story.teams.find((known) => known.id === input.team) ?? sampleTeam(story);
    if (input.position !== undefined) {
      if (nodeOf(story, input.position.node) === undefined) {
        return yield* notFound(`Uzel ${input.position.node}`);
      }

      if (unsoundStateKeys(input.position.state).length > 0) {
        return yield* invalidState(input.position.state);
      }
    }

    const start = input.position ?? startPosition(story);
    if (start === undefined) {
      return yield* notFound('Start');
    }

    const result: MoveResult =
      input.move === undefined || input.position === undefined
        ? { ok: true, position: start }
        : 'choice' in input.move
          ? applyChoice(story, start, team, input.move.choice)
          : applyScan(
              story,
              start,
              team,
              'scan' in input.move ? input.move.scan : (yield* qrCodeOf(input.move.code)).id,
            );
    if (!result.ok) {
      return yield* new InvalidMove({
        reason: reasonOf(result.error),
        message: MOVE_MESSAGES[result.error],
      });
    }

    const { position } = result;
    const node = nodeOf(story, position.node);
    const rendered = renderNode(story, position, team);
    if (node === undefined || rendered === undefined) {
      return yield* notFound(`Uzel ${position.node}`);
    }

    const visit: PlaytestView = {
      team,
      node: position.node,
      state: position.state,
      view: {
        ...rendered,
        scans: availableScans(node, position.state, team).flatMap(
          (option) => story.codes.find((qrCode) => qrCode.id === option.scan.code) ?? [],
        ),
      },
    };
    return visit;
  });

  return { playtest };
};
