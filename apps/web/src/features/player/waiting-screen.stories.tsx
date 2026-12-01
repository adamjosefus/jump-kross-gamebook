import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';

import {
  CLOSED_TEXT,
  lockedText,
  type NextCheck,
  NOT_STARTED_TEXT,
  WaitingScreen,
} from './waiting-screen';

/** How long the story waits between two pretend checks of the server, as a phone that plays. */
const STORY_POLL_MS = 30_000;

/** The same for a locked phone, which asks once a minute. */
const LOCKED_POLL_MS = 60_000;

/** The waiting screen with a pretend poll that starts over every `pollMs`, a third of it gone. */
const Polling = ({
  pollMs = STORY_POLL_MS,
  ...props
}: React.ComponentProps<typeof WaitingScreen> & { readonly pollMs?: number }) => {
  const [check, setCheck] = React.useState<NextCheck>(() => {
    const now = Date.now();
    return { from: now - pollMs / 3, at: now + (pollMs * 2) / 3 };
  });
  React.useEffect(() => {
    const timer = setTimeout(() => {
      const now = Date.now();
      setCheck({ from: now, at: now + pollMs });
    }, check.at - Date.now());
    return () => clearTimeout(timer);
  }, [check, pollMs]);
  return <WaitingScreen {...props} nextCheck={check} />;
};

/** The screen of a phone that cannot log in yet; it moves on by itself once the game opens. */
const meta = {
  title: 'Player/WaitingScreen',
  component: WaitingScreen,
  parameters: { layout: 'fullscreen' },
  args: { message: NOT_STARTED_TEXT, corner: '26-11-07-345530d' },
} satisfies Meta<typeof WaitingScreen>;

export default meta;

/** Before the organizers start the game: the first thing a phone shows. */
export const NotStarted: StoryObj<typeof meta> = {};

/** The organizers closed the game for a while. */
export const Closed: StoryObj<typeof meta> = { args: { message: CLOSED_TEXT } };

/** The pie after the dots fills up until the phone asks the server again, then drains. */
export const WithNextCheck: StoryObj<typeof meta> = {
  args: { message: CLOSED_TEXT },
  render: (args) => <Polling {...args} />,
};

/** The team plays on another phone; this one checks once a minute whether it can take over. */
export const Locked: StoryObj<typeof meta> = {
  args: { message: lockedText('Klan III'), countdown: true },
  render: (args) => <Polling {...args} pollMs={LOCKED_POLL_MS} />,
};
