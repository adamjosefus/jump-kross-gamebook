import type { Meta, StoryObj } from '@storybook/react-vite';

import type { Outcome, Sample } from './model';
import { TrackView } from './track-view';

/** A walk around a block: a square with a dead corner, the speed falling and rising again. */
const walk = (count: number): readonly Sample[] =>
  Array.from({ length: count }, (_, index) => {
    const side = Math.floor(index / 10) % 4;
    const step = (index % 10) / 10;
    const corners: readonly (readonly [number, number])[] = [
      [step, 0],
      [1, step],
      [1 - step, 1],
      [0, 1 - step],
    ];
    const [east, north] = corners[side] ?? [0, 0];
    const dead = side === 2 && step > 0.3 && step < 0.7;
    const mbps = 0.5 + 30 * Math.abs(Math.sin(index / 7));
    const outcome: Outcome = dead ? 'timeout' : 'ok';
    return {
      id: `sample-${index}`,
      sessionId: 'story',
      startedAt: new Date(Date.UTC(2026, 11, 1, 10, 0, index * 5)).toISOString(),
      position: {
        lat: 50.0755 + north * 0.0015,
        lon: 14.4378 + east * 0.0023,
        accuracyM: index % 13 === 0 ? 80 : 6,
        ageMs: 400,
      },
      outcome,
      ...(dead ? {} : { bytes: 262_144, durationMs: 1000, mbps }),
    };
  });

const meta = {
  title: 'Speedtest/TrackView',
  component: TrackView,
  decorators: [
    (Story) => (
      <div className='max-w-sm'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TrackView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: { samples: [] } };
export const FirstSteps: Story = { args: { samples: walk(3) } };
export const Block: Story = { args: { samples: walk(40) } };
