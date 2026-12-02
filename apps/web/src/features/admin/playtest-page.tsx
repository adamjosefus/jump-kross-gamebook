import type { PlayerIntro, PlaytestView, PrintableCode } from '@gamebook/api';
import { graphProblems, parseQr } from '@gamebook/core';
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconChevronsRight,
  IconHistory,
  IconLoader2,
  IconPlayerSkipForward,
  IconQrcode,
  IconRotate,
  IconRun,
  IconSnail,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import * as React from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Popover, PopoverArrow, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { NodeSegments } from '@/features/player/node-segments';
import type { ScanOutcome } from '@/features/player/qr-scanner';
import { useScanAnswer } from '@/features/player/scan-answer';
import { GraphToolbar } from '@/features/story/graph-toolbar';
import { useGraphView } from '@/features/story/graph-view';
import { GraphViewPickers, StoryGraph } from '@/features/story/story-graph';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

import { adminKeys, useStoryGraph } from './queries';
import { NARROW_PX, Subpage, useNarrow, useSubpageBack } from './subpage';

const ANIMATIONS_KEY = 'gamebook.playtest.animations';
const LOG_KEY = 'gamebook.playtest.log';

const remPx = (rem: number) =>
  rem * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

/** Whether the log panel is open; a hidden one stays hidden in this browser. */
const useLogPanel = () => {
  const [open, setOpen] = React.useState(() => {
    try {
      return localStorage.getItem(LOG_KEY) !== 'hidden';
    } catch {
      return true;
    }
  });
  const change = (next: boolean) => {
    setOpen(next);
    try {
      if (next) {
        localStorage.removeItem(LOG_KEY);
      } else {
        localStorage.setItem(LOG_KEY, 'hidden');
      }
    } catch {
      // Storage may be blocked; the panel then keeps its state only until a reload.
    }
  };

  return [open, change] as const;
};

/** Whether the preview animates; off is remembered in this browser for the next test run. */
const useAnimations = () => {
  const [animated, setAnimated] = React.useState(() => {
    try {
      return localStorage.getItem(ANIMATIONS_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const change = (next: boolean) => {
    setAnimated(next);
    try {
      if (next) {
        localStorage.removeItem(ANIMATIONS_KEY);
      } else {
        localStorage.setItem(ANIMATIONS_KEY, 'off');
      }
    } catch {
      // Storage may be blocked; the switch then holds only until a reload.
    }
  };

  return [animated, change] as const;
};

/** The share of the page's width the preview may take; on a narrower page it shrinks early. */
const PREVIEW_WIDTH_SHARE = 0.3;

/**
 * Shrinks the preview on a narrow or low page: the scale that keeps the block in its natural size
 * within its share of the width, and between the top edge and the graph's zoom buttons in the
 * bottom left corner. The page and the block are measured again whenever either changes size.
 */
const usePreviewScale = () => {
  // Kept in state, because the page first renders only a spinner, without these elements.
  const [page, pageRef] = React.useState<HTMLElement | null>(null);
  const [block, blockRef] = React.useState<HTMLElement | null>(null);
  const [scale, setScale] = React.useState(1);
  React.useEffect(() => {
    if (page === null || block === null) {
      return undefined;
    }

    const measure = () => {
      // The offset sizes ignore the transform, so these are the block's natural size.
      if (block.offsetWidth === 0 || block.offsetHeight === 0) {
        return;
      }

      const height = (page.clientHeight - remPx(1) - remPx(8)) / block.offsetHeight;
      // On a phone a third of the width would be too small to read; the graph stays behind it.
      const available =
        page.clientWidth < NARROW_PX
          ? page.clientWidth - 2 * remPx(1)
          : page.clientWidth * PREVIEW_WIDTH_SHARE;
      const width = available / block.offsetWidth;
      setScale(Math.min(1, height, width));
    };

    const observer = new ResizeObserver(measure);
    observer.observe(page);
    observer.observe(block);
    return () => observer.disconnect();
  }, [page, block]);
  return [pageRef, blockRef, scale] as const;
};

type Move = { readonly choice: number } | { readonly scan: number } | { readonly code: string };

/** One visited node and how the run got there; the first visit has no `via`. */
interface PlaytestVisit extends PlaytestView {
  readonly via?: string;
  /** The move that led here, as written in the URL. */
  readonly token?: string;
  /** The intro before login; it has no position yet. */
  readonly intro?: true;
}

/**
 * Moves in the URL, separated by dots: `c2` the choice with index 2, `s1` scanning code 1
 * skipped, `qL-1-5FV2XY` a scanned code, `x` the login skipped.
 */
const encodeMove = (move: Move | undefined) =>
  move === undefined
    ? 'x'
    : 'choice' in move
      ? `c${move.choice}`
      : 'scan' in move
        ? `s${move.scan}`
        : `q${move.code}`;

/** `undefined` is the skipped login; a token nobody wrote is `invalid`, not a move. */
const decodeMove = (token: string): Move | undefined | 'invalid' => {
  const rest = token.slice(1);
  if (token === 'x') {
    return undefined;
  }

  if (token.startsWith('c') && /^\d+$/.test(rest)) {
    return { choice: Number(rest) };
  }

  if (token.startsWith('s') && /^\d+$/.test(rest)) {
    return { scan: Number(rest) };
  }

  if (token.startsWith('q') && rest !== '') {
    return { code: rest };
  }

  return 'invalid';
};

/** How the path shows the move from `from`. */
const viaOf = (from: PlaytestVisit, move: Move | undefined) => {
  if (move === undefined) {
    return 'Přihlášení přeskočeno';
  }

  if ('choice' in move) {
    const label = from.view.choices.find((choice) => choice.index === move.choice)?.label;
    // An empty text is the plain arrow „Další“.
    return label === undefined ? `Volba ${move.choice}` : label === '' ? 'Další' : label;
  }

  const scanned = 'scan' in move ? move.scan : parseQr(move.code)?.id;
  const name = from.view.scans.find((qrCode) => qrCode.id === scanned)?.name;
  if ('scan' in move) {
    return `${name ?? `Kód ${move.scan}`} (přeskočeno)`;
  }

  return from.intro === true ? `Kód týmu ${move.code}` : `QR ${name ?? move.code}`;
};

const playFrom = async (from: PlaytestVisit, move: Move | undefined): Promise<PlaytestVisit> => {
  const next = await api((client) =>
    client.admin.playtest({
      payload: {
        ...(from.intro === true
          ? {}
          : { position: { node: from.node, state: from.state }, team: from.team.id }),
        ...(move === undefined ? {} : { move }),
      },
    }),
  );
  return { ...next, via: viaOf(from, move), token: encodeMove(move) };
};

/**
 * Replays the moves one after another from `from`. The story may have changed since the path was
 * written; the path stops where it no longer goes on.
 */
const replayVisits = async (
  from: PlaytestVisit,
  tokens: readonly string[],
): Promise<readonly PlaytestVisit[]> => {
  const [token, ...rest] = tokens;
  if (token === undefined) {
    return [];
  }

  const move = decodeMove(token);
  // A mistyped token, or a skipped login after the intro, would otherwise replay as a skipped
  // login and the rest of the path would go on from a wrong place.
  if (move === 'invalid' || (move === undefined && from.intro !== true)) {
    toast.error(`Cestu z adresy nešlo celou přehrát: část „${token}“ není tah.`);
    return [];
  }

  const next = await playFrom(from, move).catch((error: unknown) => {
    toast.error(`Cestu z adresy nešlo celou přehrát: ${errorMessage(error)}`);
    return undefined;
  });
  return next === undefined ? [] : [next, ...(await replayVisits(next, rest))];
};

const introVisit = (intro: PlayerIntro): PlaytestVisit => ({
  intro: true,
  team: { id: 0, name: '' },
  node: 'Úvod',
  state: {},
  view: {
    ...intro,
    id: 'intro',
    type: 'passage',
    choices: [],
    scan: true,
    timeStops: false,
    scans: [],
  },
});

/** A tooltip over a tool; the wrapper lets it show on a disabled button too. */
const Hint = ({
  text,
  children,
}: {
  readonly text: string;
  readonly children: React.ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <span className='inline-flex'>{children}</span>
    </TooltipTrigger>
    <TooltipContent sideOffset={6}>{text}</TooltipContent>
  </Tooltip>
);

/** A QR code picked from the story's codes or typed in, for a test run without a printed one. */
const CodeEntry = ({
  kind,
  disabled,
  busy,
  onCode,
}: {
  /** The codes that make sense here: teams at the login, the story's codes after it. */
  readonly kind: PrintableCode['kind'];
  readonly disabled: boolean;
  readonly busy: boolean;
  /** `done` is called once the code worked; one that did not stays in the field to be fixed. */
  readonly onCode: (code: string, done: () => void) => void;
}) => {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState('');
  const codes = useQuery({
    queryKey: adminKeys.codes,
    queryFn: ({ signal }) => api((client) => client.admin.codes(), { signal }),
    enabled: open,
  });
  const offered = codes.data?.filter((entry) => entry.kind === kind);
  const code = text.trim();
  const send = (value: string) =>
    onCode(value, () => {
      setText('');
      setOpen(false);
    });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (code !== '' && !busy) {
      send(code);
    }
  };

  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <Hint text='Kód'>
        <PopoverTrigger asChild>
          <Button variant='ghost' size='icon-sm' disabled={disabled} aria-label='Kód'>
            <IconQrcode />
          </Button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent side='top' sideOffset={6} className='flex flex-col'>
        <PopoverArrow />
        <section className='flex flex-col'>
          <h3 className='-mx-3 border-b px-3 pb-2 text-sm font-medium'>
            {kind === 'T' ? 'Kódy týmů' : 'Ostatní kódy'}
          </h3>
          {codes.isError ? (
            <p className='my-3 text-xs text-destructive'>{errorMessage(codes.error)}</p>
          ) : offered === undefined ? (
            <IconLoader2 className='my-3 size-4 animate-spin' />
          ) : offered.length === 0 ? (
            <p className='my-3 text-xs text-muted-foreground'>Příběh žádné nemá.</p>
          ) : (
            <ul className='-mx-3 flex max-h-56 flex-col overflow-y-auto p-2'>
              {offered.map((entry) => (
                <li key={entry.code}>
                  <button
                    type='button'
                    disabled={busy}
                    onClick={() => send(entry.code)}
                    className='flex w-full items-baseline justify-between gap-3 rounded-md px-1 py-1 text-left text-sm hover:bg-accent disabled:opacity-50'
                  >
                    <span className='truncate'>{entry.label}</span>
                    <span className='shrink-0 font-mono text-xs text-muted-foreground'>
                      {entry.code}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <form onSubmit={submit} className='-mx-3 flex flex-col gap-2 border-t px-3 pt-3'>
          <h3 className='text-sm font-medium'>Zadat ručně</h3>
          <div className='flex gap-2'>
            <Input
              value={text}
              onChange={(event) => setText(event.target.value.toUpperCase())}
              placeholder='L-12-ABCDEF'
              aria-label='Kód z QR'
              autoCapitalize='characters'
              autoComplete='off'
              className='min-w-0 flex-1 font-mono'
            />
            <Button type='submit' disabled={code === '' || busy}>
              {busy ? <IconLoader2 className='animate-spin' /> : 'Potvrdit'}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
};

/**
 * Plays the story as a team would, without a team: nothing is stored, the page keeps the path and
 * sends the position with every move. It begins with the intro and the login scan; QR codes are
 * scanned like in the game, or typed in or skipped from the toolbar. The moves and the segment are
 * in the URL, so a reload replays the same path.
 */
export const PlaytestPage = () => {
  const search = useSearch({ from: '/admin/playtest' });
  const navigate = useNavigate();
  const [animated, setAnimated] = useAnimations();
  const [logPanelOpen, setLogOpen] = useLogPanel();
  // On a phone the log is a subpage kept in the URL instead of a floating panel.
  const narrow = useNarrow();
  const logOpen = !narrow && logPanelOpen;
  const [pageRef, blockRef, scale] = usePreviewScale();
  const graph = useStoryGraph();
  const [view, setView] = useGraphView();
  const problems = React.useMemo(
    () => (graph.data === undefined ? [] : graphProblems(graph.data)),
    [graph.data],
  );
  const intro = useQuery({
    queryKey: ['player', 'intro'],
    queryFn: ({ signal }) => api((client) => client.player.intro(), { signal }),
    // The story changes only with a deploy.
    staleTime: Infinity,
  });
  const start = intro.data === undefined ? undefined : introVisit(intro.data);

  // The path the page opened with is replayed once; from then on the page keeps it.
  const [opened] = React.useState(() => search.path ?? '');
  const replay = useQuery({
    queryKey: ['admin', 'playtest', 'replay', opened],
    queryFn: () => replayVisits(start!, opened.split('.')),
    enabled: start !== undefined && opened !== '',
    staleTime: Infinity,
    gcTime: 0,
  });
  // Steps after the intro; undefined until the first move, while the replayed path stands.
  // The URL follows the moves (see the effect below).
  const [moves, setMoves] = React.useState<readonly PlaytestVisit[]>();
  const replayed = opened === '' ? [] : (replay.data ?? []);
  const visits = moves ?? replayed;
  const path: readonly PlaytestVisit[] = start === undefined ? [] : [start, ...visits];
  const current = path.at(-1);
  const scans = current?.view.scans ?? [];
  const pathParam = visits.map((visit) => visit.token).join('.');
  // The log's subpage goes along with the moves only on a phone; a wider page has no subpage.
  const urlPanel = narrow ? search.panel : undefined;
  const panelParam = urlPanel === undefined ? {} : { panel: urlPanel };

  const play = useMutation({
    mutationFn: ({ from, move }: { readonly from: PlaytestVisit; readonly move?: Move }) =>
      playFrom(from, move),
    onError: (error) => toast.error(errorMessage(error)),
  });
  const scanAnswer = useScanAnswer();
  // Built on the path as it is when the answer lands, not as it was when the move was sent.
  const advance = (next: PlaytestVisit) =>
    setMoves((before) => [...(before ?? replayed), next]);

  /**
   * Keeps the path up to and including the visit with this index. A scanned code still showing its
   * check mark is dropped: it would land on the path the tester has just left.
   */
  const backTo = (index: number) => {
    scanAnswer.cancel();
    setMoves(visits.slice(0, index));
  };

  const take = (move: Move | undefined) => {
    if (current !== undefined) {
      play.mutate(
        { from: current, ...(move === undefined ? {} : { move }) },
        { onSuccess: advance },
      );
    }
  };

  /** As in the game: a code taken shows its check mark first, a refused one an exclamation mark. */
  const scan = (code: string): ScanOutcome | Promise<ScanOutcome> => {
    if (current === undefined) {
      return undefined;
    }

    return scanAnswer.answer(play.mutateAsync({ from: current, move: { code } }), advance);
  };

  const logContent = (
    <>
      {problems.length > 0 && (
        <section className='flex flex-col gap-2 text-destructive'>
          <h2 className='flex items-center gap-1.5 font-medium'>
            <IconAlertTriangle className='size-4' /> Chyby v příběhu:
          </h2>
          <ul className='flex flex-col gap-1'>
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </section>
      )}
      {current !== undefined && current.intro !== true && (
        <section className='flex flex-col gap-2'>
          <div className='flex items-baseline gap-1.5'>
            <h2 className='font-medium'>Tým:</h2>
            <p>{current.team.name}</p>
          </div>
          <h2 className='mt-4 font-medium'>Stav:</h2>
          <dl className='grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md border p-3 font-mono'>
            {Object.entries(current.state).map(([key, value]) => (
              <div key={key} className='contents'>
                <dt className='text-muted-foreground'>{key}</dt>
                <dd>{JSON.stringify(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section className='flex flex-col gap-2'>
        <h2 className='font-medium'>Cesta:</h2>
        <ol className='flex flex-col gap-1'>
          {path.map((visit, index) => (
            <li key={index}>
              <button
                type='button'
                className={cn(
                  'flex w-full items-baseline gap-3 rounded-md px-2 py-1 text-left hover:bg-accent',
                  index === path.length - 1 && 'bg-accent',
                )}
                disabled={play.isPending}
                onClick={() => backTo(index)}
                title='Vrátit se sem'
              >
                <span className='w-6 shrink-0 text-right text-muted-foreground tabular-nums'>
                  {index + 1}.
                </span>
                <span className='rounded bg-muted px-1.5 font-mono text-xs'>{visit.node}</span>
                {visit.via !== undefined && (
                  <span className='truncate text-muted-foreground'>← {visit.via}</span>
                )}
              </button>
            </li>
          ))}
        </ol>
      </section>
      <p className='text-xs text-muted-foreground'>Test se nikam neukládá.</p>
    </>
  );
  const subpageBack = useSubpageBack(() => {
    const { panel: _closed, ...rest } = search;
    void navigate({ to: '/admin/playtest', search: rest, replace: true });
  });
  const openLog = () => {
    if (!narrow) {
      return setLogOpen(true);
    }

    subpageBack.opened();
    void navigate({ to: '/admin/playtest', search: { ...search, panel: 'log' } });
  };

  // The run's moves go to the URL in place of its entry, so a reload replays them. It is done
  // after every change, not only after a move: going back in the history, such as from the log's
  // subpage, lands on an entry written before the last moves while the page keeps its run, and a
  // reload would then replay another path than the one shown.
  const urlPath = search.path ?? '';
  React.useEffect(() => {
    if (moves === undefined || urlPath === pathParam) {
      return;
    }

    void navigate({
      to: '/admin/playtest',
      search: {
        ...(pathParam === '' ? {} : { path: pathParam }),
        ...(urlPanel === undefined ? {} : { panel: urlPanel }),
      },
      replace: true,
    });
  }, [moves, urlPath, pathParam, urlPanel, navigate]);

  // The error first: a replay waiting for an intro that failed would never start, and its query,
  // disabled, would stay pending for good.
  if (intro.isError) {
    return <p className='p-8 text-destructive'>{errorMessage(intro.error)}</p>;
  }

  if (intro.isPending || replay.isLoading) {
    return <IconLoader2 className='m-8 size-6 animate-spin' />;
  }

  return (
    <div ref={pageRef} className='relative h-full overflow-hidden'>
      {/* The story map over the whole page; the node the run stands on is highlighted. */}
      {graph.isError ? (
        <p className='p-8 text-center text-destructive'>{errorMessage(graph.error)}</p>
      ) : graph.data === undefined ? (
        <IconLoader2 className='absolute top-1/2 left-1/2 size-6 -translate-1/2 animate-spin' />
      ) : (
        <StoryGraph
          graph={graph.data}
          view={view}
          {...(current === undefined
            ? {}
            : { focus: current.intro === true ? graph.data.introNode : current.node })}
          // The preview is 22rem wide before scaling, the log 20rem, both 1rem from the edge.
          inset={{ left: remPx(22) * scale + remPx(1), right: logOpen ? remPx(21) : 0 }}
        />
      )}

      {/* The whole block shrinks on a narrow or low page, with its proportions kept. */}
      <aside
        ref={blockRef}
        className='absolute top-4 left-4 flex w-[22rem] origin-top-left flex-col gap-2'
        style={{ scale }}
      >
        {/* Exactly what the players see; test tools are in the toolbar under it. */}
        <div
          className={cn(
            'phone-preview relative h-[44rem] shrink-0 overflow-hidden rounded-[2.5rem] border-4 bg-background shadow-lg',
            !animated && 'no-animations',
          )}
        >
          <div className='flex size-full flex-col overflow-auto font-story'>
            {current !== undefined && (
              <NodeSegments
                node={current.view}
                revision={path.length}
                visitScope='playtest'
                busy={play.isPending}
                onCode={scan}
                requireCamera={current.intro === true}
                animated={animated}
                onPick={(choice) => take({ choice: choice.index })}
                // The segment in the URL belongs to the path in it; after a move it starts over.
                initialIndex={(search.path ?? '') === pathParam ? (search.segment ?? 0) : 0}
                onIndexChange={(segment) =>
                  void navigate({
                    to: '/admin/playtest',
                    search: {
                      ...(pathParam === '' ? {} : { path: pathParam }),
                      segment,
                      ...panelParam,
                    },
                    replace: true,
                  })
                }
              />
            )}
          </div>
          <div className='pointer-events-none absolute top-2.5 left-1/2 z-50 h-7 w-24 -translate-x-1/2 rounded-full bg-black' />
          <div className='pointer-events-none absolute bottom-2 left-1/2 z-50 h-1 w-28 -translate-x-1/2 rounded-full bg-foreground/60' />
        </div>
        <div className='flex items-center gap-1 rounded-xl border bg-background/95 p-1 shadow-lg backdrop-blur'>
          <Hint text='Uzel zpět'>
            <Button
              variant='ghost'
              size='icon-sm'
              aria-label='Uzel zpět'
              disabled={path.length < 2 || play.isPending}
              onClick={() => backTo(path.length - 2)}
            >
              <IconArrowBackUp />
            </Button>
          </Hint>
          <Hint text='Znovu od začátku'>
            <Button
              variant='ghost'
              size='icon-sm'
              aria-label='Znovu od začátku'
              disabled={visits.length === 0 || play.isPending}
              onClick={() => backTo(0)}
            >
              <IconRotate />
            </Button>
          </Hint>
          <span className='flex-1' />
          <CodeEntry
            kind={current?.intro === true ? 'T' : 'L'}
            disabled={current?.view.scan !== true}
            busy={play.isPending}
            onCode={(code, done) => {
              if (current !== undefined) {
                play.mutate(
                  { from: current, move: { code } },
                  {
                    onSuccess: (next) => {
                      advance(next);
                      done();
                    },
                  },
                );
              }
            }}
          />
          {current?.intro === true ? (
            <Hint text='Přeskočit přihlášení'>
              <Button
                variant='ghost'
                size='icon-sm'
                aria-label='Přeskočit přihlášení'
                disabled={play.isPending}
                onClick={() => take(undefined)}
              >
                <IconPlayerSkipForward />
              </Button>
            </Hint>
          ) : (
            <DropdownMenu>
              <Hint
                text={
                  current?.view.scan === true && scans.length === 0
                    ? 'V tomto stavu nevede žádný QR kód dál.'
                    : 'Přeskočit sken'
                }
              >
                <DropdownMenuTrigger asChild>
                  <Button
                    variant='ghost'
                    size='icon-sm'
                    aria-label='Přeskočit sken'
                    disabled={current?.view.scan !== true || scans.length === 0 || play.isPending}
                  >
                    <IconPlayerSkipForward />
                  </Button>
                </DropdownMenuTrigger>
              </Hint>
              <DropdownMenuContent align='end'>
                <DropdownMenuLabel>Jako by tým naskenoval</DropdownMenuLabel>
                {scans.map((qrCode) => (
                  <DropdownMenuItem key={qrCode.id} onSelect={() => take({ scan: qrCode.id })}>
                    <IconQrcode /> {qrCode.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Separator orientation='vertical' className='mx-1 h-5 self-center!' />
          <Hint text={animated ? 'Animace je zapnutá' : 'Animace je vypnutá'}>
            <label className='flex h-7 cursor-pointer items-center gap-1.5 px-1.5'>
              <IconRun className={cn('size-4', animated && 'text-muted-foreground/50')} />
              <Switch aria-label='Animace' checked={animated} onCheckedChange={setAnimated} />
              <IconSnail className={cn('size-4', !animated && 'text-muted-foreground/50')} />
            </label>
          </Hint>
        </div>
      </aside>

      {/* The graph's tools and the run's log in the top right corner: side by side on a wide
        screen, the log under the tools on a narrower one, as on „Živě“, so neither is pushed out
        of the page. On a phone the preview takes the width, so the tools are left out there, not
        laid over it. Only they catch the mouse, the graph goes on under the rest. */}
      {/* As high as the page, so the log has a height to scroll in. */}
      <div className='pointer-events-none absolute top-4 right-4 bottom-4 flex max-w-[calc(100%-2rem)] flex-col items-end gap-2 xl:flex-row xl:items-start'>
        {!narrow && (
          <GraphToolbar label='Nástroje grafu' className='max-w-full overflow-x-auto'>
            <GraphViewPickers view={view} onChange={setView} />
          </GraphToolbar>
        )}
        {logOpen ? (
          <aside className='pointer-events-auto flex max-h-full min-h-0 w-80 min-w-0 animate-in flex-col rounded-lg border bg-background/80 shadow-lg backdrop-blur-md fade-in slide-in-from-right-2'>
            <header className='flex items-center gap-2 border-b py-2 pr-2 pl-4'>
              <h2 className='flex-1 font-semibold'>Průběh testu</h2>
              {play.isPending && (
                <IconLoader2 className='size-4 animate-spin text-muted-foreground' />
              )}
              <Hint text='Skrýt průběh'>
                <Button
                  variant='ghost'
                  size='icon-sm'
                  aria-label='Skrýt průběh'
                  onClick={() => setLogOpen(false)}
                >
                  <IconChevronsRight />
                </Button>
              </Hint>
            </header>
            <div className='flex min-h-0 flex-col gap-6 overflow-y-auto p-4 text-sm'>
              {logContent}
            </div>
          </aside>
        ) : (
          <div className='pointer-events-auto shrink-0 rounded-lg border bg-background/80 p-1 shadow-md backdrop-blur-md'>
            <Button variant='ghost' size='sm' onClick={openLog}>
              {play.isPending ? <IconLoader2 className='animate-spin' /> : <IconHistory />} Průběh
              <span className='text-muted-foreground'>{path.length}</span>
              {problems.length > 0 && (
                <span className='flex items-center gap-1 text-destructive'>
                  <IconAlertTriangle /> {problems.length}
                </span>
              )}
            </Button>
          </div>
        )}
      </div>

      {narrow && search.panel === 'log' && (
        <Subpage
          title='Průběh testu'
          aside={
            play.isPending && (
              <IconLoader2 className='mr-2 size-4 animate-spin text-muted-foreground' />
            )
          }
          onBack={subpageBack.back}
        >
          <div className='flex flex-col gap-6 p-2 text-sm'>{logContent}</div>
        </Subpage>
      )}
    </div>
  );
};
