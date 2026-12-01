import type { QrCode, TeamStatus } from '@gamebook/api';
import type { GameGraph, Value } from '@gamebook/core';
import {
  IconAlertTriangle,
  IconClockOff,
  IconCheck,
  IconChevronsRight,
  IconCopy,
  IconHistory,
  IconLoader2,
  IconPencil,
  IconPin,
  IconPinnedOff,
  IconRotate,
  IconSortAscending,
  IconSortDescending,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import * as React from 'react';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { GraphToolbar } from '@/features/story/graph-toolbar';
import { useGraphView } from '@/features/story/graph-view';
import { GraphViewPickers, StoryGraph } from '@/features/story/story-graph';
import { TeamAvatar } from '@/features/teams/team-avatar';
import { api, errorMessage } from '@/lib/api';

import { formatTime, timeAgo } from './format';
import { invalidateGame, useOverview, useStoryGraph, useTimeBreakdown } from './queries';
import { ResetDialog } from './reset-dialog';
import {
  formatDuration,
  playTime,
  resultsCsv,
  resultsJson,
  resultTime,
  sinceMeasured,
  type Clock,
  teamResults,
} from './results';
import { Subpage, useNarrow, useSubpageBack } from './subpage';
import {
  DEFAULT_TEAM_SORT,
  isTeamSortKey,
  readTeamSort,
  sortOptions,
  sortTeams,
  type TeamSort,
} from './team-sort';

const isState = (value: unknown): value is Readonly<Record<string, Value>> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((entry) => ['string', 'number', 'boolean'].includes(typeof entry));

const POLL_MS = 5_000;
/** The times by chapter are only for the copied results, so they are fetched less often. */
const BREAKDOWN_POLL_MS = 15_000;

/** The current time, refreshed every second, so a running clock ticks between two polls. */
const useNow = () => {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
};

/**
 * The team's total time and its result (without the chapters that do not count), to the second,
 * and the chapter it is in now, or that it is between chapters, for how long. A chapter that does
 * not count is marked, its time stands still in the result.
 */
const TeamTimes = ({
  team,
  clock,
  chapters,
}: {
  readonly team: TeamStatus;
  readonly clock: Clock;
  readonly chapters: ReadonlyMap<string, string>;
}) => {
  const playtimeMs = playTime(team, clock);
  if (playtimeMs === undefined) {
    return null;
  }

  const phase = team.phase;
  return (
    <>
      {phase !== undefined && (
        <div className='text-xs'>
          <Badge
            variant={phase.chapter === undefined ? 'outline' : 'default'}
            className='tabular-nums'
            title={phase.counts ? undefined : 'Čas této kapitoly se do výsledku nepočítá.'}
          >
            {phase.chapter === undefined
              ? 'Mezi kapitolami'
              : (chapters.get(phase.chapter) ?? phase.chapter)}
            {phase.counts ? '' : ' (nepočítá se)'}{' '}
            {/* The server's duration plus the time since it arrived, unless the game is closed. */}
            {formatDuration(phase.ms + sinceMeasured(team, clock))}
          </Badge>
        </div>
      )}
      <div className='font-mono text-xs text-muted-foreground tabular-nums'>
        Hra {formatDuration(playtimeMs)} · výsledek {formatDuration(resultTime(team, clock) ?? 0)}
      </div>
    </>
  );
};

/** Copies the teams' results to the clipboard as a CSV table or as JSON, with the state. */
const CopyResults = ({
  teams,
  clock,
}: {
  readonly teams: readonly TeamStatus[];
  readonly clock: Clock;
}) => {
  const [copied, setCopied] = React.useState<'csv' | 'json'>();
  // Fetched ahead: a clipboard write after a request would no longer count as the user's click.
  const breakdown = useTimeBreakdown(BREAKDOWN_POLL_MS);
  const copy = async (format: 'csv' | 'json') => {
    const results = teamResults(teams, clock, breakdown.data);
    try {
      await navigator.clipboard.writeText(
        format === 'csv' ? resultsCsv(results) : resultsJson(results),
      );
      setCopied(format);
      setTimeout(() => setCopied(undefined), 1500);
    } catch {
      toast.error('Schránka není dostupná.');
    }
  };

  return (
    <div className='flex items-center gap-1'>
      <span className='text-xs text-muted-foreground'>Kopírovat výsledky:</span>
      {(['csv', 'json'] as const).map((format) => (
        <Button
          key={format}
          variant='ghost'
          size='sm'
          className='h-6 px-1.5 font-mono text-xs uppercase'
          title={
            breakdown.isPending
              ? 'Načítají se časy po kapitolách…'
              : breakdown.data === undefined
                ? `Zkopírovat časy a stav všech týmů jako ${format.toUpperCase()}, bez časů po kapitolách (${errorMessage(breakdown.error)})`
                : breakdown.isError
                  ? `Zkopírovat časy a stav všech týmů jako ${format.toUpperCase()}, časy po kapitolách jsou z ${new Date(breakdown.dataUpdatedAt).toLocaleTimeString('cs-CZ')}, nepodařilo se je obnovit (${errorMessage(breakdown.error)})`
                  : `Zkopírovat časy a stav všech týmů jako ${format.toUpperCase()}`
          }
          // Waits for the breakdown, so the results do not lack the chapters and gaps
          // unnoticed; when it fails, the rest is still worth copying and the title says why.
          disabled={breakdown.isPending}
          onClick={() => void copy(format)}
        >
          {copied === format ? <IconCheck /> : <IconCopy />} {format}
        </Button>
      ))}
    </div>
  );
};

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

/** Which floating panels are open and pinned; remembered per browser. */
const usePanels = () => {
  const [value, setValue] = React.useState<PanelStates>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(PANELS_KEY) ?? 'null');
      if (typeof stored === 'object' && stored !== null && 'teams' in stored && 'log' in stored) {
        return { teams: readPanel(stored.teams), log: readPanel(stored.log) };
      }
    } catch {
      // Storage may be unavailable or hold something else; start with the graph alone.
    }

    return { teams: CLOSED, log: CLOSED };
  });
  const update = (next: PanelStates) => {
    setValue(next);
    try {
      localStorage.setItem(PANELS_KEY, JSON.stringify(next));
    } catch {
      // The choice then lasts for this visit only.
    }
  };

  return [value, update] as const;
};

const TEAM_SORT_KEY = 'dashboard-team-sort';

/** How the list of teams is ordered; remembered per browser. */
const useTeamSort = () => {
  const [value, setValue] = React.useState<TeamSort>(() => {
    try {
      return readTeamSort(JSON.parse(localStorage.getItem(TEAM_SORT_KEY) ?? 'null'));
    } catch {
      return DEFAULT_TEAM_SORT;
    }
  });
  const update = (next: TeamSort) => {
    setValue(next);
    try {
      localStorage.setItem(TEAM_SORT_KEY, JSON.stringify(next));
    } catch {
      // The choice then lasts for this visit only.
    }
  };

  return [value, update] as const;
};

/** Picks what the teams are ordered by and in which direction. */
const TeamSortControl = ({
  teams,
  sort,
  onChange,
}: {
  readonly teams: readonly TeamStatus[];
  readonly sort: TeamSort;
  readonly onChange: (next: TeamSort) => void;
}) => {
  const options = sortOptions(teams);
  const ascending = sort.direction === 'asc';
  return (
    <div className='flex items-center gap-1 px-2 pb-2'>
      <span id='team-sort-label' className='text-xs text-muted-foreground'>
        Řadit podle:
      </span>
      <Select
        value={sort.key}
        onValueChange={(key) => {
          if (isTeamSortKey(key)) {
            onChange({ ...sort, key });
          }
        }}
      >
        <SelectTrigger size='sm' className='h-7 flex-1 text-xs' aria-labelledby='team-sort-label'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {/* A remembered key of the state that no team has anymore is still shown as chosen. */}
          {(options.some((option) => option.key === sort.key)
            ? options
            : [...options, { key: sort.key, label: `Stav: ${sort.key.slice('state:'.length)}` }]
          ).map((option) => (
            <SelectItem key={option.key} value={option.key}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant='ghost'
        size='icon-sm'
        title={ascending ? 'Vzestupně; přepnout na sestupně' : 'Sestupně; přepnout na vzestupně'}
        aria-label={ascending ? 'Řadit sestupně' : 'Řadit vzestupně'}
        onClick={() => onChange({ ...sort, direction: ascending ? 'desc' : 'asc' })}
      >
        {ascending ? <IconSortAscending /> : <IconSortDescending />}
      </Button>
    </div>
  );
};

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
  const graph = useStoryGraph().data;
  const [view, setView] = useGraphView();
  const [moving, setMoving] = React.useState<TeamStatus>();
  const [panels, setPanels] = usePanels();
  const now = useNow();
  const [sort, setSort] = useTeamSort();
  const narrow = useNarrow();
  const { panel: subpage } = useSearch({ from: '/admin/dashboard' });
  const navigate = useNavigate();
  const subpageBack = useSubpageBack(
    () => void navigate({ to: '/admin/dashboard', search: {}, replace: true }),
  );
  const openSubpage = (panel: Panel) => {
    subpageBack.opened();
    void navigate({ to: '/admin/dashboard', search: { panel } });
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
      {overview.isError && <StaleBar at={overview.dataUpdatedAt} error={overview.error} />}
      {graph === undefined ? (
        <IconLoader2 className='m-8 size-6 animate-spin' />
      ) : (
        <StoryGraph
          graph={graph}
          view={view}
          teams={teams}
          visits={overview.data.visits}
          onPaneClick={() =>
            setPanels({
              teams: { ...panels.teams, open: panels.teams.open && panels.teams.pinned },
              log: { ...panels.log, open: panels.log.open && panels.log.pinned },
            })
          }
        />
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

/** The last poll failed: what is shown is from `at`. */
const StaleBar = ({ at, error }: { readonly at: number; readonly error: unknown }) => (
  <div
    role='alert'
    className='absolute inset-x-0 top-0 z-20 flex items-center gap-2 bg-destructive px-4 py-1.5 text-sm text-white'
  >
    <IconAlertTriangle className='size-4 shrink-0' />
    Nepodařilo se obnovit ({errorMessage(error)}). Zobrazená data jsou z{' '}
    {new Date(at).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}.
  </div>
);

/**
 * Changes the node and state of a team in the running game. It reaches the team's phones at once
 * and can break their game, so the dialog warns loudly and the admin has to type the team's name.
 * `current` is the team as the last poll saw it: the move writes over whatever the team does
 * meanwhile, so a team that moved since the dialog opened is pointed out.
 */
const MoveDialog = ({
  team,
  current,
  graph,
  onClose,
}: {
  readonly team: TeamStatus;
  readonly current: TeamStatus | undefined;
  readonly graph: GameGraph;
  readonly onClose: () => void;
}) => {
  const queryClient = useQueryClient();
  const [node, setNode] = React.useState(team.node ?? graph.start ?? graph.order[0] ?? '');
  const [resetting, setResetting] = React.useState(false);
  const [clearingTime, setClearingTime] = React.useState(false);
  const [typed, setTyped] = React.useState('');
  const [stateText, setStateText] = React.useState(JSON.stringify(team.state, null, 2));
  // The revision the form was filled from; the team may have moved on since.
  const [filledFrom, setFilledFrom] = React.useState(team.revision);
  const movedSince = current !== undefined && current.revision !== filledFrom;
  const refill = () => {
    if (current === undefined) {
      return;
    }

    setNode(current.node ?? graph.start ?? graph.order[0] ?? '');
    setStateText(JSON.stringify(current.state, null, 2));
    setFilledFrom(current.revision);
  };

  const parsedState = (() => {
    try {
      const value: unknown = JSON.parse(stateText);
      return isState(value) ? value : undefined;
    } catch {
      return undefined;
    }
  })();

  const confirmed = parsedState !== undefined && typed === team.name;

  const done = () => {
    void invalidateGame(queryClient);
    onClose();
  };

  const move = useMutation({
    mutationFn: () =>
      api((client) =>
        client.admin.moveTeam({
          params: { id: team.id },
          payload: { node, state: parsedState ?? {} },
        }),
      ),
    onSuccess: done,
    onError: (error) => toast.error(errorMessage(error)),
  });

  const resetTime = useMutation({
    mutationFn: () => api((client) => client.admin.resetTeamTime({ params: { id: team.id } })),
    onSuccess: () => {
      toast.success(`Čas týmu ${team.name} je vynulovaný.`);
      done();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  // The time of a team that never logged in is empty already; one at the end can only restart.
  const latest = current ?? team;
  // Said under the buttons: a disabled button shows no tooltip.
  const timeLocked = latest.finished
    ? 'Tým už je v cíli; čas jde vynulovat jen restartem hry.'
    : latest.startedAt === undefined
      ? 'Týmu teď čas neběží, není co vynulovat.'
      : undefined;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className='flex max-h-[85dvh] flex-col ring-2 ring-destructive'>
        <DialogHeader>
          <DialogTitle className='flex items-center gap-2 pr-6 text-destructive'>
            <IconAlertTriangle className='size-5 shrink-0' /> Zásah do živé hry: {team.name}
          </DialogTitle>
          <DialogDescription>Přesun týmu na jiný uzel a úprava jeho stavu.</DialogDescription>
        </DialogHeader>
        <form
          className='flex min-h-0 flex-col gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            if (confirmed) {
              move.mutate();
            }
          }}
        >
          <div className='-mx-4 flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-1'>
            <div role='alert' className='rounded-lg bg-red-700 p-3 text-white'>
              <p className='font-semibold'>Pozor, měníte živou hru!</p>
              <ul className='mt-1 list-disc pl-4'>
                <li>
                  Hrající telefon týmu změnu ukáže při svém dalším dotazu na server (asi do
                  40&nbsp;sekund), i&nbsp;uprostřed hraní.
                </li>
                <li>Špatný uzel nebo stav může tým zaseknout nebo mu pokazit postup.</li>
                <li>Automaticky ji vrátit nejde.</li>
              </ul>
            </div>
            {movedSince && (
              <div
                role='alert'
                className='flex items-center gap-2 rounded-lg border border-destructive p-3 text-sm'
              >
                <IconAlertTriangle className='size-4 shrink-0 text-destructive' />
                <span className='flex-1'>
                  Tým se mezitím posunul (tah {filledFrom} → {current.revision}); zásah by přepsal
                  jeho nový stav.
                </span>
                <Button type='button' variant='outline' size='sm' onClick={refill}>
                  Načíst aktuální
                </Button>
              </div>
            )}
            <Select value={node} onValueChange={setNode}>
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {graph.order.map((id) => (
                  <SelectItem key={id} value={id}>
                    {id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Textarea
              value={stateText}
              onChange={(event) => setStateText(event.target.value)}
              className='min-h-32 font-mono text-xs'
              aria-invalid={parsedState === undefined}
            />
            <div className='flex flex-col gap-2'>
              <label htmlFor='move-confirm' className='text-sm'>
                Pro potvrzení napište <strong className='font-mono'>{team.name}</strong>
              </label>
              <Input
                id='move-confirm'
                autoComplete='off'
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
              />
            </div>
          </div>
          {/* Four buttons do not fit in one row of the dialog: the resets above, the move below. */}
          <DialogFooter className='sm:flex-col'>
            <div className='flex flex-col-reverse gap-2 sm:flex-row'>
              <Button
                type='button'
                className='bg-red-700 text-white hover:bg-red-800'
                onClick={() => setResetting(true)}
              >
                <IconRotate /> Restartovat hru
              </Button>
              <Button
                type='button'
                variant='outline'
                disabled={timeLocked !== undefined}
                title='Vynulovat čas týmu a nechat mu postup'
                aria-describedby={timeLocked === undefined ? undefined : 'time-locked'}
                onClick={() => setClearingTime(true)}
              >
                <IconClockOff /> Vynulovat čas
              </Button>
            </div>
            {timeLocked !== undefined && (
              <p id='time-locked' className='text-xs text-muted-foreground'>
                {timeLocked}
              </p>
            )}
            <div className='flex flex-col-reverse gap-2 sm:flex-row sm:justify-end'>
              <Button type='button' variant='outline' onClick={onClose}>
                Zrušit
              </Button>
              <Button
                type='submit'
                className='bg-red-700 text-white hover:bg-red-800'
                disabled={!confirmed || move.isPending}
              >
                {move.isPending && <IconLoader2 className='animate-spin' />}
                Provést zásah
              </Button>
            </div>
          </DialogFooter>
        </form>
        <ResetDialog team={team} open={resetting} onOpenChange={setResetting} onDone={onClose} />
        <AlertDialog open={clearingTime} onOpenChange={setClearingTime}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Vynulovat čas týmu {team.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                Čas hry se vynuluje a telefony týmu se odhlásí. Postup a stav týmu zůstanou. Čas se
                rozběhne znovu, až tým naskenuje svůj kód. Nejde to vrátit.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Zrušit</AlertDialogCancel>
              {/* A plain button, so the dialog stays open until the server confirms. */}
              <Button
                variant='destructive'
                disabled={resetTime.isPending}
                onClick={() => resetTime.mutate()}
              >
                {resetTime.isPending && <IconLoader2 className='animate-spin' />}
                Vynulovat čas
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
};
