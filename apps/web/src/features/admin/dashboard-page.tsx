import type { QrCode, TeamStatus } from '@gamebook/api';
import { graphProblems, type Value } from '@gamebook/core';
import {
  IconAlertTriangle,
  IconChevronsRight,
  IconHistory,
  IconLoader2,
  IconPencil,
  IconPin,
  IconPinnedOff,
  IconUsers,
} from '@tabler/icons-react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FloatingBar, GraphToolbar } from '@/features/story/graph-toolbar';
import { useGraphView } from '@/features/story/graph-view';
import { GraphViewPickers, StoryGraph } from '@/features/story/story-graph';
import { TeamAvatar } from '@/features/teams/team-avatar';
import { errorMessage } from '@/lib/api';
import { jsonCodec, useStoredState } from '@/lib/stored-state';
import { useNow } from '@/lib/use-now';

import { formatTime, timeAgo } from './format';
import { MoveDialog } from './move-dialog';
import { useOverview, useStoryGraph } from './queries';
import type { Clock } from './results';
import { STORY_TABS_REACH } from './section-layout';
import { StaleNotice } from './stale-notice';
import { Subpage, useNarrow, useSubpageBack } from './subpage';
import { CopyResults, TeamSortControl, TeamTimes } from './team-list';
import { DEFAULT_TEAM_SORT, readTeamSort, sortTeams } from './team-sort';

const POLL_MS = 5_000;

const formatState = (state: Readonly<Record<string, Value>>) =>
  Object.entries(state)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join(', ');

const ACTION_LABELS: Readonly<Record<string, string>> = {
  start: 'start',
  reset: 'reset',
  'reset-time': 'vynulování času',
  admin: 'zásah organizátora',
} as const;
/** An action of the log in words; a scan names its code. */
const actionLabel = (action: string, codes: readonly QrCode[]) => {
  const label = ACTION_LABELS[action];
  if (label !== undefined) {
    return label;
  }

  if (action.startsWith('choice:')) {
    return 'volba';
  }

  if (!action.startsWith('scan:')) {
    return action;
  }

  const id = action.slice(5);
  const code = codes.find((qrCode) => String(qrCode.id) === id);
  return code === undefined ? `sken kódu ${id}` : `sken: ${code.name} (kód ${id})`;
};

type Panel = 'teams' | 'log';

const PANELS_KEY = 'dashboard-panels';

interface PanelState {
  readonly open: boolean;
  readonly pinned: boolean;
}

type PanelStates = Readonly<Record<Panel, PanelState>>;

const CLOSED: PanelState = { open: false, pinned: false };

const readPanel = (stored: unknown): PanelState =>
  typeof stored === 'object' && stored !== null && 'open' in stored && 'pinned' in stored
    ? { open: stored.open === true, pinned: stored.pinned === true }
    : CLOSED;

/**
 * How high the bars over the top of the graph reach at least, in screen pixels, with their margin:
 * one row of buttons.
 */
const TOP_BARS = 72;

/** How far a bar over the top is from the page's edge, and the graph's cards from the bar. */
const BAR_MARGIN = 16;

/**
 * A ref for an element and its height in screen pixels as it changes, such as a bar whose text
 * wraps; 0 while the element is not there.
 */
const useHeight = () => {
  const [height, setHeight] = React.useState(0);
  const ref = React.useCallback((element: HTMLElement | null) => {
    if (element === null) {
      return undefined;
    }

    const observer = new ResizeObserver(() => {
      setHeight(element.offsetHeight);
    });
    observer.observe(element);
    setHeight(element.offsetHeight);
    return () => {
      observer.disconnect();
      setHeight(0);
    };
  }, []);
  return [ref, height] as const;
};

/** Without anything remembered, the graph is alone on the page. */
const NO_PANELS: PanelStates = { teams: CLOSED, log: CLOSED };

/** Which floating panels are open and pinned; remembered per browser. */
const PANELS_CODEC = jsonCodec<PanelStates>((stored) =>
  typeof stored === 'object' && stored !== null && 'teams' in stored && 'log' in stored
    ? { teams: readPanel(stored.teams), log: readPanel(stored.log) }
    : NO_PANELS,
);

const TEAM_SORT_KEY = 'dashboard-team-sort';

/** How the list of teams is ordered; remembered per browser. */
const TEAM_SORT_CODEC = jsonCodec(readTeamSort);

/** A panel on the right of the graph, or the button that opens it when it is closed. */
const FloatingPanel = ({
  title,
  label,
  icon,
  state,
  onChange,
  children,
}: {
  readonly title: string;
  /** The button's text next to the icon. */
  readonly label: React.ReactNode;
  readonly icon: React.ReactNode;
  readonly state: PanelState;
  readonly onChange: (next: PanelState) => void;
  readonly children: React.ReactNode;
}) =>
  state.open ? (
    <aside className='pointer-events-auto flex min-h-0 w-full flex-1 animate-in flex-col rounded-lg border bg-background/80 shadow-lg backdrop-blur-md fade-in slide-in-from-right-2'>
      <header className='flex items-center gap-1 border-b py-2 pr-2 pl-4'>
        <h2 className='flex-1 font-semibold'>{title}</h2>
        <Button
          variant={state.pinned ? 'secondary' : 'ghost'}
          size='icon'
          title={state.pinned ? 'Odepnout' : 'Připnout, aby panel zůstal otevřený'}
          aria-label={state.pinned ? 'Odepnout panel' : 'Připnout panel'}
          aria-pressed={state.pinned}
          onClick={() => onChange({ ...state, pinned: !state.pinned })}
        >
          {state.pinned ? <IconPinnedOff /> : <IconPin />}
        </Button>
        <Button
          variant='ghost'
          size='icon'
          title='Skrýt'
          aria-label='Skrýt panel'
          onClick={() => onChange({ ...state, open: false })}
        >
          <IconChevronsRight />
        </Button>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto p-2'>{children}</div>
    </aside>
  ) : (
    <div className='pointer-events-auto shrink-0 rounded-lg border bg-background/80 p-1 shadow-md backdrop-blur-md'>
      <Button variant='ghost' size='sm' onClick={() => onChange({ ...state, open: true })}>
        {icon} {label}
      </Button>
    </div>
  );

const PANEL_TITLES = { teams: 'Klany', log: 'Poslední akce' } as const;

/**
 * Live view: the story graph with every clan on its node, teams and actions in floating panels. On a
 * phone a panel opens as a subpage instead, kept in the URL so the back gesture closes it.
 */
export const DashboardPage = () => {
  const overview = useOverview(POLL_MS);
  const story = useStoryGraph();
  const graph = story.data;
  const [aboutRef, aboutHeight] = useHeight();
  const [view, setView] = useGraphView();
  const problems = React.useMemo(() => (graph === undefined ? [] : graphProblems(graph)), [graph]);
  const [moving, setMoving] = React.useState<TeamStatus>();
  const [panels, setPanels] = useStoredState(PANELS_KEY, PANELS_CODEC, NO_PANELS);
  const now = useNow();
  const [sort, setSort] = useStoredState(TEAM_SORT_KEY, TEAM_SORT_CODEC, DEFAULT_TEAM_SORT);
  const narrow = useNarrow();
  const { panel: subpage } = useSearch({ from: '/admin/story/' });
  const navigate = useNavigate();
  const subpageBack = useSubpageBack(
    () => void navigate({ to: '/admin/story', search: {}, replace: true }),
  );
  const openSubpage = (panel: Panel) => {
    subpageBack.opened();
    void navigate({ to: '/admin/story', search: { panel } });
  };

  /** The floating panel's state and its change; on a phone it is only the button to the subpage. */
  const panelProps = (panel: Panel) =>
    narrow
      ? {
          state: CLOSED,
          onChange: (next: PanelState) => {
            if (next.open) {
              openSubpage(panel);
            }
          },
        }
      : {
          state: panels[panel],
          onChange: (next: PanelState) => setPanels({ ...panels, [panel]: next }),
        };

  if (overview.isPending) {
    return <IconLoader2 className='m-8 size-6 animate-spin' />;
  }

  // Without anything to show the error is the page; with the last data it is a bar above them.
  if (overview.data === undefined) {
    return <p className='p-8 text-destructive'>{errorMessage(overview.error)}</p>;
  }

  const { game, teams, log, codes } = overview.data;
  // The times come from the last poll; a closed game stops every clock.
  const clock: Clock = { now, measuredAt: overview.dataUpdatedAt, paused: game.closed };
  const names: ReadonlyMap<number, string> = new Map(teams.map((team) => [team.id, team.name]));
  const chapterNames: ReadonlyMap<string, string> = new Map(
    overview.data.chapters.map((chapter) => [chapter.id, chapter.name]),
  );

  const teamsContent = (
    <>
      <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 pb-2'>
        <p className='text-xs text-muted-foreground'>
          {game.startedAt === undefined
            ? 'Hra není spuštěná, týmy se nemohou přihlásit.'
            : `Hra běží od ${formatTime(game.startedAt)}.`}
        </p>
        <CopyResults teams={teams} clock={clock} />
      </div>
      <TeamSortControl teams={teams} sort={sort} onChange={setSort} />
      <ul className='flex flex-col'>
        {sortTeams(teams, sort, clock).map((team) => (
          <li
            key={team.id}
            className='flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/60'
          >
            <TeamAvatar id={team.id} name={team.name} />
            <div className='min-w-0 flex-1'>
              <div className='flex items-center gap-1.5'>
                <span className='truncate font-medium'>{team.name}</span>
                <span className='font-mono text-xs text-muted-foreground'>{team.node ?? '—'}</span>
                {!team.nodeExists && (
                  <IconAlertTriangle
                    className='size-3.5 text-destructive'
                    aria-label='Uzel v příběhu chybí'
                  />
                )}
                {team.finished && <Badge variant='secondary'>cíl</Badge>}
              </div>
              <div
                className='truncate font-mono text-xs text-muted-foreground'
                title={formatState(team.state)}
              >
                {formatState(team.state)}
              </div>
              <div className='text-xs text-muted-foreground'>
                {team.devices} zař. ·{' '}
                {team.updatedAt === undefined ? 'ještě nehrál' : timeAgo(team.updatedAt)}
              </div>
              <TeamTimes team={team} clock={clock} chapters={chapterNames} />
            </div>
            <Button
              variant='ghost'
              size='icon'
              title='Přesunout tým'
              aria-label={`Přesunout tým ${team.name}`}
              onClick={() => setMoving(team)}
            >
              <IconPencil />
            </Button>
          </li>
        ))}
        {teams.length === 0 && (
          <li className='p-2 text-sm text-muted-foreground'>Zatím žádné klany.</li>
        )}
      </ul>
    </>
  );
  const logContent = (
    <ol className='flex flex-col gap-1 text-sm'>
      {log.map((entry, index) => (
        <li key={index} className='flex items-center gap-2 rounded-md px-2 py-1.5'>
          <TeamAvatar id={entry.teamId} name={names.get(entry.teamId) ?? `#${entry.teamId}`} />
          <div className='min-w-0 flex-1'>
            <div className='font-mono text-xs'>
              {entry.fromNode ?? '·'} → {entry.toNode ?? '·'}
            </div>
            <div className='text-xs text-muted-foreground'>
              {actionLabel(entry.action, codes)} · {timeAgo(entry.at)}
            </div>
          </div>
        </li>
      ))}
      {log.length === 0 && <li className='p-2 text-muted-foreground'>Zatím nic.</li>}
    </ol>
  );

  return (
    <div className='relative h-full'>
      {overview.isError && (
        <StaleNotice
          at={overview.dataUpdatedAt}
          error={overview.error}
          className='absolute inset-x-0 top-0 z-20 bg-destructive px-4 py-1.5 text-white'
        />
      )}
      {story.isError ? (
        <p className='p-8 text-center text-destructive md:pt-20'>{errorMessage(story.error)}</p>
      ) : graph === undefined ? (
        <IconLoader2 className='m-8 size-6 animate-spin md:mt-20' />
      ) : (
        <StoryGraph
          graph={graph}
          view={view}
          teams={teams}
          visits={overview.data.visits}
          // The whole graph opens clear of the bars: below those of the top, of which the one
          // saying what the graph is grows with its text, and on a phone above the section's tabs.
          inset={{
            left: 0,
            right: 0,
            top: Math.max(TOP_BARS, aboutHeight + 2 * BAR_MARGIN),
            bottom: narrow ? STORY_TABS_REACH : 0,
          }}
          onPaneClick={() =>
            setPanels({
              teams: { ...panels.teams, open: panels.teams.open && panels.teams.pinned },
              log: { ...panels.log, open: panels.log.open && panels.log.pinned },
            })
          }
        />
      )}

      {/* What the graph is and where it is written, top left, wrapped short of the section's tabs in
        the middle of the top; the bars of the top take a phone's whole width, so it is left out
        there. */}
      {graph !== undefined && !narrow && (
        <FloatingBar
          ref={aboutRef}
          corner='top-left'
          className='max-w-[calc(50%-5.5rem)] flex-col items-start gap-1 px-3 py-1.5'
        >
          <span>
            {graph.order.length} uzlů. Příběh se upravuje v{' '}
            <code className='text-foreground'>packages/story/src/story.ts</code>.
          </span>
          {problems.map((problem) => (
            <span key={problem} className='flex items-center gap-1.5 text-destructive'>
              <IconAlertTriangle className='size-4 shrink-0' /> {problem}
            </span>
          ))}
        </FloatingBar>
      )}

      {/* Only the panels catch the mouse, the graph goes on under the empty rest of the column. */}
      <div className='pointer-events-none absolute top-4 right-4 bottom-4 flex w-96 max-w-[calc(100%-2rem)] flex-col items-end gap-2'>
        <GraphToolbar label='Nástroje grafu' className='max-w-full overflow-x-auto'>
          <GraphViewPickers view={view} onChange={setView} />
        </GraphToolbar>
        <FloatingPanel
          title='Klany'
          icon={<IconUsers />}
          label={
            <>
              Klany <span className='text-muted-foreground'>{teams.length}</span>
            </>
          }
          {...panelProps('teams')}
        >
          {teamsContent}
        </FloatingPanel>
        <FloatingPanel
          title='Poslední akce'
          icon={<IconHistory />}
          label='Akce'
          {...panelProps('log')}
        >
          {logContent}
        </FloatingPanel>
      </div>

      {narrow && subpage !== undefined && (
        <Subpage title={PANEL_TITLES[subpage]} onBack={subpageBack.back}>
          {subpage === 'teams' ? teamsContent : logContent}
        </Subpage>
      )}

      {moving !== undefined && graph !== undefined && (
        <MoveDialog
          team={moving}
          current={teams.find((team) => team.id === moving.id)}
          graph={graph}
          onClose={() => setMoving(undefined)}
        />
      )}
    </div>
  );
};
