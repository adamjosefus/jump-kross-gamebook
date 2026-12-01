import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { PlayerCrashed, PlayerNotFound } from './player-error';

/** What a player sees when the page crashes or the address leads nowhere. */
const meta = {
  title: 'Player/Errors',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;

/** The page crashed; reloading is the one way out that always works. */
export const Crashed: StoryObj<typeof PlayerCrashed> = {
  render: (args) => <PlayerCrashed {...args} />,
  args: { onReload: fn() },
};

/** A mistyped or old link; the button leads into the game. */
export const NotFound: StoryObj<typeof PlayerNotFound> = {
  render: (args) => <PlayerNotFound {...args} />,
  args: { onHome: fn() },
};
