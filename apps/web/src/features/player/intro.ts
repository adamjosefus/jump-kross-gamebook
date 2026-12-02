import type { PlayerIntro, PlayerView } from '@gamebook/api';
import { queryOptions } from '@tanstack/react-query';

import { api } from '@/lib/api';

/** The query of the story's intro, shared by the player's screen and the admin's test run. */
export const INTRO_KEY = ['player', 'intro'] as const;

/** The story's intro; it changes only with a deploy, so it is never stale on its own. */
export const introQuery = queryOptions({
  queryKey: INTRO_KEY,
  queryFn: ({ signal }) => api((client) => client.player.intro(), { signal }),
  staleTime: Infinity,
});

/**
 * The intro as a node of the story, shown like any other: its segments and after them the login
 * scan, with no choices and no clock.
 */
export const introNode = ({
  started: _started,
  closed: _closed,
  ...content
}: PlayerIntro): NonNullable<PlayerView['node']> => ({
  ...content,
  id: 'intro',
  type: 'passage',
  choices: [],
  scan: true,
  timeStops: false,
});
