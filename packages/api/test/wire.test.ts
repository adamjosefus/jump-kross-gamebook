import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';

import type { Devices, Overview, PlayerIntro, PlayerView, TimeBreakdown } from '../src/api.ts';
import {
  DevicesWire,
  devicesFromWire,
  devicesToWire,
  OverviewWire,
  overviewFromWire,
  overviewToWire,
  PlayerIntroWire,
  playerIntroFromWire,
  playerIntroToWire,
  PlayerViewWire,
  playerViewFromWire,
  playerViewToWire,
  TimeBreakdownWire,
  timeBreakdownFromWire,
  timeBreakdownToWire,
} from '../src/wire.ts';

/** Sends the value over the wire as JSON and reads it back, the wire schema checked on the way. */
const roundTrip = <A, I, T>(
  wire: Schema.Codec<A, I>,
  toWire: (value: T) => A,
  fromWire: (value: A) => T,
  value: T,
) => {
  const json = JSON.stringify(toWire(value));
  return { json, value: fromWire(Schema.decodeUnknownSync(wire)(JSON.parse(json))) };
};

const messages = {
  loggedIn: 'Jste tým Vlci',
  sameTeam: 'Už hrajete za tým Vlci.',
  switchTitle: 'Přepnout?',
  switchText: 'Opravdu?',
  switchConfirm: 'Přepnout',
  switchCancel: 'Zůstat',
};

describe('wire', () => {
  it('sends the player view as arrays and reads it back whole', () => {
    const full: PlayerView = {
      team: { id: 1, name: 'Vlci' },
      revision: 3,
      status: 'playing',
      loginMessages: messages,
      node: {
        id: 'A2',
        type: 'passage',
        segments: [
          { theme: 'intro', svg: '<svg/>', content: 'Text', next: 'Dál' },
          { theme: 'description', content: 'Jen text' },
          { theme: 'default', content: 'Bez obrázku', next: 'Dál' },
        ],
        choices: [{ index: 1, label: 'Bojovat' }],
        scan: false,
        scanText: 'Naskenujte kód.',
        timeStops: true,
      },
    };
    const { json, value } = roundTrip(PlayerViewWire, playerViewToWire, playerViewFromWire, full);
    expect(value).toEqual(full);
    expect(json.startsWith('[3,0,[1,"Vlci"]')).toBe(true);
    // A missing value is null in its place.
    expect(json).toContain('[5,"Jen text",null,null]');
    expect(json).toContain('[0,"Bez obrázku",null,"Dál"]');
    // Far smaller than the objects with their keys.
    expect(json.length).toBeLessThan(JSON.stringify(full).length * 0.75);

    const { node: _node, ...rest } = full;
    const locked: PlayerView = { ...rest, status: 'locked' };
    expect(roundTrip(PlayerViewWire, playerViewToWire, playerViewFromWire, locked).value).toEqual(
      locked,
    );
  });

  it('sends the intro as arrays', () => {
    const intro: PlayerIntro = {
      started: true,
      closed: false,
      segments: [{ theme: 'intro', content: 'Hra' }],
      scanTitle: 'Představte se',
    };
    const { json, value } = roundTrip(
      PlayerIntroWire,
      playerIntroToWire,
      playerIntroFromWire,
      intro,
    );
    expect(value).toEqual(intro);
    expect(json).toBe('[true,false,[[1,"Hra",null,null]],"Představte se",null]');
  });

  it('sends the overview with times as epoch milliseconds', () => {
    const overview: Overview = {
      game: { startedAt: '2027-05-01T08:00:00.000Z', closed: false },
      teams: [
        {
          id: 1,
          name: 'Vlci',
          node: 'A2',
          nodeExists: true,
          state: { gold: 80, hat: 'green', brave: true },
          revision: 2,
          finished: false,
          updatedAt: '2027-05-01T08:10:00.000Z',
          devices: 1,
          startedAt: '2027-05-01T08:01:00.000Z',
          playtimeMs: 540_000,
          resultMs: 500_000,
          phase: { counts: true, since: '2027-05-01T08:05:00.000Z', ms: 300_000 },
        },
        {
          id: 2,
          name: 'Lišky',
          nodeExists: true,
          state: {},
          revision: 0,
          finished: false,
          devices: 0,
        },
      ],
      codes: [{ id: 32, name: 'Studna' }],
      chapters: [{ id: 'home', name: 'Doma', counts: false, timer: 'home' }],
      log: [
        {
          teamId: 1,
          at: '2027-05-01T08:10:00.000Z',
          action: 'choice:1',
          fromNode: 'A1',
          toNode: 'A2',
          state: { gold: 80 },
        },
        { teamId: 1, at: '2027-05-01T08:12:00.000Z', action: 'reset-time', state: {} },
      ],
      visits: { A1: 2, A2: 1 },
    };
    const { json, value } = roundTrip(OverviewWire, overviewToWire, overviewFromWire, overview);
    expect(value).toEqual(overview);
    expect(json).toContain(String(Date.parse('2027-05-01T08:00:00.000Z')));
    expect(json).toContain('[2,"Lišky",null,true,{},0,false,0,null,null,null,null,null,null]');
  });

  it('sends the times aligned with the chapters and gaps', () => {
    const breakdown: TimeBreakdown = {
      chapters: [
        { id: 'home', name: 'Doma', counts: false, timer: 'home' },
        { id: 'shop', name: 'Nákup', counts: true, timer: 'shop' },
      ],
      timers: [
        { key: 'home', name: 'Doma' },
        { key: 'shop', name: 'Nákup' },
      ],
      gaps: [
        { from: 'home', to: 'shop' },
        { from: 'shop', to: '' },
      ],
      teams: [
        { id: 1, chapters: { home: 1000, shop: 2000 }, gaps: { 'home>shop': 300 } },
        { id: 2, chapters: {}, gaps: {} },
      ],
    };
    const { json, value } = roundTrip(
      TimeBreakdownWire,
      timeBreakdownToWire,
      timeBreakdownFromWire,
      breakdown,
    );
    expect(value).toEqual(breakdown);
    expect(json).toContain('[1,[1000,2000],[300,null]]');
    expect(json).toContain('[2,[null,null],[null,null]]');
  });

  it('sends the devices and bans as arrays', () => {
    const devices: Devices = {
      devices: [
        {
          id: 'abc123',
          teamId: 1,
          teamName: 'Vlci',
          loggedInAt: '2027-05-01T08:00:00.000Z',
          lastSeenAt: '2027-05-01T08:05:00.000Z',
          active: true,
          userAgent: 'Mozilla/5.0 (iPhone)',
          bannable: true,
          holdsLock: true,
        },
        {
          id: 'def456',
          teamId: 1,
          teamName: 'Vlci',
          loggedInAt: '2027-05-01T08:00:00.000Z',
          lastSeenAt: '2027-05-01T08:01:00.000Z',
          active: false,
          ip: '203.0.113.7',
          bannable: false,
          holdsLock: false,
        },
      ],
      bans: [
        {
          id: 'fff000',
          teamId: 2,
          teamName: 'Lišky',
          bannedAt: '2027-05-01T08:03:00.000Z',
          ip: '198.51.100.4',
        },
      ],
    };
    const { value } = roundTrip(DevicesWire, devicesToWire, devicesFromWire, devices);
    expect(value).toEqual(devices);
  });
});
