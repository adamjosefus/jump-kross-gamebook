import type { Meta, StoryObj } from '@storybook/react-vite';

import { walk } from './story-samples';
import { TrackView } from './track-view';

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
