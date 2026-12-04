import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  type ErrorComponentProps,
  Navigate,
  Outlet,
  useRouter,
  useRouterState,
} from '@tanstack/react-router';
import * as React from 'react';

import { AdminCrashed, AdminNotFound } from '@/features/admin/admin-error';
import { PlayerCrashed, PlayerNotFound } from '@/features/player/player-error';
import { PlayerPage } from '@/features/player/player-page';

const reload = () => window.location.reload();

const usePathname = () => useRouterState({ select: (state) => state.location.pathname });

/** An address nobody knows outside the admin: the player's screen with the way into the game. */
const RootNotFound = () => {
  const router = useRouter();
  return <PlayerNotFound onHome={() => void router.navigate({ to: '/' })} />;
};

/** An unknown admin address, shown under the admin bar, so the organizer can go on from there. */
const AdminRouteNotFound = () => {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <AdminNotFound
      pathname={pathname}
      onHome={() => void router.navigate({ to: '/admin/story' })}
    />
  );
};

/**
 * A crash of the page. The player gets one sentence in their language and the one way out that
 * always works; the admin also gets the error itself to pass on. A crashed admin page stays under
 * the admin bar, a crash of the admin itself takes the whole page. „Na mapu“ is left out on the
 * live graph, where it would lead back to the same crash.
 */
const Crashed = ({ error }: ErrorComponentProps) => {
  const router = useRouter();
  const pathname = usePathname();
  React.useEffect(() => {
    console.error(error);
  }, [error]);
  const onLiveGraph = pathname === '/admin/story' || pathname === '/admin/story/';
  return pathname === '/admin' || pathname.startsWith('/admin/') ? (
    <AdminCrashed
      error={error}
      onReload={reload}
      onHome={onLiveGraph ? undefined : () => void router.navigate({ to: '/admin/story' })}
    />
  ) : (
    <PlayerCrashed onReload={reload} />
  );
};

const root = createRootRoute({ component: Outlet, notFoundComponent: RootNotFound });

const index = (value: unknown) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : undefined;
};

/** Where the player is within the team's revision, so a reload opens the same segment. */
export interface PlayerSearch {
  readonly revision?: number;
  readonly segment?: number;
}

const player = createRoute({
  getParentRoute: () => root,
  path: '/',
  component: PlayerPage,
  validateSearch: (search): PlayerSearch => {
    const revision = index(search['revision']);
    const segment = index(search['segment']);
    return {
      ...(revision === undefined ? {} : { revision }),
      ...(segment === undefined ? {} : { segment }),
    };
  },
});

// The creator area (story graph, game setup, QR printing) is loaded on demand, so phones only download the
// player part.
const admin = createRoute({
  getParentRoute: () => root,
  path: '/admin',
  component: lazyRouteComponent(() => import('@/features/admin/admin-layout'), 'AdminLayout'),
  notFoundComponent: AdminRouteNotFound,
});
const adminIndex = createRoute({
  getParentRoute: () => admin,
  path: '/',
  component: () => <Navigate to='/admin/story' />,
});
/** „Mapa“: the live graph and the test run, as tabs. */
const story = createRoute({
  getParentRoute: () => admin,
  path: '/story',
  component: lazyRouteComponent(() => import('@/features/admin/section-layout'), 'StorySection'),
});
/** The test run's moves and segment, so a reload replays the same path. */
export interface PlaytestSearch {
  readonly path?: string;
  readonly segment?: number;
  /** The log opened as a subpage on a phone. */
  readonly panel?: 'log';
}

const validatePlaytest = (search: Readonly<Record<string, unknown>>): PlaytestSearch => {
  const path = typeof search['path'] === 'string' ? search['path'] : undefined;
  const segment = index(search['segment']);
  return {
    ...(path === undefined || path === '' ? {} : { path }),
    ...(segment === undefined ? {} : { segment }),
    ...(search['panel'] === 'log' ? { panel: 'log' } : {}),
  };
};

const playtest = createRoute({
  getParentRoute: () => story,
  path: '/test',
  validateSearch: validatePlaytest,
  component: lazyRouteComponent(() => import('@/features/admin/playtest-page'), 'PlaytestPage'),
});
/** „Hra“: its control and the devices, as tabs. */
const game = createRoute({
  getParentRoute: () => admin,
  path: '/game',
  component: lazyRouteComponent(() => import('@/features/admin/section-layout'), 'GameSection'),
});
const gameControl = createRoute({
  getParentRoute: () => game,
  path: '/',
  component: lazyRouteComponent(() => import('@/features/admin/game-page'), 'GamePage'),
});
/** The live view's panel opened as a subpage on a phone. */
export interface DashboardSearch {
  readonly panel?: 'teams' | 'log';
}

const validateDashboard = (search: Readonly<Record<string, unknown>>): DashboardSearch =>
  search['panel'] === 'teams' || search['panel'] === 'log' ? { panel: search['panel'] } : {};

const dashboard = createRoute({
  getParentRoute: () => story,
  path: '/',
  validateSearch: validateDashboard,
  component: lazyRouteComponent(() => import('@/features/admin/dashboard-page'), 'DashboardPage'),
});
const devices = createRoute({
  getParentRoute: () => game,
  path: '/devices',
  component: lazyRouteComponent(() => import('@/features/admin/devices-page'), 'DevicesPage'),
});

/*
 * The pages' former addresses, from before „Živě“ and „Test“ went under „Mapa“, „Připojená zařízení“
 * under „Hra“ and „Časy“ onto its control: bookmarks and open tabs still land on them.
 */
const oldDashboard = createRoute({
  getParentRoute: () => admin,
  path: '/dashboard',
  validateSearch: validateDashboard,
  component: () => <Navigate to='/admin/story' search={oldDashboard.useSearch()} replace />,
});
const oldPlaytest = createRoute({
  getParentRoute: () => admin,
  path: '/playtest',
  validateSearch: validatePlaytest,
  component: () => <Navigate to='/admin/story/test' search={oldPlaytest.useSearch()} replace />,
});
const oldTimes = createRoute({
  getParentRoute: () => admin,
  path: '/times',
  // To the times card on „Přehled“: its TIMES_ANCHOR, written out so the router does not load the
  // admin's code for it.
  component: () => <Navigate to='/admin/game' hash='casy' replace />,
});
const oldDevices = createRoute({
  getParentRoute: () => admin,
  path: '/devices',
  component: () => <Navigate to='/admin/game/devices' replace />,
});
/** The story editor, which writes its draft into a file on the author's disk. */
const editor = createRoute({
  getParentRoute: () => admin,
  path: '/editor',
  component: lazyRouteComponent(() => import('@/features/editor/editor-page'), 'EditorPage'),
});
const print = createRoute({
  getParentRoute: () => admin,
  path: '/qr-codes',
  component: lazyRouteComponent(() => import('@/features/admin/print-page'), 'PrintPage'),
});

/**
 * The mobile internet speed test: public, no login, and like the rest of the site not indexed
 * (robots.txt, the meta tag in index.html and X-Robots-Tag). Loaded on demand.
 */
const speedtest = createRoute({
  getParentRoute: () => root,
  path: '/speedtest',
  component: lazyRouteComponent(
    () => import('@/features/speedtest/speedtest-page'),
    'SpeedtestPage',
  ),
});

export const router = createRouter({
  routeTree: root.addChildren([
    player,
    speedtest,
    admin.addChildren([
      adminIndex,
      story.addChildren([dashboard, playtest]),
      game.addChildren([gameControl, devices]),
      editor,
      print,
      oldDashboard,
      oldPlaytest,
      oldTimes,
      oldDevices,
    ]),
  ]),
  defaultErrorComponent: Crashed,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
