import { Link, Outlet, type LinkProps } from '@tanstack/react-router';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { FloatingBar } from '@/features/story/graph-toolbar';

import { phaseOf } from './game-control';
import { useOverview } from './queries';
import { Hint } from './tool-hint';

/** A subsection of an admin section: a tab under the admin bar. */
export interface SectionTab {
  readonly to: NonNullable<LinkProps['to']>;
  readonly label: string;
  /**
   * Why the tab's page does nothing now; it is open when missing. The tab still leads to the page,
   * which says so too: a phone shows no hint, and the page may be open already.
   */
  readonly closed?: string;
}

/** The subsections of „Mapa“; the first one opens with the section. */
export const STORY_TABS = [
  { to: '/admin/story', label: 'Živě' },
  { to: '/admin/story/test', label: 'Test' },
] as const satisfies readonly SectionTab[];

/**
 * How far the floating tabs of „Mapa“ reach into its page from the edge they float at, in screen
 * pixels: the top on a computer, the bottom on a phone.
 */
export const STORY_TABS_REACH = 56;

/** The subsections of „Hra“; the first one opens with the section. */
export const GAME_TABS = [
  { to: '/admin/game', label: 'Přehled' },
  { to: '/admin/game/devices', label: 'Připojená zařízení' },
] as const satisfies readonly SectionTab[];

/** How often „Mapa“ asks whether the game runs, which closes „Test“. */
const POLL_MS = 5_000;

/** Every subsection, for the page's title. */
export const SECTION_TABS: readonly SectionTab[] = [...STORY_TABS, ...GAME_TABS];

/** The tabs as buttons, the one open highlighted; a closed one is dimmed and says why on hover. */
const Tabs = ({
  tabs,
  size,
}: {
  readonly tabs: readonly SectionTab[];
  readonly size: 'xs' | 'sm';
}) =>
  tabs.map((tab, index) => {
    const link = (
      <Button key={tab.label} variant='ghost' size={size} className='shrink-0' asChild>
        <Link
          to={tab.to}
          // The first tab is the section's own address, which every other tab starts with.
          activeOptions={{ exact: index === 0, includeSearch: false }}
          activeProps={{ className: 'bg-accent text-foreground' }}
          {...(tab.closed === undefined
            ? {}
            : { inactiveProps: { className: 'text-muted-foreground/60' } })}
        >
          {tab.label}
        </Link>
      </Button>
    );
    return tab.closed === undefined ? (
      link
    ) : (
      <Hint key={tab.label} text={tab.closed}>
        {link}
      </Hint>
    );
  });

/**
 * The tabs of a section whose pages scroll, floating over them in the middle of the top, like the
 * bars over the graphs; they stay there as the page scrolls under them.
 */
const SectionLayout = ({ tabs }: { readonly tabs: readonly SectionTab[] }) => (
  <div className='h-full overflow-auto'>
    <div className='pointer-events-none sticky top-4 z-10 mt-4 flex justify-center px-4 print:hidden'>
      <FloatingBar role='navigation' aria-label='Podsekce' className='max-w-full overflow-x-auto'>
        <Tabs tabs={tabs} size='sm' />
      </FloatingBar>
    </div>
    <Outlet />
  </div>
);

/**
 * The tabs of a section whose pages are a graph over the whole page, floating over it like the
 * graph's other bars: in the middle of its top, clear of the bars in its corners, and at the
 * bottom on a phone, where the bars of the top take its whole width.
 */
const FloatingSectionLayout = ({ tabs }: { readonly tabs: readonly SectionTab[] }) => (
  <div className='relative h-full'>
    <Outlet />
    <FloatingBar
      role='navigation'
      aria-label='Podsekce'
      className='absolute bottom-4 left-1/2 z-10 -translate-x-1/2 md:top-4 md:bottom-auto'
    >
      <Tabs tabs={tabs} size='sm' />
    </FloatingBar>
  </div>
);

/** „Mapa“: the live graph, and the test run while the game does not run. */
export const StorySection = () => {
  // Asked again and again: the game may be started or paused from another device meanwhile.
  const game = useOverview(POLL_MS).data?.game;
  const running = game !== undefined && phaseOf(game) === 'running';
  const tabs = React.useMemo(
    () =>
      STORY_TABS.map((tab) =>
        running && tab.to === '/admin/story/test'
          ? { ...tab, closed: 'Test jde spustit, jen když hra neběží.' }
          : tab,
      ),
    [running],
  );
  return <FloatingSectionLayout tabs={tabs} />;
};

/** „Hra“: its control with the teams' times, and the devices logged in to the teams. */
export const GameSection = () => <SectionLayout tabs={GAME_TABS} />;
