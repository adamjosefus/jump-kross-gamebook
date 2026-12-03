import { IconLoader2, IconLogout, IconMoon, IconPlayerPause, IconSun } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { TooltipProvider } from '@/components/ui/tooltip';
import { api, errorMessage, isApiError } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

import { adminKeys, useOverview } from './queries';
import { SECTION_TABS } from './section-layout';

/** The sections for running the game, on the left of the bar. */
const NAV = [
  { to: '/admin/story', label: 'Mapa' },
  { to: '/admin/game', label: 'Hra' },
] as const;

/** The tools for preparing the game, on the right of the bar. */
const TOOLS_NAV = [
  { to: '/admin/editor', label: 'Lokální editor' },
  { to: '/admin/qr-codes', label: 'QR kódy' },
] as const;

const ALL_NAV = [...NAV, ...TOOLS_NAV] as const;

/** The button has two states: without a choice it shows the system's mode, a click settles it. */
const THEME_NEXT = { light: 'dark', dark: 'light' } as const;
const THEME_ICON = { light: IconSun, dark: IconMoon } as const;
const THEME_LABEL = { light: 'Světlý režim', dark: 'Tmavý režim' } as const;

/** The app's name, last in every page title. */
const APP_NAME = 'Gamebook';

/**
 * Sets the browser tab's title to `Živě | Gamebook` and the like while the page is shown; leaving the
 * admin restores the plain app name.
 */
const usePageTitle = (page: string | undefined) => {
  React.useEffect(() => {
    document.title = page === undefined ? APP_NAME : `${page} | ${APP_NAME}`;
    return () => {
      document.title = APP_NAME;
    };
  }, [page]);
};

/**
 * Above the admin bar on every page while the game is paused, since nobody plays until it goes on;
 * on the page Hra itself without the link there. Muted amber that reads in both color modes.
 */
const PausedBar = ({ pathname }: { readonly pathname: string }) => {
  const overview = useOverview();
  const game = overview.data?.game;
  if (game?.startedAt === undefined || !game.closed) {
    return null;
  }

  return (
    <div
      role='status'
      className='flex items-center gap-2 border-b border-amber-200 bg-amber-100 px-4 py-1.5 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-100 print:hidden'
    >
      <IconPlayerPause className='size-4 shrink-0' />
      Hra je pozastavená, týmy na cestě teď nemohou hrát.
      {pathname !== '/admin/game' && (
        <Link
          to='/admin/game'
          className='font-medium underline underline-offset-2 hover:text-amber-800 dark:hover:text-amber-50'
        >
          Pokračovat na stránce Hra
        </Link>
      )}
    </div>
  );
};

/**
 * Creator area: everything below it requires the admin cookie.
 *
 * Only the admin has tooltips; providing them here keeps Radix's tooltip and its positioning out
 * of what phones download for the game.
 */
export const AdminLayout = () => (
  <TooltipProvider>
    <AdminPages />
  </TooltipProvider>
);

const AdminPages = () => {
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { resolved, setPreference } = useTheme();
  const ThemeIcon = THEME_ICON[resolved];

  const me = useQuery({
    queryKey: adminKeys.me,
    queryFn: ({ signal }) =>
      api((client) => client.admin.me(), { signal }).then(
        () => true,
        (error: unknown) => {
          if (isApiError(error, 'Unauthorized')) {
            return false;
          }

          throw error;
        },
      ),
  });
  const logout = useMutation({
    mutationFn: () => api((client) => client.admin.logout()),
    onSettled: () => queryClient.clear(),
  });

  // The page's name from the bar or the section's tab, so the browser's tab and the highlighted
  // button always say the same.
  const within = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  const page =
    SECTION_TABS.find((tab) => pathname.replace(/\/$/, '') === tab.to) ??
    ALL_NAV.find((item) => within(item.to));
  usePageTitle(me.data === false ? 'Přihlášení' : page?.label);

  if (me.isPending) {
    return (
      <div className='flex min-h-dvh items-center justify-center'>
        <IconLoader2 className='size-6 animate-spin' />
      </div>
    );
  }

  if (me.data !== true) {
    return <AdminLogin />;
  }

  return (
    // When printed (the QR codes), the page grows with its content and the bar is left out. The
    // small text of the admin gets more room between its letters (see `index.css`).
    <div className='flex h-dvh flex-col [--text-xs--letter-spacing:0.025em] print:h-auto'>
      <PausedBar pathname={pathname} />
      {/*
        On a phone the pages get a row of their own under the name and the two buttons; when they
        do not fit even there, the row scrolls sideways instead of widening the whole page.
      */}
      <header className='flex flex-wrap items-center gap-1 border-b px-2 py-1 md:flex-nowrap md:px-4 md:py-2 print:hidden'>
        <span className='mr-auto px-2 font-semibold md:mr-4 md:px-0'>Gamebook</span>
        {/* The game's sections on the left, the tools for preparing it pushed to the right. */}
        <nav className='order-last flex w-full [scrollbar-width:none] gap-1 overflow-x-auto pb-1 md:order-none md:flex-1 md:overflow-visible md:pb-0'>
          {ALL_NAV.map((item) => (
            <Button
              key={item.to}
              variant='ghost'
              size='sm'
              className={cn('shrink-0', item.to === TOOLS_NAV[0].to && 'ml-auto')}
              asChild
            >
              <Link to={item.to} activeProps={{ className: 'bg-accent' }}>
                {item.label}
              </Link>
            </Button>
          ))}
        </nav>
        <Button
          variant='ghost'
          size='sm'
          onClick={() => setPreference(THEME_NEXT[resolved])}
          aria-label={`Vzhled: ${THEME_LABEL[resolved]}, přepnout`}
        >
          <ThemeIcon /> <span className='hidden md:inline'>{THEME_LABEL[resolved]}</span>
        </Button>
        <Separator orientation='vertical' className='mx-1 h-5 self-center!' />
        <Button variant='ghost' size='sm' onClick={() => logout.mutate()} aria-label='Odhlásit se'>
          <span className='hidden md:inline'>Odhlásit se</span> <IconLogout />
        </Button>
      </header>
      <div className='min-h-0 flex-1 overflow-auto print:overflow-visible'>
        <Outlet />
      </div>
    </div>
  );
};

const AdminLogin = () => {
  const queryClient = useQueryClient();
  const [password, setPassword] = React.useState('');
  const login = useMutation({
    mutationFn: () => api((client) => client.admin.login({ payload: { password } })),
    onSuccess: () => queryClient.setQueryData(adminKeys.me, true),
  });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    login.mutate();
  };

  return (
    <div className='flex min-h-dvh items-center justify-center p-4'>
      <Card className='w-full max-w-sm'>
        <CardHeader>
          <CardTitle>Část pro tvůrce</CardTitle>
          <CardDescription>Zadejte heslo organizátorů.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className='flex flex-col gap-3'>
            <Input
              type='password'
              autoFocus
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder='Heslo'
            />
            {login.isError && (
              <p className='text-sm text-destructive'>{errorMessage(login.error)}</p>
            )}
            <Button type='submit' disabled={login.isPending || password === ''}>
              {login.isPending && <IconLoader2 className='animate-spin' />} Přihlásit
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};
