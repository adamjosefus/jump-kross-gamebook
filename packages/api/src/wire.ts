/**
 * The compact form of the answers phones and the admin's live pages poll: arrays by position
 * instead of objects with keys, enums as indexes, times as epoch milliseconds. Dozens of phones ask
 * every half a minute over a whole day, so the bytes add up on weak mobile data.
 *
 * Only the wire changes: `api.ts` composes each tuple schema here with the object schema the code
 * works with (`Schema.decodeTo`), so the handlers return objects and the client gets objects. A
 * missing value is `null` in its place.
 */
import { THEMES } from '@gamebook/core';
import { Schema } from 'effect';

import type {
  BannedDevice,
  Chapter,
  ChapterGap,
  Device,
  Devices,
  GameInfo,
  Overview,
  PlayerIntro,
  PlayerSegment,
  PlayerView,
  QrCode,
  TeamPhase,
  TeamStatus,
  TimeBreakdown,
  Timer,
} from './api.ts';

/**
 * The node types by their index on the wire; `NodeType` in `api.ts` is made from this list, so the
 * two cannot differ. The order only ever grows at its end: a phone on the previous build reads the
 * index.
 */
export const NODE_TYPES = ['intro', 'start', 'passage', 'end'] as const;

/**
 * The player's statuses by their index on the wire; `PlayerView.status` is made from this list. The
 * order only ever grows at its end.
 */
export const PLAYER_STATUSES = ['playing', 'finished', 'not-ready', 'closed', 'locked'] as const;

const Value = Schema.Union([Schema.String, Schema.Number, Schema.Boolean]);
const State = Schema.Record(Schema.String, Value);
const Index = Schema.Number;
/** Epoch milliseconds. */
const Time = Schema.Number;
const NullableString = Schema.NullOr(Schema.String);
const NullableNumber = Schema.NullOr(Schema.Number);
const NullableTime = Schema.NullOr(Time);

/** The index of a value in its list; a value the list lacks is a bug. */
const indexOf = <T>(list: readonly T[], value: T): number => {
  const index = list.indexOf(value);
  if (index < 0) {
    throw new Error(`Unknown value ${String(value)}`);
  }

  return index;
};

const valueAt = <T>(list: readonly T[], index: number): T => {
  const value = list[index];
  if (value === undefined) {
    throw new Error(`Unknown index ${index}`);
  }

  return value;
};

const toTime = (iso: string) => Date.parse(iso);
const fromTime = (ms: number) => new Date(ms).toISOString();
const maybeToTime = (iso: string | undefined) => (iso === undefined ? null : toTime(iso));
const maybeFromTime = (ms: number | null) => (ms === null ? undefined : fromTime(ms));

// ---------------------------------------------------------------------------------------------
// Player

/** `[theme, content, svg, next]` */
const SegmentWire = Schema.Tuple([Index, Schema.String, NullableString, NullableString]);

const segmentToWire = (segment: PlayerSegment): typeof SegmentWire.Type => [
  indexOf(THEMES, segment.theme),
  segment.content,
  segment.svg ?? null,
  segment.next ?? null,
];

const segmentFromWire = ([theme, content, svg, next]: typeof SegmentWire.Type): PlayerSegment => ({
  theme: valueAt(THEMES, theme),
  ...(svg === null ? {} : { svg }),
  content,
  ...(next === null ? {} : { next }),
});

/** `[index, label]` */
const ChoiceWire = Schema.Tuple([Schema.Number, Schema.String]);

/** `[id, type, segments, choices, scan, timeStops, scanTitle, scanText]` */
const NodeWire = Schema.Tuple([
  Schema.String,
  Index,
  Schema.Array(SegmentWire),
  Schema.Array(ChoiceWire),
  Schema.Boolean,
  Schema.Boolean,
  NullableString,
  NullableString,
]);

type PlayerNode = NonNullable<PlayerView['node']>;

const nodeToWire = (node: PlayerNode): typeof NodeWire.Type => [
  node.id,
  indexOf(NODE_TYPES, node.type),
  node.segments.map(segmentToWire),
  node.choices.map((choice) => [choice.index, choice.label] as const),
  node.scan,
  node.timeStops,
  node.scanTitle ?? null,
  node.scanText ?? null,
];

const nodeFromWire = ([
  id,
  type,
  segments,
  choices,
  scan,
  timeStops,
  scanTitle,
  scanText,
]: typeof NodeWire.Type): PlayerNode => ({
  id,
  type: valueAt(NODE_TYPES, type),
  segments: segments.map(segmentFromWire),
  choices: choices.map(([index, label]) => ({ index, label })),
  scan,
  ...(scanTitle === null ? {} : { scanTitle }),
  ...(scanText === null ? {} : { scanText }),
  timeStops,
});

/** `[loggedIn, sameTeam, switchTitle, switchText, switchConfirm, switchCancel]` */
const LoginMessagesWire = Schema.Tuple([
  Schema.String,
  Schema.String,
  Schema.String,
  Schema.String,
  Schema.String,
  Schema.String,
]);

/** `[revision, status, [teamId, teamName], loginMessages, node]` */
export const PlayerViewWire = Schema.Tuple([
  Schema.Number,
  Index,
  Schema.Tuple([Schema.Number, Schema.String]),
  LoginMessagesWire,
  Schema.NullOr(NodeWire),
]);

export const playerViewToWire = (view: PlayerView): typeof PlayerViewWire.Type => {
  const messages = view.loginMessages;
  return [
    view.revision,
    indexOf(PLAYER_STATUSES, view.status),
    [view.team.id, view.team.name],
    [
      messages.loggedIn,
      messages.sameTeam,
      messages.switchTitle,
      messages.switchText,
      messages.switchConfirm,
      messages.switchCancel,
    ],
    view.node === undefined ? null : nodeToWire(view.node),
  ];
};

export const playerViewFromWire = ([
  revision,
  status,
  [id, name],
  [loggedIn, sameTeam, switchTitle, switchText, switchConfirm, switchCancel],
  node,
]: typeof PlayerViewWire.Type): PlayerView => ({
  team: { id, name },
  revision,
  status: valueAt(PLAYER_STATUSES, status),
  loginMessages: { loggedIn, sameTeam, switchTitle, switchText, switchConfirm, switchCancel },
  ...(node === null ? {} : { node: nodeFromWire(node) }),
});

/** `[started, closed, segments, scanTitle, scanText]` */
export const PlayerIntroWire = Schema.Tuple([
  Schema.Boolean,
  Schema.Boolean,
  Schema.Array(SegmentWire),
  NullableString,
  NullableString,
]);

export const playerIntroToWire = (intro: PlayerIntro): typeof PlayerIntroWire.Type => [
  intro.started,
  intro.closed,
  intro.segments.map(segmentToWire),
  intro.scanTitle ?? null,
  intro.scanText ?? null,
];

export const playerIntroFromWire = ([
  started,
  closed,
  segments,
  scanTitle,
  scanText,
]: typeof PlayerIntroWire.Type): PlayerIntro => ({
  started,
  closed,
  segments: segments.map(segmentFromWire),
  ...(scanTitle === null ? {} : { scanTitle }),
  ...(scanText === null ? {} : { scanText }),
});

// ---------------------------------------------------------------------------------------------
// Admin

/** `[startedAt, closed, closedChangedAt]` */
const GameInfoWire = Schema.Tuple([NullableTime, Schema.Boolean, NullableTime]);

const gameInfoToWire = (game: GameInfo): typeof GameInfoWire.Type => [
  maybeToTime(game.startedAt),
  game.closed,
  maybeToTime(game.closedChangedAt),
];

const gameInfoFromWire = ([startedAt, closed, changedAt]: typeof GameInfoWire.Type): GameInfo => ({
  ...(startedAt === null ? {} : { startedAt: fromTime(startedAt) }),
  closed,
  ...(changedAt === null ? {} : { closedChangedAt: fromTime(changedAt) }),
});

/** `[chapter, counts, since, ms]` */
const PhaseWire = Schema.Tuple([NullableString, Schema.Boolean, Time, Schema.Number]);

const phaseToWire = (phase: TeamPhase): typeof PhaseWire.Type => [
  phase.chapter ?? null,
  phase.counts,
  toTime(phase.since),
  phase.ms,
];

const phaseFromWire = ([chapter, counts, since, ms]: typeof PhaseWire.Type): TeamPhase => ({
  ...(chapter === null ? {} : { chapter }),
  counts,
  since: fromTime(since),
  ms,
});

/**
 * `[id, name, node, nodeExists, state, revision, finished, devices, updatedAt, startedAt,
 * finishedAt, playtimeMs, resultMs, phase]`
 */
const TeamStatusWire = Schema.Tuple([
  Schema.Number,
  Schema.String,
  NullableString,
  Schema.Boolean,
  State,
  Schema.Number,
  Schema.Boolean,
  Schema.Number,
  NullableTime,
  NullableTime,
  NullableTime,
  NullableNumber,
  NullableNumber,
  Schema.NullOr(PhaseWire),
]);

const teamStatusToWire = (team: TeamStatus): typeof TeamStatusWire.Type => [
  team.id,
  team.name,
  team.node ?? null,
  team.nodeExists,
  team.state,
  team.revision,
  team.finished,
  team.devices,
  maybeToTime(team.updatedAt),
  maybeToTime(team.startedAt),
  maybeToTime(team.finishedAt),
  team.playtimeMs ?? null,
  team.resultMs ?? null,
  team.phase === undefined ? null : phaseToWire(team.phase),
];

const teamStatusFromWire = ([
  id,
  name,
  node,
  nodeExists,
  state,
  revision,
  finished,
  devices,
  updatedAt,
  startedAt,
  finishedAt,
  playtimeMs,
  resultMs,
  phase,
]: typeof TeamStatusWire.Type): TeamStatus => {
  const updated = maybeFromTime(updatedAt);
  const started = maybeFromTime(startedAt);
  const ended = maybeFromTime(finishedAt);
  return {
    id,
    name,
    ...(node === null ? {} : { node }),
    nodeExists,
    state,
    revision,
    finished,
    ...(updated === undefined ? {} : { updatedAt: updated }),
    devices,
    ...(started === undefined ? {} : { startedAt: started }),
    ...(ended === undefined ? {} : { finishedAt: ended }),
    ...(playtimeMs === null ? {} : { playtimeMs }),
    ...(resultMs === null ? {} : { resultMs }),
    ...(phase === null ? {} : { phase: phaseFromWire(phase) }),
  };
};

/** `[id, name, counts, timer]` */
const ChapterWire = Schema.Tuple([Schema.String, Schema.String, Schema.Boolean, Schema.String]);

const chapterToWire = (chapter: Chapter): typeof ChapterWire.Type => [
  chapter.id,
  chapter.name,
  chapter.counts,
  chapter.timer,
];

const chapterFromWire = ([id, name, counts, timer]: typeof ChapterWire.Type): Chapter => ({
  id,
  name,
  counts,
  timer,
});

/** `[id, name]` */
const QrCodeWire = Schema.Tuple([Schema.Number, Schema.String]);

/** `[teamId, at, action, state, fromNode, toNode]` */
const LogEntryWire = Schema.Tuple([
  Schema.Number,
  Time,
  Schema.String,
  State,
  NullableString,
  NullableString,
]);

/** `[game, teams, codes, chapters, log, visits]` */
export const OverviewWire = Schema.Tuple([
  GameInfoWire,
  Schema.Array(TeamStatusWire),
  Schema.Array(QrCodeWire),
  Schema.Array(ChapterWire),
  Schema.Array(LogEntryWire),
  Schema.Record(Schema.String, Schema.Number),
]);

export const overviewToWire = (overview: Overview): typeof OverviewWire.Type => [
  gameInfoToWire(overview.game),
  overview.teams.map(teamStatusToWire),
  overview.codes.map((qrCode) => [qrCode.id, qrCode.name] as const),
  overview.chapters.map(chapterToWire),
  overview.log.map(
    (entry) =>
      [
        entry.teamId,
        toTime(entry.at),
        entry.action,
        entry.state,
        entry.fromNode ?? null,
        entry.toNode ?? null,
      ] as const,
  ),
  overview.visits,
];

export const overviewFromWire = ([
  game,
  teams,
  codes,
  chapters,
  log,
  visits,
]: typeof OverviewWire.Type): Overview => ({
  game: gameInfoFromWire(game),
  teams: teams.map(teamStatusFromWire),
  codes: codes.map(([id, name]): QrCode => ({ id, name })),
  chapters: chapters.map(chapterFromWire),
  log: log.map(([teamId, at, action, state, fromNode, toNode]) => ({
    teamId,
    at: fromTime(at),
    action,
    ...(fromNode === null ? {} : { fromNode }),
    ...(toNode === null ? {} : { toNode }),
    state,
  })),
  visits,
});

/**
 * `[chapters, timers, gaps, teams]`; a team is `[id, chapterMs, gapMs]`, its times in the order of
 * `chapters` and `gaps`, `null` where the team has none.
 */
export const TimeBreakdownWire = Schema.Tuple([
  Schema.Array(ChapterWire),
  Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
  Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
  Schema.Array(
    Schema.Tuple([Schema.Number, Schema.Array(NullableNumber), Schema.Array(NullableNumber)]),
  ),
]);

/**
 * The key of a gap in the teams' times: `from>to`. Here rather than in `api.ts`, which imports
 * this file, so both use it; `api.ts` exports it with the rest of the API.
 */
export const gapKey = ({ from, to }: ChapterGap) => `${from}>${to}`;

/** The times by key, in the order of `keys`, `null` where one is missing. */
const aligned = (keys: readonly string[], times: Readonly<Record<string, number>>) =>
  keys.map((key) => times[key] ?? null);

/** The times back by key, without the missing ones. */
const byKey = (keys: readonly string[], times: readonly (number | null)[]) =>
  Object.fromEntries(
    keys.flatMap((key, index) => {
      const time = times[index];
      return time === null || time === undefined ? [] : [[key, time] as const];
    }),
  );

export const timeBreakdownToWire = (breakdown: TimeBreakdown): typeof TimeBreakdownWire.Type => {
  const chapterIds = breakdown.chapters.map(({ id }) => id);
  const gapKeys = breakdown.gaps.map(gapKey);
  return [
    breakdown.chapters.map(chapterToWire),
    breakdown.timers.map((timer) => [timer.key, timer.name] as const),
    breakdown.gaps.map((gap) => [gap.from, gap.to] as const),
    breakdown.teams.map(
      (team) => [team.id, aligned(chapterIds, team.chapters), aligned(gapKeys, team.gaps)] as const,
    ),
  ];
};

export const timeBreakdownFromWire = ([
  chapters,
  timers,
  gaps,
  teams,
]: typeof TimeBreakdownWire.Type): TimeBreakdown => {
  const decodedChapters = chapters.map(chapterFromWire);
  const decodedGaps = gaps.map(([from, to]): ChapterGap => ({ from, to }));
  const chapterIds = decodedChapters.map(({ id }) => id);
  const gapKeys = decodedGaps.map(gapKey);
  return {
    chapters: decodedChapters,
    timers: timers.map(([key, name]): Timer => ({ key, name })),
    gaps: decodedGaps,
    teams: teams.map(([id, chapterMs, gapMs]) => ({
      id,
      chapters: byKey(chapterIds, chapterMs),
      gaps: byKey(gapKeys, gapMs),
    })),
  };
};

/** `[id, teamId, teamName, loggedInAt, lastSeenAt, active, bannable, holdsLock, ip, userAgent]` */
const DeviceWire = Schema.Tuple([
  Schema.String,
  Schema.Number,
  Schema.String,
  Time,
  Time,
  Schema.Boolean,
  Schema.Boolean,
  Schema.Boolean,
  NullableString,
  NullableString,
]);

/** `[id, teamId, teamName, bannedAt, ip, userAgent]` */
const BannedDeviceWire = Schema.Tuple([
  Schema.String,
  Schema.Number,
  Schema.String,
  Time,
  NullableString,
  NullableString,
]);

/** `[devices, bans]` */
export const DevicesWire = Schema.Tuple([Schema.Array(DeviceWire), Schema.Array(BannedDeviceWire)]);

export const devicesToWire = ({ devices, bans }: Devices): typeof DevicesWire.Type => [
  devices.map(
    (device) =>
      [
        device.id,
        device.teamId,
        device.teamName,
        toTime(device.loggedInAt),
        toTime(device.lastSeenAt),
        device.active,
        device.bannable,
        device.holdsLock,
        device.ip ?? null,
        device.userAgent ?? null,
      ] as const,
  ),
  bans.map(
    (ban) =>
      [
        ban.id,
        ban.teamId,
        ban.teamName,
        toTime(ban.bannedAt),
        ban.ip ?? null,
        ban.userAgent ?? null,
      ] as const,
  ),
];

export const devicesFromWire = ([devices, bans]: typeof DevicesWire.Type): Devices => ({
  devices: devices.map(
    ([
      id,
      teamId,
      teamName,
      loggedInAt,
      lastSeenAt,
      active,
      bannable,
      holdsLock,
      ip,
      userAgent,
    ]): Device => ({
      id,
      teamId,
      teamName,
      loggedInAt: fromTime(loggedInAt),
      lastSeenAt: fromTime(lastSeenAt),
      active,
      ...(ip === null ? {} : { ip }),
      ...(userAgent === null ? {} : { userAgent }),
      bannable,
      holdsLock,
    }),
  ),
  bans: bans.map(([id, teamId, teamName, bannedAt, ip, userAgent]): BannedDevice => ({
    id,
    teamId,
    teamName,
    bannedAt: fromTime(bannedAt),
    ...(ip === null ? {} : { ip }),
    ...(userAgent === null ? {} : { userAgent }),
  })),
});
