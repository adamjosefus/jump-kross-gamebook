import {
  IconAlertTriangle,
  IconArrowsDiagonalMinimize2,
  IconArrowBackUp,
  IconArrowForwardUp,
  IconBraces,
  IconDeviceGamepad2,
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { saveBlob } from '@/features/admin/download';
import { Hint } from '@/features/admin/tool-hint';
import {
  GraphToolbar,
  ToolbarMenu,
  ToolbarMenus,
  ToolbarPicker,
  ToolbarSeparator,
} from '@/features/story/graph-toolbar';
import {
  EDGE_STYLE_TEXT,
  EDGE_STYLES,
  parseEdgeStyle,
  parseSpacing,
  SPACING_FACTOR,
  SPACING_TEXT,
  SPACINGS,
  type EdgeStyle,
  type Spacing,
} from '@/features/story/graph-view';
import { czechPlural } from '@/lib/czech-plural';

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
  readEdgeStyle,
  readFocusLayout,
  readSpacing,
  writeEdgeStyle,
  writeFocusLayout,
  writeSpacing,
  type FocusLayout,
} from './editor-view';
import { FocusDetail } from './focus-detail';
import { goTo, startTrail, type FocusTrail } from './focus-trail';
import { ImportDialog, ImportMenu, type ImportSource } from './import-dialog';
import { NodeSearchDialog } from './node-search-dialog';
import { playTo, startPlay, walkEdges, walkPlay, type Play } from './playtest';
import { PlaytestPanel, PlayWayBar } from './playtest-panel';

/** Whether a key press belongs to a text being written, which has its own undo. */
const inText = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea, [contenteditable]') !== null;

/** How much of the canvas the floating panel of a play covers on the right, in rem. */
const PANEL_INSET_REM = 25;

/** The size of a rem, in pixels. */
const remPx = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

/** Downloads a text file. */
const download = (text: string, name: string, type: string) => {
  saveBlob(new Blob([text], { type }), name);
};

/**
 * The draft for use outside the editor: as Mermaid diagrams, of the summaries only or of the whole
 * text, or as its own file, the one the editor saves.
 */
const ExportMenu = ({ draft, name }: { readonly draft: Draft; readonly name: string }) => (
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
      // The focus is not given back to the icon, whose tooltip would show and stay.
      onCloseAutoFocus={(event) => {
        event.preventDefault();
      }}
    >
      <DropdownMenuItem
        onSelect={() => {
          download(toMermaid(draft, 'summaries'), 'story-draft.mmd', 'text/vnd.mermaid');
        }}
      >
        <IconSchema />
        <span className='flex flex-col'>
          Mermaid: shrnutí
          <span className='text-xs text-muted-foreground'>Uzly jen se shrnutím, volby s texty</span>
        </span>
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => {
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
    setQuietOpening(true);
    setTrail((current) => (current === undefined ? startTrail(id) : goTo(current, id)));
  };

  /** An import about to replace the draft, in its dialog; closed without one. */
  const [importing, setImporting] = React.useState<ImportSource>();
  /** Whether the search through the nodes is open. */
  const [searching, setSearching] = React.useState(false);
  /** A play through the draft in the panel beside the canvas; closed without one. */
  const [play, setPlay] = React.useState<Play>();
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
   * How much of the canvas on the right the floating panels cover, in pixels: the play's, and the
   * detail left of it, each with a gap of 1 rem.
   */
  const rightInset = (() => {
    const playInset = play === undefined ? 0 : PANEL_INSET_REM * remPx();
    return sideWidth === undefined
      ? playInset
      : (play === undefined ? remPx() : playInset) + sideWidth + remPx();
  })();
  /** The node the story starts at, where „Hrát“ starts. */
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

  React.useEffect(() => {
    if (playing !== undefined) {
      canvas.current?.reveal(playing);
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

  // P plays from the node selected, or from the start; Esc ends the play. Not while writing, nor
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

      if (event.key === 'Escape' && play !== undefined) {
        setPlay(undefined);
        return;
      }

      if (event.key.toLowerCase() === 'p') {
        const from = canvas.current?.selectedNode() ?? start;
        const next = from === undefined ? undefined : startPlay(draft, from);
        if (next !== undefined) {
          event.preventDefault();
          setPlay(next);
        }
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [draft, start, play, trail, focusLayout, importing]);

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
      setPlay(playTo(draft, play, walk, id) ?? play);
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
      <div className='relative min-h-0 flex-1'>
        <DraftCanvas
          ref={canvas}
          draft={draft}
          spacing={SPACING_FACTOR[spacing]}
          smoothEdges={edgeStyle === 'smooth'}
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
              <Hint text='Hledat uzel podle id, shrnutí nebo textu (⌘K)'>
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
              <ProblemsIndicator
                problems={problems}
                onReveal={(id) => {
                  canvas.current?.reveal(id);
                }}
              />
              <ToolbarPicker
                name='Rozestupy'
                options={SPACINGS}
                texts={SPACING_TEXT}
                value={spacing}
                parse={parseSpacing}
                onChange={(next) => {
                  setSpacing(next);
                  writeSpacing(next);
                }}
              />
              <ToolbarPicker
                name='Šipky'
                options={EDGE_STYLES}
                texts={EDGE_STYLE_TEXT}
                value={edgeStyle}
                parse={parseEdgeStyle}
                onChange={(next) => {
                  setEdgeStyle(next);
                  writeEdgeStyle(next);
                }}
              />
              <Hint text='Hrát příběh od začátku. P na vybraném uzlu hraje od něj.'>
                <Button
                  variant='ghost'
                  size='icon-sm'
                  disabled={start === undefined}
                  onClick={() => {
                    setPlay(start === undefined ? undefined : startPlay(draft, start));
                  }}
                  aria-label='Hrát'
                >
                  <IconDeviceGamepad2 />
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
        {play !== undefined && walk !== undefined && walk.nodes.length > 0 && (
          <div
            className='pointer-events-none absolute bottom-4 left-4 z-10 flex justify-center'
            style={{ right: rightInset }}
          >
            <PlayWayBar play={play} walk={walk} onPlay={setPlay} />
          </div>
        )}
        {/* Floats over the canvas, under the tools, as the canvas goes on behind it. */}
        {play !== undefined && walk !== undefined && (
          <PlaytestPanel
            className='absolute top-[4.25rem] right-4 bottom-4 z-10'
            play={play}
            walk={walk}
            onPlay={setPlay}
            onRestart={() => {
              setPlay(
                startPlay(draft, walk.nodes[0]?.id ?? play.start) ??
                  (start === undefined ? undefined : startPlay(draft, start)),
              );
            }}
            onEdit={openNode}
            onClose={() => {
              setPlay(undefined);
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
            canvas.current?.fitNext();
            setImporting(undefined);
          }}
          onCancel={() => {
            setImporting(undefined);
          }}
        />
        <FocusDetail
          // Floats over the canvas under the tools, as the play's panel does, left of it when
          // both are open.
          className='absolute top-[4.25rem] bottom-4 z-10'
          sideRight={play === undefined ? '1rem' : `${PANEL_INSET_REM}rem`}
          onSideWidth={setSideWidth}
          draft={draft}
          trail={trail}
          onTrail={(next) => {
            setQuietOpening(false);
            setTrail(next);
          }}
          takeFocus={!quietOpening}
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
