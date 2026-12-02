import type { PlaytestView } from '@gamebook/api';
import { parseQr } from '@gamebook/core';

/** A move of a test run: a choice, a scan skipped from the toolbar, or a code scanned or typed. */
export type Move =
  | { readonly choice: number }
  | { readonly scan: number }
  | { readonly code: string };

/** One visited node and how the run got there; the first visit has no `via`. */
export interface PlaytestVisit extends PlaytestView {
  readonly via?: string;
  /** The move that led here, as written in the URL. */
  readonly token?: string;
  /** The intro before login; it has no position yet. */
  readonly intro?: true;
}

/**
 * Moves in the URL, separated by dots: `c2` the choice with index 2, `s1` scanning code 1
 * skipped, `qL-1-5FV2XY` a scanned code, `x` the login skipped.
 */
export const encodeMove = (move: Move | undefined): string =>
  move === undefined
    ? 'x'
    : 'choice' in move
      ? `c${move.choice}`
      : 'scan' in move
        ? `s${move.scan}`
        : `q${move.code}`;

/** `undefined` is the skipped login; a token nobody wrote is `invalid`, not a move. */
export const decodeMove = (token: string): Move | undefined | 'invalid' => {
  const rest = token.slice(1);
  if (token === 'x') {
    return undefined;
  }

  if (token.startsWith('c') && /^\d+$/.test(rest)) {
    return { choice: Number(rest) };
  }

  if (token.startsWith('s') && /^\d+$/.test(rest)) {
    return { scan: Number(rest) };
  }

  if (token.startsWith('q') && rest !== '') {
    return { code: rest };
  }

  return 'invalid';
};

/** How the path shows the move from `from`. */
export const viaOf = (from: PlaytestVisit, move: Move | undefined): string => {
  if (move === undefined) {
    return 'Přihlášení přeskočeno';
  }

  if ('choice' in move) {
    const label = from.view.choices.find((choice) => choice.index === move.choice)?.label;
    // An empty text is the plain arrow „Další“.
    return label === undefined ? `Volba ${move.choice}` : label === '' ? 'Další' : label;
  }

  const scanned = 'scan' in move ? move.scan : parseQr(move.code)?.id;
  const name = from.view.scans.find((qrCode) => qrCode.id === scanned)?.name;
  if ('scan' in move) {
    return `${name ?? `Kód ${move.scan}`} (přeskočeno)`;
  }

  return from.intro === true ? `Kód týmu ${move.code}` : `QR ${name ?? move.code}`;
};

/** The visit the server's answer to `move` from `from` makes, with how the run got there. */
export const visitAfter = (
  from: PlaytestVisit,
  move: Move | undefined,
  next: PlaytestView,
): PlaytestVisit => ({ ...next, via: viaOf(from, move), token: encodeMove(move) });

/** Why a replayed path stopped early: a token that is not a move, or a move that failed. */
export type ReplayStop = { readonly token: string } | { readonly error: unknown };

/** The visits a replay got through, and why it stopped before the end, if it did. */
export interface Replay {
  readonly visits: readonly PlaytestVisit[];
  readonly stop?: ReplayStop;
}

/**
 * Replays the moves one after another from `from`, each through `play`. The story may have
 * changed since the path was written; the path stops where it no longer goes on.
 */
export const replayVisits = async (
  from: PlaytestVisit,
  tokens: readonly string[],
  play: (from: PlaytestVisit, move: Move | undefined) => Promise<PlaytestVisit>,
): Promise<Replay> => {
  const visits: PlaytestVisit[] = [];
  let current = from;
  for (const token of tokens) {
    const move = decodeMove(token);
    // A mistyped token, or a skipped login after the intro, would otherwise replay as a skipped
    // login and the rest of the path would go on from a wrong place.
    if (move === 'invalid' || (move === undefined && current.intro !== true)) {
      return { visits, stop: { token } };
    }

    try {
      // The moves go one after another: each starts where the one before it ended.
      current = await play(current, move);
    } catch (error: unknown) {
      return { visits, stop: { error } };
    }

    visits.push(current);
  }

  return { visits };
};
