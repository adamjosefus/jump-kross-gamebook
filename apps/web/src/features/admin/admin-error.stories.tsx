import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { AdminCrashed, AdminNotFound } from './admin-error';

/** What an organizer sees when an admin page crashes or the address leads nowhere. */
const meta = {
  title: 'Admin/Errors',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;

/** An admin page crashed; the error's text is folded away for the developers. */
export const Crashed: StoryObj<typeof AdminCrashed> = {
  render: (args) => <AdminCrashed {...args} />,
  args: {
    error: new TypeError("Cannot read properties of undefined (reading 'teams')"),
    onReload: fn(),
    onHome: fn(),
  },
};

/** An old bookmark or a typo in an admin address. */
export const NotFound: StoryObj<typeof AdminNotFound> = {
  render: (args) => <AdminNotFound {...args} />,
  args: { pathname: '/admin/vysledky', onHome: fn() },
};

/** The dashboard itself crashed: „Na přehled“ would lead back here, so only reloading is offered. */
export const DashboardCrashed: StoryObj<typeof AdminCrashed> = {
  render: (args) => <AdminCrashed {...args} />,
  args: {
    error: new TypeError("Cannot read properties of undefined (reading 'teams')"),
    onReload: fn(),
  },
};
