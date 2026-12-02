import {
  loginMessages,
  sampleTeam,
  toGraph,
  unsoundStateKeys,
  verifyQr,
  type GameGraph,
  type MoveError,
  type State,
  type Story,
} from '@gamebook/core';
import { Context, Effect } from 'effect';

import { InvalidCode, InvalidState, NotFound } from '../api.ts';
import { ServerConfig } from './config.ts';
import { Store, type GameSettingsRow, type TeamRow } from './store.ts';

export const MOVE_MESSAGES: Readonly<Record<MoveError | 'not-started' | 'broken-state', string>> = {
  'wrong-code': 'Tento kód vás teď nikam nevede.',
  'scan-required': 'Pokračujte naskenováním QR kódu.',
  'no-scan': 'Teď se vybírá v aplikaci, ne skenováním.',
  'unavailable-choice': 'Tuto volbu teď nelze vybrat.',
  finished: 'Hra už skončila.',
  'unknown-node': 'Příběh je teď nedostupný. Kontaktujte organizátory.',
  'missing-target': 'Příběh je teď nedostupný. Kontaktujte organizátory.',
  'not-started': 'Hra ještě nezačala.',
  'broken-state': 'Příběh je teď nedostupný. Kontaktujte organizátory.',
};

/** The reason a refused move is sent with; a temporary alias, see `InvalidMove`. */
export const reasonOf = (error: MoveError) => (error === 'wrong-code' ? 'wrong-location' : error);

export const DEVICE_WINDOW_MS = 2 * 60 * 1000;

/**
 * A team plays within a day or two; after that the phone has to scan the team code again. The
 * cookie expires then and the server refuses the session too, even when the cookie was kept.
 */
export const PLAYER_SESSION_TTL_MS = 2 * 24 * 60 * 60 * 1000;

/** Whether a device's cookie holds an id this server gave it (`crypto.randomUUID()`). */
export const isDeviceId = (value: string | undefined): value is string =>
  value !== undefined &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

/**
 * How long an instance trusts the setting it read. Every poll and move of every phone needs it,
 * so it is not read from the database each time; a change by the admin reaches the instance that
 * made it at once and the others within this time.
 */
const SETTINGS_TTL_MS = 5000;

/** The state the game cannot hold, named for the admin. */
export const invalidState = (state: State) =>
  new InvalidState({
    message: `Stav má hodnoty, které nejsou text, číslo ani ano/ne: ${unsoundStateKeys(state).join(', ')}.`,
  });

/** Small pause after a wrong code, so codes cannot be guessed quickly. */
const penalty = Effect.sleep('400 millis');

export const notFound = (what: string) => new NotFound({ message: `${what} neexistuje.` });

/** The story teams play; part of the deployed code, so it changes only with a deploy. */
export class CurrentStory extends Context.Service<CurrentStory, Story>()('gamebook/CurrentStory') {}

/** Makes the `GameContext` of a server instance. */
export const makeGameContext = Effect.gen(function* () {
  const store = yield* Store;
  const config = yield* ServerConfig;
  const story = yield* CurrentStory;
  // Previews depend only on the story, so the graph is computed once, lazily on the first
  // admin request; the cache has to be a `let` for that.
  let cachedGraph: GameGraph | undefined;
  const graph = () => (cachedGraph ??= toGraph(story));

  // Before the login there is no team; these texts are written without one.
  const loginTexts = loginMessages(story, sampleTeam(story));

  // The setting with the time it was read; kept between requests, so it is a `let`.
  let cachedSettings: { readonly row: GameSettingsRow; readonly at: number } | undefined;
  const gameSettings = Effect.fn('Game.gameSettings')(function* () {
    const now = Date.now();
    if (cachedSettings !== undefined && now - cachedSettings.at < SETTINGS_TTL_MS) {
      return cachedSettings.row;
    }

    const row = yield* store.gameSettings();
    cachedSettings = { row, at: now };
    return row;
  });

  /** Takes a setting this instance just wrote as read now, see `SETTINGS_TTL_MS`. */
  const rememberSettings = (row: GameSettingsRow) => {
    cachedSettings = { row, at: Date.now() };
  };

  const teamName = (id: number) => story.teams.find((team) => team.id === id)?.name ?? `Tým ${id}`;

  const isEnd = (node: string | undefined) => node === story.outroNode;

  const identityOf = (team: TeamRow) => ({ id: team.id, name: teamName(team.id) });

  /** The story's team whose login code was scanned. */
  const teamOf = Effect.fn('Game.teamOf')(function* (code: string) {
    const payload = yield* Effect.promise(() => verifyQr(config.qrSecret, code));
    if (payload?.kind !== 'T') {
      yield* penalty;
      return yield* new InvalidCode({
        message: payload === undefined ? loginTexts.foreignCode : loginTexts.notTeamCode,
      });
    }

    const team = story.teams.find((candidate) => candidate.id === payload.id);
    if (team === undefined) {
      return yield* new InvalidCode({ message: loginTexts.unknownTeam });
    }

    return team;
  });

  /** The story's code a scanned QR code is. */
  const qrCodeOf = Effect.fn('Game.qrCodeOf')(function* (code: string) {
    const payload = yield* Effect.promise(() => verifyQr(config.qrSecret, code));
    if (payload === undefined) {
      yield* penalty;
      return yield* new InvalidCode({ message: 'Tento QR kód nepatří ke hře.' });
    }

    if (payload.kind === 'T') {
      return yield* new InvalidCode({ message: 'Tohle je přihlašovací kód týmu.' });
    }

    const qrCode = story.codes.find((candidate) => candidate.id === payload.id);
    if (qrCode === undefined) {
      return yield* new InvalidCode({ message: 'Tento QR kód už neplatí.' });
    }

    return qrCode;
  });

  return {
    store,
    config,
    story,
    graph,
    gameSettings,
    rememberSettings,
    teamName,
    isEnd,
    identityOf,
    teamOf,
    qrCodeOf,
  };
});

/**
 * What the parts of the `Game` service share: the story, the store, the cached game setting and
 * how the story's teams and codes are found. Each part (`game-player.ts`, `game-devices.ts`,
 * `game-teams.ts`, `game-playtest.ts`, `game-codes.ts`) is made from it.
 */
export type GameContext = Effect.Success<typeof makeGameContext>;
