import { Schema } from 'effect';

import {
  DevicesWire,
  devicesFromWire,
  OverviewWire,
  overviewFromWire,
  PlayerIntroWire,
  playerIntroFromWire,
  PlayerViewWire,
  playerViewFromWire,
  TimeBreakdownWire,
  timeBreakdownFromWire,
} from '../src/wire.ts';

/** Reads an answer sent in its compact form back as the object the client decodes. */
const compactReader =
  <A, I>(wire: Schema.Codec<A, I>, fromWire: (value: A) => unknown) =>
  // oxlint-disable-next-line typescript/no-explicit-any -- the tests read answers loosely.
  (raw: unknown): any =>
    fromWire(Schema.decodeUnknownSync(wire)(raw));

export const readPlayerView = compactReader(PlayerViewWire, playerViewFromWire);

/** The readers of the polled answers, which come compact, by path. */
export const COMPACT: Readonly<Record<string, (raw: unknown) => unknown>> = {
  '/api/player/intro': compactReader(PlayerIntroWire, playerIntroFromWire),
  '/api/player/login': readPlayerView,
  '/api/player/state': readPlayerView,
  '/api/player/choose': readPlayerView,
  '/api/player/scan': readPlayerView,
  '/api/admin/overview': compactReader(OverviewWire, overviewFromWire),
  '/api/admin/time-breakdown': compactReader(TimeBreakdownWire, timeBreakdownFromWire),
  '/api/admin/devices': compactReader(DevicesWire, devicesFromWire),
};
