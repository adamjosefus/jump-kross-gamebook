import {
  IconAlertTriangle,
  IconArrowsDiagonalMinimize2,
  IconArrowBackUp,
  IconArrowForwardUp,
  IconBook,
  IconBraces,
  IconDownload,
  IconFileText,
  IconSchema,
  IconSearch,
} from '@tabler/icons-react';
import { useBlocker } from '@tanstack/react-router';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Kbd } from '@/components/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { saveBlob } from '@/features/admin/download';
import { Hint } from '@/features/admin/tool-hint';
import { EDGE_STYLE_ICON, EndsGlyph, SPACING_ICON } from '@/features/story/graph-glyphs';
import {
  GraphToolbar,
  ToolbarMenu,
  ToolbarMenus,
  ToolbarSegments,
  ToolbarSeparator,
} from '@/features/story/graph-toolbar';
import {
  EDGE_STYLE_TEXT,
  EDGE_STYLES,
  SPACING_FACTOR,
  SPACING_TEXT,
  SPACINGS,
  type EdgeStyle,
  type Spacing,
} from '@/features/story/graph-view';
import { czechPlural } from '@/lib/czech-plural';
import { cn } from '@/lib/utils';

import {
  draftProblems,
  nodesText,
  PROBLEM_TEXT,
  startsOf,
  toMermaid,
  type Draft,
  type NodeProblems,
} from './draft';
import { DraftCanvas, type DraftCanvasHandle, type PlayedWay } from './draft-canvas';
import { draftFileText, fitAllSizes, stampChanges } from './draft-edit';
import type { OpenedDraft } from './draft-file';
import { historyReducer, startHistory } from './draft-history';
import {
  FileIssueBar,
  FileMenu,
  SaveStateIcon,
  useDraftFile,
  useFileChoice,
  FileStart,
} from './editor-file';
import {
  END_PLACE_TEXT,
  END_PLACES,
  readEdgeStyle,
  readEndPlace,
  type EndPlace,
  readFocusLayout,
  readReadingMode,
  readReadingWidth,
  readSpacing,
  writeEdgeStyle,
  writeEndPlace,
  writeFocusLayout,
  writeReadingMode,
  writeReadingWidth,
  writeSpacing,
  type FocusLayout,
  forgetViewport,
} from './editor-view';
import { FocusDetail } from './focus-detail';
import { goTo, startTrail, type FocusTrail } from './focus-trail';
import { ImportDialog, ImportMenu, type ImportSource } from './import-dialog';
import { NodeSearchDialog } from './node-search-dialog';
import {
  backTo,
  choiceOfKey,
  choose,
  placeKept,
  playTo,
  startPlay,
  walkEdges,
  walkPlay,
  type Play,
} from './playtest';
import { clearRead, toggleRead, type ReadingMode } from './reading';
import { ReadingPanel } from './reading-panel';

/** How the places of the ends are drawn in the toolbar. */
const END_PLACE_ICON: Readonly<Record<EndPlace, React.ReactNode>> = {
  aligned: <EndsGlyph ys={[11, 11, 11]} />,
  free: <EndsGlyph ys={[6, 11, 8.5]} />,
};

/** Whether a key press belongs to a text being written, which has its own undo. */
const inText = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea, [contenteditable]') !== null;

/** How wide the reading's panel is at first, in rem, as its class `w-[28rem]` says. */
const READING_WIDTH_REM = 28;

/** The size of a rem, in pixels. */
/** How narrow the reading's panel is kept, in pixels, and how much of the canvas it takes at most. */
const READING_MIN_PX = 360;
const READING_MAX_SHARE = 0.8;

const remPx = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

/** Downloads a text file. */
const download = (text: string, name: string, type: string) => {
  saveBlob(new Blob([text], { type }), name);
};

/**
 * The draft for use outside the editor: as Mermaid diagrams, of the summaries only or of the whole
 * text, or as its own file, the one the editor saves.
 */
const ExportMenu = ({ draft, name }: { readonly draft: Draft; readonly name: string }) => {
  /** Whether the menu closes by an item chosen, not by Esc or a click outside. */
  const chose = React.useRef(false);
  return (
    <ToolbarMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant='ghost' size='icon-sm' aria-label='Export'>
              <IconDownload />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent sideOffset={6}>Export</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align='end'
        className='w-72'
        // After an item chosen the focus is not given back to the icon, whose tooltip would show
        // and stay; closed by Esc it is, so the keyboard keeps its place in the toolbar.
        onCloseAutoFocus={(event) => {
          if (chose.current) {
            chose.current = false;
            event.preventDefault();
          }
        }}
      >
        <DropdownMenuItem
          onSelect={() => {
            chose.current = true;
            download(toMermaid(draft, 'summaries'), 'story-draft.mmd', 'text/vnd.mermaid');
          }}
        >
          <IconSchema />
          <span className='flex flex-col'>
            Mermaid: shrnutí
            <span className='text-xs text-muted-foreground'>
              Uzly jen se shrnutím, volby s texty
            </span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            chose.current = true;
            download(toMermaid(draft, 'full'), 'story-draft-full.mmd', 'text/vnd.mermaid');
          }}
        >
          <IconFileText />
          <span className='flex flex-col'>
            Mermaid: celý obsah
            <span className='text-xs text-muted-foreground'>
              Uzly se shrnutím, poznámkou a textem segmentů
            </span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            chose.current = true;
            download(draftFileText(draft), name, 'application/json');
          }}
        >
          <IconBraces />
          <span className='flex flex-col'>
            Koncept (JSON)
            <span className='text-xs text-muted-foreground'>
              Jako {name}, s časem změny každého uzlu
            </span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </ToolbarMenu>
  );
};

/** „1 problém“, „3 problémy“, „5 problémů“. */
const problemsText = (count: number) =>
  `${count} ${czechPlural(count, 'problém', 'problémy', 'problémů')}`;

/**
 * How many problems the draft has, as a button that brings the first node with one to the middle
 * of the canvas; nothing when the draft is in order.
 */
const ProblemsIndicator = ({
  problems,
  onReveal,
}: {
  readonly problems: readonly NodeProblems[];
  readonly onReveal: (id: string) => void;
}) => {
  // A draft in order needs no word about it.
  if (problems.length === 0) {
    return null;
  }

  const list = problems
    .map(({ id, problems: kinds }) => {
      const text = kinds.map((kind) => PROBLEM_TEXT[kind]).join(', ');
      return id === undefined ? text : `${id}: ${text}`;
    })
    .join('\n');
  return (
    // Solid red, so a problem is not missed among the quiet tools around.
    <Button
      size='sm'
      className='bg-destructive font-semibold text-white hover:bg-destructive/85'
      title={`Ukázat první uzel s problémem.\n\n${list}`}
      onClick={() => {
        // A problem of the whole draft has no node to show.
        const first = problems.find((problem) => problem.id !== undefined)?.id;
        if (first !== undefined) {
          onReveal(first);
        }
      }}
    >
      <IconAlertTriangle /> {problemsText(problems.length)}
    </Button>
  );
};

/**
 * The editor over a draft file: the canvas, undo and redo, saving into the file and the detail of
 * a node.
 */
const Editor = ({
  file,
  error,
  onNew,
  onOpen,
  onSaveAs,
}: {
  readonly file: OpenedDraft;
  /** Why the last try to open or make another file failed. */
  readonly error: string | undefined;
  /** Both get what is not written yet written first. */
  readonly onNew: () => void;
  readonly onOpen: () => void;
  readonly onSaveAs: (draft: Draft) => void;
}) => {
  const [history, dispatch] = React.useReducer(historyReducer, file.draft, startHistory);
  /** The nodes walked in the detail; closed without one. */
  const [trail, setTrail] = React.useState<FocusTrail>();
  /** Where the detail opens; kept in this browser, it is no part of the draft. */
  const [focusLayout, setFocusLayout] = React.useState<FocusLayout>(readFocusLayout);
  /** How wide the detail floating over the graph is, in pixels; none while it is not there. */
  const [sideWidth, setSideWidth] = React.useState<number>();
  /** How wide the reading's panel was dragged, in pixels; none for its width at first. */
  const [readingWidth, setReadingWidth] = React.useState<number | undefined>(readReadingWidth);
  /** The room of the canvas the panels float over, and how wide it is, in pixels. */
  const stage = React.useRef<HTMLDivElement>(null);
  const [room, setRoom] = React.useState<number>();
  React.useEffect(() => {
    const element = stage.current;
    if (element === null) {
      return undefined;
    }

    setRoom(element.clientWidth);
    const observer = new ResizeObserver(() => {
      setRoom(element.clientWidth);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  /** The node open in the detail. */
  const focused = trail?.ids[trail.at];
  /**
   * The node in the panel beside the graph was opened by selecting it there, or found by the
   * search: the focus stays where it was, so P, Delete or Enter go on working on the graph.
   */
  const [quietOpening, setQuietOpening] = React.useState(false);
  /**
   * Opens a node in the detail; with another one open already, as in the panel beside the graph,
   * it walks on from it, so the way back stays.
   */
  const openNode = (id: string) => {
    setQuietOpening(false);
    setTrail((current) => (current === undefined ? startTrail(id) : goTo(current, id)));
  };

  /** Opens a node in the panel beside the graph, leaving the focus be; see `quietOpening`. */
  const showInPanel = (id: string) => {
    // The node open already stays as it was opened: the graph selects it after each step too.
    if (focused === id) {
      return;
    }

    setQuietOpening(true);
    setTrail((current) => (current === undefined ? startTrail(id) : goTo(current, id)));
  };

  /** An import about to replace the draft, in its dialog; closed without one. */
  const [importing, setImporting] = React.useState<ImportSource>();
  /** Whether the search through the nodes is open. */
  const [searching, setSearching] = React.useState(false);
  /** A play through the draft in the panel beside the canvas; closed without one. */
  const [play, setPlay] = React.useState<Play>();
  /**
   * Where the reading was before it went back or was moved to a node picked, to go back to: its
   * way on shows faded in the panel. Undefined while there is no such place.
   */
  const [left, setLeft] = React.useState<Play>();
  /** The reading moved to `next`, the place it left kept as `placeKept` says; closed without it. */
  const movePlay = (next: Play | undefined, how: 'read' | 'jump') => {
    setLeft(
      play === undefined || next === undefined ? undefined : placeKept(play, next, left, how),
    );
    setPlay(next);
  };

  /** What the reading shows of the nodes; kept in this browser, it is no part of the draft. */
  const [readingMode, setReadingMode] = React.useState<ReadingMode>(readReadingMode);
  const draft = history.present;
  const walk = React.useMemo(
    () => (play === undefined ? undefined : walkPlay(draft, play)),
    [draft, play],
  );
  const played = React.useMemo<PlayedWay | undefined>(
    () =>
      walk === undefined
        ? undefined
        : { nodes: new Set(walk.nodes.map((node) => node.id)), choices: walkEdges(walk) },
    [walk],
  );
  /** The node the play stands on, which the canvas brings to the middle at every step. */
  const playing = walk?.nodes.at(-1)?.id;
  /**
   * Whether the detail beside the graph and the reading's panel are both open, joined into one panel
   * with a line between them.
   */
  const joined = play !== undefined && sideWidth !== undefined;
  /**
   * How far the reading panel's left edge is from its right one, in pixels, where the detail joins
   * it; 1 rem from the window's edge is added where it is used.
   */
  const readingRight = Math.min(
    readingWidth ?? READING_WIDTH_REM * remPx(),
    // A width dragged in a wider window leaves some of the graph in this one.
    room === undefined ? Infinity : Math.max(READING_MIN_PX, room * READING_MAX_SHARE),
  );
  /**
   * How much of the canvas on the right the floating panels cover, in pixels: the play's, and the
   * detail joined left of it, with a gap of 1 rem from the window's edge and from the graph.
   */
  const rightInset = (() => {
    const playInset = play === undefined ? 0 : readingRight + 2 * remPx();
    return sideWidth === undefined
      ? playInset
      : (play === undefined ? remPx() : playInset - remPx()) + sideWidth + remPx();
  })();
  /** The node the story starts at, where „Číst“ starts. */
  const start = startsOf(draft)[0]?.id;
  // What another program wrote into the file is one step of the history, with its own times.
  const load = React.useCallback((loaded: Draft) => {
    dispatch({ type: 'change', draft: loaded, at: Date.now() });
  }, []);
  const saving = useDraftFile(file, draft, load);
  /**
   * The file written up to the last change, then `then`; not when the author is to choose first
   * or the write failed, which the bar over the canvas says.
   */
  const afterFlush = (then: () => void) => () => {
    void saving.flush().then((flushed) => {
      if (flushed === 'done') {
        then();
      }
    });
  };

  // A new version takes the whole draft, so it goes even when the file could not be written; a
  // write first would also use up the click the browser's file picker needs.
  const saveAs = () => {
    onSaveAs(draft);
  };

  // Another page of the admin: the change waiting for its moment is written first, and when it
  // cannot be, as the file changed meanwhile or is gone, the author is asked.
  useBlocker({
    shouldBlockFn: async () =>
      (await saving.flush()) !== 'done' &&
      !window.confirm('Změna konceptu není zapsaná v souboru. Odejít a zahodit ji?'),
    enableBeforeUnload: false,
  });

  const canvas = React.useRef<DraftCanvasHandle>(null);
  /** How far apart the cards are; kept in this browser, it is no part of the draft. */
  const [spacing, setSpacing] = React.useState<Spacing>(readSpacing);
  /** How the arrows are drawn; kept in this browser too. */
  const [edgeStyle, setEdgeStyle] = React.useState<EdgeStyle>(readEdgeStyle);
  const [endPlace, setEndPlace] = React.useState(readEndPlace);
  const problems = React.useMemo(() => draftProblems(draft), [draft]);
  const change = (next: Draft, field?: string) => {
    dispatch({
      type: 'change',
      // Each node changed keeps when; a redo or an undo brings back the times it had.
      draft: stampChanges(draft, next, new Date().toISOString()),
      ...(field === undefined ? {} : { field }),
      at: Date.now(),
    });
  };

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }

      // Inside a text its own undo goes first; the draft's steps are for the rest.
      if (!(event.metaKey || event.ctrlKey) || inText(event.target)) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        event.preventDefault();
        dispatch({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  /** The node the play stood on at the last step; nothing before a play starts. */
  const playedBefore = React.useRef<string>(undefined);
  // A play that starts brings its node close enough to read; each step on keeps the zoom the author
  // chose, so a choice taken only moves the view.
  React.useEffect(() => {
    const walking = playedBefore.current !== undefined;
    playedBefore.current = playing;
    if (playing !== undefined) {
      canvas.current?.reveal(playing, { keepZoom: walking });
    }
  }, [playing]);

  /** Whether the floating detail is measured, so the room it leaves is known. */
  const sideShown = sideWidth !== undefined;
  /** Whether the floating detail was there the last time the effect below ran. */
  const sideShownBefore = React.useRef(false);
  // The node open in the floating detail is selected on the graph and brought to the middle of the
  // room the panel leaves, as it opens or walks on; not as it is dragged wider.
  React.useEffect(() => {
    const appeared = sideShown && !sideShownBefore.current;
    sideShownBefore.current = sideShown;
    // A node opened by selecting it is where the author clicked: the view stays.
    if (
      focusLayout === 'side' &&
      sideShown &&
      focused !== undefined &&
      (appeared || canvas.current?.selectedNode() !== focused)
    ) {
      canvas.current?.reveal(focused);
    }
  }, [focusLayout, sideShown, focused]);

  // P reads from the node selected, or from the start; during a reading 1–9 take a choice,
  // Backspace steps back, R marks the node reached read and Esc ends it. Not while writing, nor
  // over the detail in a dialog or the import, which have their own keys; the panel beside the
  // graph leaves the graph's keys working.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        inText(event.target) ||
        (trail !== undefined && focusLayout !== 'side') ||
        importing !== undefined
      ) {
        return;
      }

      if (play !== undefined && walk !== undefined) {
        const reached = walk.nodes.at(-1);
        const chosen = choiceOfKey(draft, walk, event.code);
        // As `movePlay` does; it is made anew at each render, so not called from here.
        const move = (next: Play) => {
          setLeft(placeKept(play, next, left, 'read'));
          setPlay(next);
        };

        if (event.key === 'Escape') {
          setPlay(undefined);
          setLeft(undefined);
          return;
        }

        if (chosen !== undefined) {
          event.preventDefault();
          move(choose(play, walk, chosen));
          return;
        }

        if (event.key === 'Backspace' && walk.nodes.length > 1) {
          event.preventDefault();
          move(backTo(play, walk, walk.nodes.length - 2));
          return;
        }

        if (event.key.toLowerCase() === 'r' && reached !== undefined) {
          event.preventDefault();
          // Being read is no change of the node's content: no time of change to stamp.
          dispatch({
            type: 'change',
            draft: toggleRead(draft, reached.id, new Date().toISOString()),
            at: Date.now(),
          });
          return;
        }
      }

      if (event.key.toLowerCase() === 'p') {
        const from = canvas.current?.selectedNode() ?? start;
        const next = from === undefined ? undefined : startPlay(draft, from);
        if (next !== undefined) {
          event.preventDefault();
          setLeft(play === undefined ? undefined : placeKept(play, next, left, 'jump'));
          setPlay(next);
        }
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [draft, start, play, left, walk, trail, focusLayout, importing]);

  // ⌘K opens the search through the nodes, while writing too; not over the detail in a dialog or
  // the import, which cover the graph the search shows a node on.
  /** An empty draft, where the search has nothing to find; its magnifier is off too. */
  const nothingToFind = draft.nodes.length === 0;
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== 'k' ||
        (trail !== undefined && focusLayout !== 'side') ||
        importing !== undefined ||
        nothingToFind
      ) {
        return;
      }

      event.preventDefault();
      setSearching(true);
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [trail, focusLayout, importing, nothingToFind]);

  /** A node picked on the graph or found by the search, during a play, moves the play there. */
  const playThere = (id: string) => {
    if (play !== undefined && walk !== undefined && id !== playing) {
      movePlay(playTo(draft, play, walk, id) ?? play, 'jump');
    }
  };

  return (
    <div className='flex h-full flex-col'>
      {/* In the column, so the canvas under it shrinks instead of the page scrolling. */}
      {error !== undefined && (
        <p className='border-b px-4 py-1.5 text-sm text-destructive'>{error}</p>
      )}
      <FileIssueBar
        issue={saving.issue}
        failure={saving.failure}
        needsPermission={saving.needsPermission}
        onAllowWrite={saving.allowWrite}
        onLoad={saving.loadFromDisk}
        onOverwrite={saving.overwrite}
        onSaveAs={saveAs}
      />
      <div ref={stage} className='relative min-h-0 flex-1'>
        <DraftCanvas
          ref={canvas}
          viewKey={file.handle.name}
          draft={draft}
          spacing={SPACING_FACTOR[spacing]}
          smoothEdges={edgeStyle === 'smooth'}
          alignEnds={endPlace === 'aligned'}
          played={played}
          // The node the play stands on, or the one open in the floating detail, is brought to
          // the middle of the room the panels leave.
          rightInset={rightInset}
          onChange={change}
          onOpen={openNode}
          onPick={playThere}
          // With the detail floating beside the graph, the node selected is the node open in it:
          // one click, an arrow key or a card drawn out opens it, no Enter needed.
          onSelectNode={(id) => {
            if (focusLayout === 'side' && trail !== undefined && id !== undefined) {
              showInPanel(id);
            }
          }}
        />
        {/* The draft's file and its menu on the left, the tools on the right; on a narrow canvas
          the tools wrap under them, so neither covers the other. Only the bars catch the mouse,
          and one menu of the two is open at a time. */}
        <ToolbarMenus>
          <div className='pointer-events-none absolute inset-x-4 top-4 z-10 flex flex-wrap items-start justify-between gap-2'>
            <GraphToolbar label='Soubor konceptu' className='max-w-full whitespace-nowrap'>
              <FileMenu
                name={file.handle.name}
                onNew={afterFlush(onNew)}
                onOpen={afterFlush(onOpen)}
                onSaveAs={saveAs}
              />
              <span className='flex min-w-0 items-center gap-4 overflow-hidden px-2'>
                <span className='truncate'>
                  {nodesText(draft.nodes.length)} v{' '}
                  <code className='text-foreground'>{file.handle.name}</code>
                </span>
                <SaveStateIcon state={saving.state} />
              </span>
            </GraphToolbar>
            <GraphToolbar label='Nástroje editoru' className='ml-auto max-w-full overflow-x-auto'>
              <Hint
                text={
                  <>
                    Hledat uzel podle id, shrnutí nebo textu<Kbd>⌘K</Kbd>
                  </>
                }
              >
                <Button
                  variant='ghost'
                  size='icon-sm'
                  disabled={nothingToFind}
                  onClick={() => {
                    setSearching(true);
                  }}
                  aria-label='Hledat uzel'
                >
                  <IconSearch />
                </Button>
              </Hint>
              <ToolbarSeparator />
              <ProblemsIndicator
                problems={problems}
                onReveal={(id) => {
                  canvas.current?.reveal(id);
                }}
              />
              {/* The indicator shows only with a problem; without one its line would double. */}
              {problems.length > 0 && <ToolbarSeparator />}
              <ToolbarSegments
                name='Rozestupy'
                options={SPACINGS}
                texts={SPACING_TEXT}
                icons={SPACING_ICON}
                value={spacing}
                onChange={(next) => {
                  setSpacing(next);
                  writeSpacing(next);
                }}
              />
              <ToolbarSeparator />
              <ToolbarSegments
                name='Šipky'
                options={EDGE_STYLES}
                texts={EDGE_STYLE_TEXT}
                icons={EDGE_STYLE_ICON}
                value={edgeStyle}
                onChange={(next) => {
                  setEdgeStyle(next);
                  writeEdgeStyle(next);
                }}
              />
              <ToolbarSeparator />
              <ToolbarSegments
                name='Konce'
                options={END_PLACES}
                texts={END_PLACE_TEXT}
                icons={END_PLACE_ICON}
                value={endPlace}
                onChange={(next) => {
                  setEndPlace(next);
                  writeEndPlace(next);
                }}
              />
              <ToolbarSeparator />
              <Hint
                text={
                  // One span, so the tooltip's flex row doesn't break the sentence around the key.
                  <span>
                    Číst příběh od začátku. <Kbd>P</Kbd> na vybraném uzlu čte od něj.
                  </span>
                }
              >
                <Button
                  // Filled while a reading is on; a click then starts it anew, so it is no
                  // switch. With the filled button's hover, not the ghost's, which would dim it.
                  variant={play === undefined ? 'ghost' : 'default'}
                  size='sm'
                  disabled={start === undefined}
                  onClick={() => {
                    movePlay(start === undefined ? undefined : startPlay(draft, start), 'jump');
                  }}
                >
                  <IconBook /> Číst
                </Button>
              </Hint>
              <ToolbarSeparator />
              <ImportMenu onImport={setImporting} />
              <ExportMenu draft={draft} name={file.handle.name} />
              <ToolbarSeparator />
              <Button
                variant='ghost'
                size='sm'
                disabled={draft.nodes.every((node) => node.size === undefined)}
                onClick={() => {
                  change(fitAllSizes(draft));
                }}
                title='Vrátit všem kartám velikost podle obsahu, jako dvojklik na roh každé karty'
              >
                <IconArrowsDiagonalMinimize2 /> Reset velikosti
              </Button>
              <ToolbarSeparator />
              <Button
                variant='ghost'
                size='icon-sm'
                disabled={history.past.length === 0}
                onClick={() => dispatch({ type: 'undo' })}
                title='Zpět (⌘Z)'
                aria-label='Zpět'
              >
                <IconArrowBackUp />
              </Button>
              <Button
                variant='ghost'
                size='icon-sm'
                disabled={history.future.length === 0}
                onClick={() => dispatch({ type: 'redo' })}
                title='Znovu (⇧⌘Z)'
                aria-label='Znovu'
              >
                <IconArrowForwardUp />
              </Button>
            </GraphToolbar>
          </div>
        </ToolbarMenus>
        {/* Floats over the canvas, under the tools, as the canvas goes on behind it. */}
        {play !== undefined && walk !== undefined && (
          <ReadingPanel
            // Joined to the detail on its left, whose edge is the line between them.
            className={cn(
              'absolute top-[4.25rem] right-4 bottom-4 z-10',
              joined && 'rounded-l-none',
            )}
            draft={draft}
            play={play}
            walk={walk}
            mode={readingMode}
            onMode={(next) => {
              setReadingMode(next);
              writeReadingMode(next);
            }}
            left={left}
            onPlay={(next) => {
              movePlay(next, 'read');
            }}
            onToggleRead={(id) => {
              change(toggleRead(draft, id, new Date().toISOString()));
            }}
            onClearRead={() => {
              change(clearRead(draft));
            }}
            onRestart={() => {
              movePlay(
                startPlay(draft, walk.nodes[0]?.id ?? play.start) ??
                  (start === undefined ? undefined : startPlay(draft, start)),
                'read',
              );
            }}
            onEdit={openNode}
            onClose={() => {
              movePlay(undefined, 'read');
            }}
            width={readingWidth === undefined && room === undefined ? undefined : readingRight}
            onWidth={(width, done) => {
              setReadingWidth(width);
              if (done) {
                writeReadingWidth(width);
              }
            }}
          />
        )}
        <NodeSearchDialog
          draft={draft}
          open={searching}
          onOpenChange={setSearching}
          onPick={(id) => {
            // Selected and brought to the middle, so Enter opens it; the panel beside the graph
            // and a play go to it too.
            canvas.current?.reveal(id);
            if (trail !== undefined && focusLayout === 'side') {
              showInPanel(id);
            }

            playThere(id);
          }}
        />
        <ImportDialog
          source={importing}
          fileName={file.handle.name}
          nodes={draft.nodes.length}
          onReplace={(imported) => {
            // One step of the history, written into this file as any change; undo takes it back.
            // The times of change a draft brings stay; only nodes without one get the time now.
            const now = new Date().toISOString();
            setTrail(undefined);
            dispatch({
              type: 'change',
              draft: {
                ...imported,
                nodes: imported.nodes.map((node) =>
                  node.updatedAt === undefined ? { ...node, updatedAt: now } : node,
                ),
              },
              at: Date.now(),
            });
            // The imported draft may lie anywhere: it is fitted in, not left where the view was.
            forgetViewport();
            canvas.current?.fitNext();
            setImporting(undefined);
          }}
          onCancel={() => {
            setImporting(undefined);
          }}
        />
        <FocusDetail
          // Floats over the canvas under the tools, as the reading's panel does; when both are open,
          // joined to it on its right, without a gap, as one panel with a line between. A drag of
          // its edge past its own bounds widens or narrows the reading's panel too.
          className={cn(
            'absolute top-[4.25rem] bottom-4 z-10',
            joined && 'rounded-r-none border-r-0',
          )}
          sideRight={play === undefined ? '1rem' : `calc(1rem + ${readingRight}px)`}
          beside={
            joined
              ? {
                  width: readingRight,
                  onWidth: (width, done) => {
                    setReadingWidth(width);
                    if (done) {
                      writeReadingWidth(width);
                    }
                  },
                }
              : undefined
          }
          onSideWidth={setSideWidth}
          draft={draft}
          trail={trail}
          onTrail={(next) => {
            setQuietOpening(false);
            setTrail(next);
          }}
          takeFocus={focusLayout !== 'side' || !quietOpening}
          onChange={change}
          layout={focusLayout}
          onLayout={(next) => {
            setFocusLayout(next);
            writeFocusLayout(next);
          }}
        />
      </div>
    </div>
  );
};

/**
 * The story editor: the draft is written into a file on the author's disk, and turned into the
 * script later, as `docs/story-draft.md` says.
 */
export const EditorPage = () => {
  const choice = useFileChoice();
  if (choice.file === undefined) {
    return (
      <FileStart
        error={choice.error}
        last={choice.last}
        checking={choice.checking}
        onNew={() => void choice.create()}
        onOpen={() => void choice.open()}
        onGoOn={(handle) => void choice.goOn(handle)}
      />
    );
  }

  const { handle } = choice.file;
  return (
    <Editor
      // Another file, another history: undo does not reach into the file open before.
      key={choice.opened}
      file={choice.file}
      error={choice.error}
      onNew={() => void choice.create()}
      onOpen={() => void choice.open()}
      onSaveAs={(draft) => void choice.saveAs(draft, handle)}
    />
  );
};
