import { describe, expect, it } from 'vitest';

import { MOVE_DEADLINE_MS, sendMove } from '@/features/player/moves';
import { MOVE_TIMEOUT_MS } from '@/lib/api';

const offline = { _tag: 'Offline', message: 'bez signálu' } as const;
const conflict = { _tag: 'RevisionConflict', message: 'už rozhodl' } as const;
const invalid = { _tag: 'InvalidMove', reason: 'wrong-location', message: 'jinde' } as const;

interface View {
  readonly revision: number;
}

const isView = (value: unknown): value is View =>
  typeof value === 'object' &&
  value !== null &&
  'revision' in value &&
  typeof value.revision === 'number';

/** Answers the tries in turn: a view resolves, anything else rejects. */
const answers = (...results: readonly unknown[]) => {
  let index = 0;
  const send = () => {
    const result = results[index];
    index += 1;
    return isView(result) ? Promise.resolve(result) : Promise.reject(result);
  };

  return Object.assign(send, { tries: () => index });
};

/** A clock that moves only when the move waits. */
const clock = () => {
  let time = 0;
  return {
    now: () => time,
    sleep: (ms: number) => {
      time += ms;
      return Promise.resolve();
    },
    pass: (ms: number) => {
      time += ms;
    },
  };
};

describe('sendMove', () => {
  it('returns the first answer', async () => {
    const send = answers({ revision: 4 });
    await expect(
      sendMove({ send, fetchState: () => Promise.resolve(null), expectedRevision: 3, ...clock() }),
    ).resolves.toEqual({ revision: 4 });
    expect(send.tries()).toBe(1);
  });

  it('sends the move again after a failure that may pass', async () => {
    const send = answers(offline, { revision: 4 });
    await expect(
      sendMove({ send, fetchState: () => Promise.resolve(null), expectedRevision: 3, ...clock() }),
    ).resolves.toEqual({ revision: 4 });
    expect(send.tries()).toBe(2);
  });

  it('gives up after three tries', async () => {
    const send = answers(offline, offline, offline, { revision: 4 });
    await expect(
      sendMove({ send, fetchState: () => Promise.resolve(null), expectedRevision: 3, ...clock() }),
    ).rejects.toBe(offline);
    expect(send.tries()).toBe(3);
  });

  it('does not send a refused move again', async () => {
    const send = answers(invalid, { revision: 4 });
    await expect(
      sendMove({ send, fetchState: () => Promise.resolve(null), expectedRevision: 3, ...clock() }),
    ).rejects.toBe(invalid);
    expect(send.tries()).toBe(1);
  });

  it('reports a conflict on the first try as it is', async () => {
    const send = answers(conflict);
    await expect(
      sendMove({
        send,
        fetchState: () => Promise.resolve({ revision: 4 }),
        expectedRevision: 3,
        ...clock(),
      }),
    ).rejects.toBe(conflict);
  });

  it('takes the team state as the result when a retry finds the move already made', async () => {
    const send = answers(offline, conflict);
    await expect(
      sendMove({
        send,
        fetchState: () => Promise.resolve({ revision: 4 }),
        expectedRevision: 3,
        ...clock(),
      }),
    ).resolves.toEqual({ revision: 4 });
  });

  it('reports the conflict when the team has not moved on', async () => {
    const send = answers(offline, conflict);
    await expect(
      sendMove({
        send,
        fetchState: () => Promise.resolve({ revision: 3 }),
        expectedRevision: 3,
        ...clock(),
      }),
    ).rejects.toBe(conflict);
  });

  it('stops trying once the deadline is near', async () => {
    const time = clock();
    const send = answers(offline, { revision: 4 });
    const slowSend = () => {
      time.pass(MOVE_DEADLINE_MS);
      return send();
    };

    await expect(
      sendMove({
        send: slowSend,
        fetchState: () => Promise.resolve(null),
        expectedRevision: 3,
        ...time,
      }),
    ).rejects.toBe(offline);
  });

  it('gives each try at most the time left before the deadline', async () => {
    const time = clock();
    const timeouts: number[] = [];
    const results = [offline, offline, { revision: 4 }];
    const send = (timeoutMs: number) => {
      timeouts.push(timeoutMs);
      const result = results[timeouts.length - 1];
      time.pass(MOVE_TIMEOUT_MS);
      return isView(result) ? Promise.resolve(result) : Promise.reject(result);
    };

    await expect(
      sendMove({ send, fetchState: () => Promise.resolve(null), expectedRevision: 3, ...time }),
    ).rejects.toBe(offline);
    expect(timeouts[0]).toBe(MOVE_TIMEOUT_MS);
    expect(timeouts).toHaveLength(2);
    expect((timeouts[1] ?? 0) + MOVE_TIMEOUT_MS).toBeLessThanOrEqual(MOVE_DEADLINE_MS);
  });
});
