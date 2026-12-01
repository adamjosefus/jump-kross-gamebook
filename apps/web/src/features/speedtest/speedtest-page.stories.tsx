import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';
import { fn } from 'storybook/test';

import type { State } from './controller';
import type { Sample, Session } from './model';
import { type SpeedtestActions, SpeedtestView } from './speedtest-page';
import { walk } from './story-samples';

const session: Session = { id: 'story', startedAt: '2026-12-01T10:00:00.000Z', status: 'running' };

const base: State = {
  phase: 'intro',
  session: undefined,
  samples: [],
  fix: undefined,
  measuring: false,
  locationError: undefined,
  storageFailed: false,
};

const fixOf = (samples: readonly Sample[]) => {
  const position = samples.at(-1)?.position;
  return position === null || position === undefined
    ? undefined
    : { lat: position.lat, lon: position.lon, accuracyM: position.accuracyM, at: Date.now() };
};

const meta = {
  title: 'Speedtest/Page',
  component: SpeedtestView,
  // A phone-sized frame; the running view is `fixed`, so the transform keeps it inside.
  decorators: [
    (Story) => (
      <div className='-m-8 flex min-h-screen justify-center bg-muted p-4'>
        <div className='relative flex h-[780px] w-[375px] transform-[translateZ(0)] flex-col overflow-y-auto rounded-[2rem] bg-background p-4 shadow-xl ring-1 ring-foreground/10'>
          <Story />
        </div>
      </div>
    ),
  ],
  argTypes: { headingDeg: { control: { type: 'range', min: 0, max: 359, step: 1 } } },
  args: {
    state: base,
    actions: { start: fn(), resume: fn(), stop: fn(), reset: fn(), cancel: fn() },
    wifi: false,
    screenKeptOn: true,
  },
} satisfies Meta<typeof SpeedtestView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Loading: Story = { args: { state: { ...base, phase: 'loading' } } };
export const Intro: Story = {};
export const IntroOnWifi: Story = { args: { wifi: true } };
export const IntroLocationDenied: Story = { args: { state: { ...base, locationError: 'denied' } } };
export const Resume: Story = {
  args: { state: { ...base, phase: 'resume', session, samples: walk(18) } },
};
export const Starting: Story = { args: { state: { ...base, phase: 'starting', session } } };
export const RunningFirstSample: Story = {
  args: { state: { ...base, phase: 'running', session, measuring: true } },
};
export const Running: Story = {
  args: {
    state: { ...base, phase: 'running', session, samples: walk(24), fix: fixOf(walk(24)) },
  },
};
export const RunningDeadSpot: Story = {
  args: {
    state: { ...base, phase: 'running', session, samples: walk(29), fix: fixOf(walk(29)) },
  },
};
/** The fix jumps 150 m away for three samples (a lost GPS); the line breaks there. */
const jumped = walk(30).map((sample, index) =>
  index >= 14 && index < 17 && sample.position !== null
    ? { ...sample, position: { ...sample.position, lat: sample.position.lat + 0.00135 } }
    : sample,
);
export const RunningGpsJump: Story = {
  args: { state: { ...base, phase: 'running', session, samples: jumped, fix: fixOf(jumped) } },
};
export const RunningTurned: Story = { args: { ...Running.args, headingDeg: 60 } };
export const RunningScreenMaySleep: Story = {
  args: { ...Running.args, screenKeptOn: false },
};
export const RunningStorageFailed: Story = {
  args: { state: { ...(Running.args?.state ?? base), storageFailed: true } },
};
export const Stopped: Story = {
  args: {
    state: {
      ...base,
      phase: 'stopped',
      session: { ...session, status: 'stopped', stoppedBy: 'user' },
      samples: walk(40),
    },
  },
};
export const StoppedByTimeLimit: Story = {
  args: {
    state: {
      ...base,
      phase: 'stopped',
      session: { ...session, status: 'stopped', stoppedBy: 'time-limit' },
      samples: walk(40),
    },
  },
};

/** The whole flow with a fake measurement: a new sample every second along the block. */
const Simulation = ({
  wifi,
  headingDeg,
}: {
  readonly wifi: boolean;
  readonly headingDeg: number | undefined;
}) => {
  const [state, setState] = React.useState<State>(base);
  const all = React.useMemo(() => walk(120), []);

  React.useEffect(() => {
    if (state.phase !== 'running') {
      return undefined;
    }

    const timer = window.setInterval(() => {
      setState((current) => {
        if (current.measuring) {
          // Stamped now, so the line draws over the real time between the samples.
          const next = all[current.samples.length];
          const samples =
            next === undefined
              ? current.samples
              : [...current.samples, { ...next, startedAt: new Date().toISOString() }];
          return { ...current, measuring: false, samples, fix: fixOf(samples) };
        }

        return { ...current, measuring: true };
      });
    }, 500);
    return () => window.clearInterval(timer);
  }, [state.phase, all]);

  const actions: SpeedtestActions = {
    start: () => {
      setState({ ...base, phase: 'starting', session });
      window.setTimeout(() => setState((current) => ({ ...current, phase: 'running' })), 1200);
    },
    resume: () => setState((current) => ({ ...current, phase: 'running' })),
    stop: () =>
      setState((current) => ({
        ...current,
        phase: 'stopped',
        measuring: false,
        fix: undefined,
        session: { ...session, status: 'stopped' },
      })),
    reset: () => setState(base),
    cancel: () => setState(base),
  };

  return (
    <SpeedtestView
      state={state}
      actions={actions}
      wifi={wifi}
      screenKeptOn
      headingDeg={headingDeg}
    />
  );
};

export const Simulated: Story = {
  render: (args) => <Simulation wifi={args.wifi} headingDeg={args.headingDeg} />,
};
