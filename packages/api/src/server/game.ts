import { Context, Effect, Layer } from 'effect';

import { makeCodes } from './game-codes.ts';
import { makeGameContext } from './game-context.ts';
import { makeDeviceAdmin } from './game-devices.ts';
import { makePlayerGame } from './game-player.ts';
import { makePlaytest } from './game-playtest.ts';
import { makeTeamAdmin } from './game-teams.ts';

export { CurrentStory, isDeviceId, PLAYER_SESSION_TTL_MS } from './game-context.ts';
export { LOCK_LEASE_MS } from './store.ts';

/**
 * The game as the handlers use it: the players' part, the admin's parts for the devices and for
 * the game and its teams, the test runs and the printable codes, made from one shared context.
 */
export class Game extends Context.Service<Game>()('gamebook/Game', {
  make: Effect.gen(function* () {
    const context = yield* makeGameContext;
    return {
      graph: context.graph,
      ...makePlayerGame(context),
      ...makeDeviceAdmin(context),
      ...makeTeamAdmin(context),
      ...makePlaytest(context),
      ...makeCodes(context),
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make);
}
