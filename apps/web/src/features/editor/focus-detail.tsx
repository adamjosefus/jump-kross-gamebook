import {
  IconAppWindow,
  IconArrowLeft,
  IconArrowRight,
  IconLayoutSidebarRight,
  IconMaximize,
  IconX,
  type Icon,
} from '@tabler/icons-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

import type { Draft } from './draft';
import { removeNode } from './draft-edit';
import { readFocusWidth, writeFocusWidth, type FocusLayout } from './editor-view';
import { goTo, renameInTrail, step, type FocusTrail } from './focus-trail';
import { FocusView } from './focus-view';

export interface FocusDetailProps {
  readonly draft: Draft;
  /** Closed without a trail. */
  readonly trail: FocusTrail | undefined;
  readonly onTrail: (trail: FocusTrail | undefined) => void;
  /** `field` names what was typed into, so the keystrokes into one field make one step. */
  readonly onChange: (draft: Draft, field?: string) => void;
  readonly layout: FocusLayout;
  /** Another layout chosen in the header. */
  readonly onLayout: (layout: FocusLayout) => void;
  /**
   * How wide the floating panel is, in pixels, as it opens, is dragged or the window changes;
   * none once it is gone, as in the other layouts.
   */
  readonly onSideWidth?: (width: number | undefined) => void;
  /** Where the floating panel is placed over the graph, but for its right edge; see `sideRight`. */
  readonly className?: string;
  /**
   * How far the floating panel's right edge is from the graph's, as a CSS length, as when the
   * reading's panel is open beside it; its width is kept within the room left of that edge.
   */
  readonly sideRight?: string;
  /**
   * The reading's panel joined on the right of the panel beside the graph, which a drag of its
   * edge widens or narrows once the detail cannot.
   */
  readonly beside?: BesidePanel | undefined;
  /**
   * Whether the node opened takes the focus into its text; not one selected on the graph, which
   * opens in the panel beside it, so the graph's keys go on working. Takes it by default.
   */
  readonly takeFocus?: boolean;
}

/** The layouts as the header offers them, in the order of how much of the screen they take. */
const LAYOUTS: readonly {
  readonly layout: FocusLayout;
  readonly icon: Icon;
  readonly text: string;
}[] = [
  { layout: 'side', icon: IconLayoutSidebarRight, text: 'Panel vedle grafu' },
  { layout: 'dialog', icon: IconAppWindow, text: 'Okno nad grafem' },
  { layout: 'fullscreen', icon: IconMaximize, text: 'Celá obrazovka' },
];

/** Where an Esc belongs to a field inside: giving up the id written, or closing the note. */
const OWN_ESCAPE = 'input[aria-label="Id uzlu"], .cm-divider-note-popover';

/** What is open over the page and takes an Esc for itself: a dialog, a menu or a popover. */
const OPEN_OVER =
  '[role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]';

/** The panel beside the graph at first, in rem: the column of text with its gutters. */
const SIDE_WIDTH_REM = 28;

/** How narrow the panel beside the graph goes, in pixels: about the player's phone. */
const SIDE_MIN_PX = 360;

/** How much of the room beside the canvas the panel may take at most; the graph keeps the rest. */
const SIDE_MAX_SHARE = 0.8;

/** How much of that room the panel takes at most before it was dragged wider. */
const SIDE_FIRST_MAX_SHARE = 0.6;

/**
 * How much of the graph's width the detail and the reading's panel joined to it take at most
 * together, when a drag of the detail's edge widens both.
 */
const JOINED_MAX_SHARE = 0.9;

/** A panel joined to the right of the one dragged, which takes up what that one cannot. */
export interface BesidePanel {
  /** Its width now, in pixels. */
  readonly width: number;
  /** Its width as the drag sets it; `done` once the drag ends, to keep it. */
  readonly onWidth: (width: number, done: boolean) => void;
}

/** How far one press of an arrow key moves the panel's edge, in pixels. */
const SIDE_KEY_STEP_PX = 32;

/**
 * The left edge of a panel floating beside the graph, to drag it wider or narrower; arrow keys
 * move it too, and a double click brings back the width it has at first. The detail and the
 * reading's panel use it, and keep the width in this browser.
 */
export const SideResizeHandle = ({
  panel,
  onWidth,
  beside,
}: {
  readonly panel: React.RefObject<HTMLElement | null>;
  /** None for the width at first; `done` once the drag ends, to keep it. */
  readonly onWidth: (width: number | undefined, done: boolean) => void;
  /**
   * The panel joined on the right: once this one is as wide or as narrow as it may be, a drag
   * goes on widening or narrowing that one.
   */
  readonly beside?: BesidePanel | undefined;
}) => {
  /**
   * Where the drag started: the pointer, the panel's width then and the room it had, and the
   * width of the panel beside.
   */
  const start = React.useRef<{
    readonly x: number;
    readonly width: number;
    readonly room: number;
    readonly beside: number | undefined;
  }>(undefined);
  /** The width the drag gave the panel beside, kept when it ends. */
  const besideWidth = React.useRef<number>(undefined);
  /** Whether the pointer moved the edge since; a click alone keeps no width. */
  const moved = React.useRef(false);

  /** The room from the left of the graph to the panel's right edge, which stays in place. */
  const roomNow = () => {
    const own = panel.current?.getBoundingClientRect();
    const around = panel.current?.parentElement?.getBoundingClientRect();
    return own === undefined || around === undefined
      ? Number.POSITIVE_INFINITY
      : own.right - around.left;
  };

  /** The width within what the panel may take of the room around it. */
  const clamp = (width: number, room = roomNow()) =>
    Math.round(Math.max(SIDE_MIN_PX, Math.min(width, room * SIDE_MAX_SHARE)));

  const current = () => panel.current?.offsetWidth ?? SIDE_MIN_PX;
  return (
    <div
      role='separator'
      aria-orientation='vertical'
      aria-label='Šířka panelu'
      title='Táhnout pro změnu šířky, dvojklik vrátí výchozí'
      tabIndex={0}
      // Over the border, a little to either side, so it is easy to hit; a line shows under the
      // pointer and while dragged.
      className='group/resize absolute inset-y-0 -left-1.5 z-20 w-3 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors hover:after:bg-primary/60 focus-visible:after:bg-primary data-[dragging]:after:bg-primary'
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }

        // No text selected on the way.
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.dataset['dragging'] = '';
        start.current = {
          x: event.clientX,
          width: current(),
          room: roomNow(),
          beside: beside?.width,
        };
        besideWidth.current = undefined;
        moved.current = false;
      }}
      onPointerMove={(event) => {
        if (start.current === undefined) {
          return;
        }

        if (event.clientX === start.current.x && !moved.current) {
          return;
        }

        moved.current = true;
        // The edge is on the left: the pointer going left widens the panel.
        const wanted = start.current.width + start.current.x - event.clientX;
        // Within the room it had as the drag started, as the panel beside may take some since.
        const own = clamp(wanted, start.current.room);
        onWidth(own, false);
        if (beside !== undefined && start.current.beside !== undefined) {
          // What this panel cannot take or give up, the one beside does, within its own bounds
          // and the share of the graph both may take.
          const around = panel.current?.parentElement?.getBoundingClientRect().width;
          const most =
            around === undefined ? Number.POSITIVE_INFINITY : around * JOINED_MAX_SHARE - own;
          const next = Math.round(
            Math.max(SIDE_MIN_PX, Math.min(start.current.beside + wanted - own, most)),
          );
          besideWidth.current = next;
          beside.onWidth(next, false);
        }
      }}
      onLostPointerCapture={(event) => {
        delete event.currentTarget.dataset['dragging'];
        // Kept only once dragged: a click alone, as the first of a double click, leaves the
        // width the panel has at first.
        if (start.current !== undefined && moved.current) {
          onWidth(current(), true);
          if (besideWidth.current !== undefined && besideWidth.current !== start.current.beside) {
            beside?.onWidth(besideWidth.current, true);
          }
        }

        start.current = undefined;
      }}
      onDoubleClick={() => {
        onWidth(undefined, true);
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          const by = event.key === 'ArrowLeft' ? SIDE_KEY_STEP_PX : -SIDE_KEY_STEP_PX;
          onWidth(clamp(current() + by), true);
        }
      }}
    />
  );
};

/** The node a step back or forth along the trail, while it is still in the draft. */
const neighbour = (draft: Draft, trail: FocusTrail | undefined, by: -1 | 1) => {
  const id = trail?.ids[trail.at + by];
  return id === undefined
    ? undefined
    : draft.nodes.find((candidate) => {
        return candidate.id === id;
      });
};

/**
 * The header over the detail: the way back and forth along the nodes walked, which node is open,
 * the layouts to choose from and the cross that closes it.
 */
const DetailHeader = ({
  id,
  title: Title,
  draft,
  trail,
  onTrail,
  layout,
  onLayout,
  idEditor,
}: {
  readonly id: string;
  /** The node's id as its tag, with a pencil to write it over, in place of a title. */
  readonly idEditor: React.ReactNode;
  /** The heading's element: the dialog's title, which names it to a screen reader. */
  readonly title: React.ElementType<{
    readonly className?: string;
    readonly children: React.ReactNode;
  }>;
  readonly draft: Draft;
  readonly trail: FocusTrail | undefined;
  readonly onTrail: (trail: FocusTrail | undefined) => void;
  readonly layout: FocusLayout;
  readonly onLayout: (layout: FocusLayout) => void;
}) => {
  const previous = neighbour(draft, trail, -1);
  const next = neighbour(draft, trail, 1);
  return (
    <header className='flex h-12 shrink-0 items-center gap-1 border-b px-2'>
      <Button
        variant='ghost'
        size='icon'
        disabled={previous === undefined}
        title={previous === undefined ? 'Zpět (⌘[)' : `Zpět na uzel ${previous.id} (⌘[)`}
        aria-label='Zpět'
        onClick={() => {
          onTrail(trail && step(trail, -1));
        }}
      >
        <IconArrowLeft />
      </Button>
      <Button
        variant='ghost'
        size='icon'
        disabled={next === undefined}
        title={next === undefined ? 'Vpřed (⌘])' : `Vpřed na uzel ${next.id} (⌘])`}
        aria-label='Vpřed'
        onClick={() => {
          onTrail(trail && step(trail, 1));
        }}
      >
        <IconArrowRight />
      </Button>
      {/* Named for a screen reader; the id shows as its tag, to write over by its pencil. */}
      <Title className='sr-only'>Uzel {id}</Title>
      <div className='ml-2 min-w-0 flex-1'>{idEditor}</div>
      <div
        role='group'
        aria-label='Zobrazení detailu'
        className='ml-auto flex items-center gap-0.5'
      >
        {LAYOUTS.map(({ layout: option, icon: OptionIcon, text }) => (
          <Button
            key={option}
            variant={option === layout ? 'secondary' : 'ghost'}
            size='icon'
            title={text}
            aria-label={text}
            aria-pressed={option === layout}
            onClick={() => {
              onLayout(option);
            }}
          >
            <OptionIcon />
          </Button>
        ))}
      </div>
      <span className='mx-1 h-5 w-px bg-border' aria-hidden />
      <Button
        variant='ghost'
        size='icon'
        title='Zavřít (Esc)'
        aria-label='Zavřít'
        onClick={() => {
          onTrail(undefined);
        }}
      >
        <IconX />
      </Button>
    </header>
  );
};

/**
 * A node to read and write at ease: where the story comes from, its text, and where it goes. It
 * opens in one of three layouts, chosen in its header: a large window over the graph, the whole
 * screen, or a panel beside the graph, which stays at hand to click through. Opening a neighbour
 * walks on, and ⌘[ and ⌘] go back and forth along the way walked, as a browser does, or Notion's
 * peek at a row; the arrows in the header do too. It closes by the cross or Esc.
 */
export const FocusDetail = ({
  draft,
  trail,
  onTrail,
  onChange,
  layout,
  onLayout,
  onSideWidth,
  className,
  sideRight = '0px',
  beside,
  takeFocus = true,
}: FocusDetailProps) => {
  const id = trail?.ids[trail.at];
  const node = draft.nodes.find((candidate) => {
    return candidate.id === id;
  });
  /** The width of the panel beside the graph, dragged by its edge; none at first. */
  const [sideWidth, setSideWidth] = React.useState<number | undefined>(readFocusWidth);
  const side = React.useRef<HTMLElement>(null);
  const floating = layout === 'side' && node !== undefined;
  // The panel's width for the page around, which keeps the graph's middle clear of it.
  React.useEffect(() => {
    const element = side.current;
    if (!floating || element === null || onSideWidth === undefined) {
      return undefined;
    }

    onSideWidth(element.offsetWidth);
    const observer = new ResizeObserver(() => {
      onSideWidth(element.offsetWidth);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      onSideWidth(undefined);
    };
  }, [floating, onSideWidth]);

  /** The node shown last, still in the dialog while it closes, so its frame is not left empty. */
  const [shown, setShown] = React.useState<{ readonly draft: Draft; readonly id: string }>();
  if (node !== undefined && (shown?.draft !== draft || shown.id !== node.id)) {
    setShown({ draft, id: node.id });
  }

  // The node gone from under the trail, as by an undo of the page: the trail is left, so it does
  // not open the detail again when the node comes back.
  React.useEffect(() => {
    if (trail !== undefined && node === undefined) {
      onTrail(undefined);
    }
  }, [trail, node, onTrail]);

  /** ⌘[ and ⌘] along the trail. */
  const onKeyDown = (event: React.KeyboardEvent | KeyboardEvent) => {
    if (event.defaultPrevented || trail === undefined || !(event.metaKey || event.ctrlKey)) {
      return;
    }

    if (event.key === '[' || event.key === ']') {
      event.preventDefault();
      onTrail(step(trail, event.key === '[' ? -1 : 1));
    }
  };

  const latestKeyDown = React.useRef(onKeyDown);
  const latestClose = React.useRef(() => {
    onTrail(undefined);
  });
  React.useEffect(() => {
    latestKeyDown.current = onKeyDown;
    latestClose.current = () => {
      onTrail(undefined);
    };
  });
  // The panel beside the graph leaves the focus on the graph, so its ⌘[ and ⌘] are heard on the
  // whole page, but in a field outside it; the browser would go back in its history otherwise.
  // Its Esc too, where nothing else took it: a dialog, a menu or the panel itself.
  React.useEffect(() => {
    if (!floating) {
      return undefined;
    }

    const onWindowKeyDown = (event: KeyboardEvent) => {
      const { target } = event;
      if (
        target instanceof Element &&
        target.closest('input, textarea, [contenteditable]') !== null
      ) {
        return;
      }

      if (event.key === 'Escape') {
        if (
          !event.defaultPrevented &&
          target instanceof Element &&
          target.closest(OPEN_OVER) === null
        ) {
          event.preventDefault();
          latestClose.current();
        }

        return;
      }

      latestKeyDown.current(event);
    };

    window.addEventListener('keydown', onWindowKeyDown);
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown);
    };
  }, [floating]);

  /** The header over the node's text, its title the element given. */
  const header =
    (title: React.ComponentProps<typeof DetailHeader>['title']) => (idEditor: React.ReactNode) => (
      <DetailHeader
        idEditor={idEditor}
        id={node?.id ?? shown?.id ?? ''}
        title={title}
        draft={draft}
        trail={trail}
        onTrail={onTrail}
        layout={layout}
        onLayout={onLayout}
      />
    );

  /** The open node to write, with the header given over its text. */
  const view = (over: (idEditor: React.ReactNode) => React.ReactNode, sidePanel = true) =>
    node !== undefined &&
    trail !== undefined && (
      <FocusView
        className='min-h-0 flex-1'
        draft={draft}
        id={node.id}
        header={over}
        sidePanel={sidePanel}
        onOpen={(next) => {
          onTrail(goTo(trail, next));
        }}
        onChange={onChange}
        opening={trail.at}
        takeFocus={takeFocus}
        onRename={(from, to) => {
          onTrail(renameInTrail(trail, from, to));
        }}
        onRemove={() => {
          // Closed first: an undo brings the node back, and the detail would open again.
          onTrail(undefined);
          onChange(removeNode(draft, node.id));
        }}
      />
    );

  if (layout === 'side') {
    if (node === undefined) {
      return null;
    }

    return (
      // Floating over the graph, which goes on behind it and keeps working: a click on another
      // card opens it here.
      <section
        ref={side}
        aria-label={`Uzel ${node.id}`}
        className={cn(
          'relative flex min-h-0 animate-in flex-col rounded-xl border bg-background shadow-lg fade-in slide-in-from-right-2',
          className,
        )}
        style={{
          right: sideRight,
          width: sideWidth ?? `${SIDE_WIDTH_REM}rem`,
          // Of the room left of the panel's right edge: the graph keeps the larger part at first,
          // and some of it however wide the panel was dragged, as the window may have narrowed
          // since, or the reading's panel opened beside it.
          // Joined to the reading's panel and dragged, it keeps its width as that one widens,
          // only within the graph; a drag keeps both within their share.
          maxWidth:
            beside !== undefined && sideWidth !== undefined
              ? `calc(100% - ${sideRight} - 1rem)`
              : `calc((100% - ${sideRight}) * ${
                  sideWidth === undefined ? SIDE_FIRST_MAX_SHARE : SIDE_MAX_SHARE
                })`,
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            const target = event.target instanceof Element ? event.target : undefined;
            if (!event.defaultPrevented && !target?.closest(OWN_ESCAPE)) {
              event.preventDefault();
              onTrail(undefined);
            }

            return;
          }

          onKeyDown(event);
        }}
      >
        <SideResizeHandle
          panel={side}
          beside={beside}
          onWidth={(width, done) => {
            setSideWidth(width);
            if (done) {
              writeFocusWidth(width);
            }
          }}
        />
        {view(header('h2'), false)}
      </section>
    );
  }

  return (
    <Dialog
      open={node !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          onTrail(undefined);
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={cn(
          'flex max-w-none flex-col gap-0 overflow-hidden bg-background p-0 sm:max-w-none',
          layout === 'fullscreen'
            ? 'top-0 left-0 h-dvh w-screen translate-x-0 translate-y-0 rounded-none ring-0'
            : 'h-[min(90vh,960px)] w-[min(1280px,95vw)]',
        )}
        // Esc that a field inside takes, to give up the id written or close the note, leaves the
        // dialog open; the editor's commands close before the dialog hears of it.
        onEscapeKeyDown={(event) => {
          const target = event.target instanceof Element ? event.target : undefined;
          if (target?.closest(OWN_ESCAPE)) {
            event.preventDefault();
          }
        }}
        onKeyDown={onKeyDown}
      >
        <DialogDescription className='sr-only'>
          Uzel konceptu: odkud se do něj přijde, jeho text a kam vede.
        </DialogDescription>
        {node === undefined && shown !== undefined && (
          // Read only while the dialog closes.
          <FocusView
            className='min-h-0 flex-1'
            draft={shown.draft}
            id={shown.id}
            header={header(DialogTitle)}
            onOpen={() => {}}
          />
        )}
        {view(header(DialogTitle))}
      </DialogContent>
    </Dialog>
  );
};
