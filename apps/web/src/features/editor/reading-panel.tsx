import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconCheck,
  IconCornerDownRight,
  IconFlag,
  IconNote,
  IconPencil,
  IconRepeat,
  IconRotate,
  IconX,
} from '@tabler/icons-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { paragraphsOf, type Paragraph, type Run } from '@/features/player/story-text/markdown';
import { tagColor } from '@/features/story/tag-colors';
import { cn } from '@/lib/utils';

import { NEXT_LABEL, nodesText, type Draft, type DraftNode } from './draft';
import { RemoveButton } from './draft-node-card';
import { SideResizeHandle } from './focus-detail';
import { IdTag } from './focus-panel';
import { charactersText } from './numbers';
import {
  backTo,
  choose,
  isAlong,
  walkCharacters,
  walkPlay,
  type Play,
  type PlayWalk,
} from './playtest';
import { readCount, readStateOf, type ReadingMode, type ReadState } from './reading';

/** The color of a node's id tag, by its place in the draft, as on the canvas. */
const colorOf = (draft: Draft, id: string) => {
  const index = draft.nodes.findIndex((node) => node.id === id);
  return index < 0 ? undefined : tagColor(index);
};

/** A choice's text as the reader reads it: „Další“ for an empty one. */
const choiceText = (label: string) => (label.trim() === '' ? NEXT_LABEL : label);

/** Whether no segment of the node has a text yet. */
const unwritten = (node: DraftNode) => node.segments.every((segment) => segment.text.trim() === '');

/** The switch between the summaries and the content of the nodes. */
const ModeSwitch = ({
  mode,
  onMode,
}: {
  readonly mode: ReadingMode;
  readonly onMode: (mode: ReadingMode) => void;
}) => (
  <div role='group' aria-label='Zobrazení' className='flex rounded-md bg-muted p-0.5 text-xs'>
    {(
      [
        ['summary', 'Shrnutí'],
        ['content', 'Obsah'],
      ] as const
    ).map(([option, text]) => (
      <button
        key={option}
        type='button'
        aria-pressed={mode === option}
        className={cn(
          'rounded px-2.5 py-1 transition-colors',
          mode === option
            ? 'bg-background font-medium shadow-sm'
            : 'text-muted-foreground hover:text-foreground',
        )}
        onClick={() => {
          onMode(option);
        }}
      >
        {text}
      </button>
    ))}
  </div>
);

/** The button that marks a node read, or takes the mark away; a dot when it changed since. */
const ReadToggle = ({
  state,
  onToggle,
}: {
  readonly state: ReadState;
  readonly onToggle: () => void;
}) => {
  const text =
    state === 'read'
      ? 'Přečteno. Klik značku zruší.'
      : state === 'changed'
        ? 'Změněno od přečtení. Klik označí uzel jako přečtený znovu.'
        : 'Označit jako přečtené';
  return (
    <button
      type='button'
      aria-label={text}
      aria-pressed={state === 'read'}
      title={text}
      // A wider target than the ring it shows, reaching into the room around it.
      className='group/read -m-2 flex size-9 shrink-0 items-center justify-center rounded-full'
      onClick={(event) => {
        // Not a click on the node, which would take the reading back to it.
        event.stopPropagation();
        onToggle();
      }}
    >
      <span
        className={cn(
          'flex size-5 items-center justify-center rounded-full border transition-colors',
          // Filled in the text's own color, white on the dark theme, with the tick in the page's.
          state === 'read' && 'border-foreground bg-foreground text-background',
          state === 'changed' && 'border-orange-500',
          state === 'unread' &&
            'border-muted-foreground/40 text-transparent group-hover/read:border-muted-foreground group-hover/read:text-muted-foreground',
        )}
      >
        {state === 'changed' ? (
          <span className='size-2 rounded-full bg-orange-500' />
        ) : (
          <IconCheck className='size-3' stroke={3} />
        )}
      </span>
    </button>
  );
};

/** The note of a node behind an icon, read in its tooltip. */
const NoteSign = ({ note }: { readonly note: string | undefined }) =>
  note === undefined || note.trim() === '' ? null : (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className='flex text-amber-600 dark:text-amber-400' aria-label={`Poznámka: ${note}`}>
          <IconNote className='size-4' />
        </span>
      </TooltipTrigger>
      <TooltipContent className='max-w-72 whitespace-pre-wrap'>{note}</TooltipContent>
    </Tooltip>
  );

const RunText = ({ run }: { readonly run: Run }) => {
  let content: React.ReactNode = run.text;
  if (run.marks.includes('code')) {
    content = <code className='rounded bg-muted px-1 font-mono text-[0.85em]'>{content}</code>;
  }

  if (run.marks.includes('em')) {
    content = <em>{content}</em>;
  }

  if (run.marks.includes('strong')) {
    content = <strong className='font-semibold'>{content}</strong>;
  }

  return content;
};

const PARAGRAPH_LOOK: Readonly<Record<Paragraph['kind'], string>> = {
  h1: 'text-lg font-semibold',
  h2: 'text-base font-semibold',
  h3: 'font-semibold',
  p: '',
  quote: 'border-l-2 border-muted-foreground/30 pl-3 italic',
};

/**
 * A segment's Markdown as compact prose: headings, paragraphs, quotes and lists with their marks,
 * as the player shows them, only smaller. An empty segment shows an ellipsis, so it is not lost.
 */
const SegmentProse = ({ text }: { readonly text: string }) => {
  const paragraphs = React.useMemo(() => paragraphsOf(text), [text]);
  if (paragraphs.length === 0) {
    return <p className='text-muted-foreground'>…</p>;
  }

  return (
    // Plain blocks, not flex, so the text flows around the node's floated header.
    <div>
      {paragraphs.map((paragraph, place) => (
        <p
          // Paragraphs have no id; their order is all there is.
          // oxlint-disable-next-line react/no-array-index-key
          key={place}
          className={cn(
            PARAGRAPH_LOOK[paragraph.kind],
            place > 0 && paragraph.continued !== true && 'mt-2',
          )}
          style={paragraph.depth > 0 ? { paddingLeft: `${paragraph.depth * 1.25}rem` } : undefined}
        >
          {paragraph.marker !== undefined && (
            <span className='mr-1.5 text-muted-foreground'>{paragraph.marker}</span>
          )}
          {paragraph.runs.map((run, index) => (
            // oxlint-disable-next-line react/no-array-index-key
            <RunText key={index} run={run} />
          ))}
        </p>
      ))}
    </div>
  );
};

/**
 * What the reading shows of a node: its summary, or its segments, parted by a small ornament in
 * the middle, as a book marks a change of scene, so where a segment ends shows without getting in
 * the way of the reading. A node without text
 * shows its summary in a soft yellow instead, so it is never taken for its text.
 */
const NodeBody = ({ node, mode }: { readonly node: DraftNode; readonly mode: ReadingMode }) => {
  if (mode === 'summary') {
    return (
      <p className='font-summary'>
        {node.summary.trim() === '' ? (
          <span className='text-muted-foreground'>Bez shrnutí</span>
        ) : (
          node.summary
        )}
      </p>
    );
  }

  if (unwritten(node)) {
    return (
      // The yellow of a selected card's outline and the summary's own font tell it from text.
      <p
        className='font-summary text-yellow-500 dark:text-yellow-400'
        title='Jen shrnutí, uzel zatím nemá text'
      >
        <span className='sr-only'>Jen shrnutí: </span>
        {node.summary.trim() === '' ? 'Bez shrnutí' : node.summary}
      </p>
    );
  }

  return (
    <div className='space-y-2'>
      {node.segments.map((segment, index) => (
        // Segments have no id; their order is all there is.
        // oxlint-disable-next-line react/no-array-index-key
        <React.Fragment key={index}>
          {index > 0 && (
            <span
              aria-hidden
              className='block text-center font-sans text-xs tracking-[0.6em] text-muted-foreground/60 select-none'
            >
              ···
            </span>
          )}
          <SegmentProse text={segment.text} />
        </React.Fragment>
      ))}
    </div>
  );
};

/**
 * The choices of the node the reading stands on, right under it, one short white button each with
 * its text (keys 1–9 take them in order), with the summary of the node it leads to in its tooltip. A
 * choice into a node already on the way shows a loop, one into a node read a dot. The draft has no
 * logic, so every choice is offered.
 */
const ChoiceList = ({
  draft,
  walk,
  onward,
  onChoose,
}: {
  readonly draft: Draft;
  readonly walk: PlayWalk;
  /** The choice the reading took here before it went back, which goes on along its faded way. */
  readonly onward: number | undefined;
  readonly onChoose: (index: number) => void;
}) => {
  const node = walk.nodes.at(-1);
  if (node === undefined) {
    return null;
  }

  if (node.choices.length === 0) {
    return (
      <p className='flex items-center gap-1.5 text-xs text-muted-foreground'>
        <IconFlag className='size-3.5' />
        Konec: {nodesText(walk.nodes.length)}, {charactersText(walkCharacters(walk))}
      </p>
    );
  }

  const onWay = new Set(walk.nodes.map((step) => step.id));
  return (
    <ol className='mt-3 grid grid-cols-2 gap-1' aria-label='Volby'>
      {node.choices.map((choice, index) => {
        const target = draft.nodes.find((candidate) => candidate.id === choice.to);
        const state = target === undefined ? 'unread' : readStateOf(target);
        return (
          // Choices have no id; their order is all there is.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={index}>
            <button
              type='button'
              disabled={target === undefined}
              title={target === undefined ? 'Uzel v konceptu není' : target.summary}
              className={cn(
                'flex w-full items-center gap-2 rounded-md border bg-background px-2 py-1 text-left text-sm tracking-wide shadow-xs hover:bg-muted disabled:opacity-50',
                index === onward && 'border-muted-foreground',
              )}
              onClick={() => {
                onChoose(index);
              }}
            >
              <span
                className={cn(
                  'min-w-0 flex-1 truncate',
                  choice.label.trim() === '' && 'text-muted-foreground',
                )}
              >
                {choiceText(choice.label)}
              </span>
              {index === onward && (
                <span
                  className='shrink-0 text-[0.7rem] text-muted-foreground'
                  title='Tudy čtení šlo, než se vrátilo'
                >
                  dřív
                </span>
              )}
              {onWay.has(choice.to) && (
                <IconRepeat
                  className='size-3 shrink-0 text-muted-foreground'
                  aria-label='Uzel už na cestě je'
                />
              )}
              {state !== 'unread' && (
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    state === 'read' ? 'bg-emerald-500' : 'bg-orange-500',
                  )}
                  title={state === 'read' ? 'Přečteno' : 'Změněno od přečtení'}
                />
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
};

/** How long the tick stands in for „ID“ after the id is copied, in milliseconds. */
const COPIED_MS = 1500;

/**
 * The node's id behind a small „ID“: its colored tag shows in the tooltip, and a click copies the
 * id, which a tick in place of „ID“ confirms for a moment.
 */
const IdCopy = ({ draft, id }: { readonly draft: Draft; readonly id: string }) => {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setCopied(false);
    }, COPIED_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type='button'
          aria-label={copied ? `Id ${id} zkopírováno` : `Zkopírovat id ${id}`}
          className='flex h-5 min-w-6 items-center justify-center rounded px-1 font-mono text-[0.7rem] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground'
          onClick={(event) => {
            // Not a click on the node, which would take the reading back to it.
            event.stopPropagation();
            // A clipboard the browser keeps closed copies nothing, and nothing is shown.
            void navigator.clipboard.writeText(id).then(
              () => {
                setCopied(true);
              },
              () => undefined,
            );
          }}
        >
          {copied ? <IconCheck className='size-3.5' stroke={3} /> : 'ID'}
        </button>
      </TooltipTrigger>
      <TooltipContent className='p-1'>
        <IdTag id={id} color={colorOf(draft, id)} />
      </TooltipContent>
    </Tooltip>
  );
};

/**
 * One node of the way, under a line across the panel: a header with its note, id, edit and read
 * mark, its text, and the choice taken under it. A node passed takes the reading back to it on a click; a faded one,
 * on the way the reading left, takes it on there again.
 */
const NodeSection = ({
  draft,
  node,
  step,
  mode,
  taken,
  current,
  faded,
  onGo,
  onEdit,
  onToggleRead,
  children,
  ref,
}: {
  readonly draft: Draft;
  readonly node: DraftNode;
  readonly step: number;
  readonly mode: ReadingMode;
  /** The choice taken in the node, on to the next on the way; none at its end. */
  readonly taken: DraftNode['choices'][number] | undefined;
  /** Whether the reading stands on the node. */
  readonly current: boolean;
  /** Whether the node is on the way the reading left, ahead of it. */
  readonly faded: boolean;
  readonly onGo: () => void;
  readonly onEdit: (id: string) => void;
  readonly onToggleRead: (id: string) => void;
  /** What follows the node's text: the choices of the node the reading stands on. */
  readonly children?: React.ReactNode;
  readonly ref?: React.Ref<HTMLElement> | undefined;
}) => {
  const state = readStateOf(node);
  return (
    // A click on a node passed takes the reading back there; from the keyboard, the step back
    // does it, by its button or Backspace.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <section
      ref={ref}
      aria-label={`Uzel ${step + 1}: ${node.id}`}
      title={current ? undefined : faded ? 'Pokračovat ve čtení až sem' : 'Vrátit čtení sem'}
      className={cn(
        // Nodes are parted by a line across the whole panel, and the last one closes with one too;
        // a faded one's is dashed.
        'group/node flex flex-col gap-2.5 border-t px-5 py-5 transition-opacity first:border-t-0 last-of-type:border-b',
        faded && 'border-dashed',
        !current && 'cursor-pointer',
        faded ? 'opacity-35 hover:opacity-70' : state === 'read' && !current && 'opacity-60',
      )}
      onClick={() => {
        if (!current) {
          onGo();
        }
      }}
    >
      <div className='font-story text-[17px] leading-relaxed'>
        {/* Floated, so it takes no line of its own and the text flows around it. */}
        <div className='relative float-right -mt-1 -mr-1 ml-3 flex items-center gap-2 font-sans text-xs text-muted-foreground'>
          {/* Shown on hover over the text beside, so they hold no room while hidden. */}
          <div className='absolute top-1/2 right-full mr-1 flex -translate-y-1/2 items-center gap-1 rounded-md bg-background/90 opacity-0 transition-opacity group-hover/node:opacity-100 focus-within:opacity-100'>
            <IdCopy draft={draft} id={node.id} />
            <button
              type='button'
              aria-label={`Upravit uzel ${node.id}`}
              title='Upravit v detailu'
              className='flex size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground'
              onClick={(event) => {
                event.stopPropagation();
                onEdit(node.id);
              }}
            >
              <IconPencil className='size-3.5' />
            </button>
          </div>
          <NoteSign note={node.note} />
          <ReadToggle
            state={state}
            onToggle={() => {
              onToggleRead(node.id);
            }}
          />
        </div>
        <NodeBody node={node} mode={mode} />
      </div>
      {taken !== undefined && (
        <p className='flex items-center gap-1.5 text-xs tracking-wide text-muted-foreground'>
          <IconCornerDownRight className='size-3.5 shrink-0' />
          <span className='truncate'>{choiceText(taken.label)}</span>
        </p>
      )}
      {children}
    </section>
  );
};

/**
 * The way back to where the reading was, under the node it stands on: a line that says so, which
 * takes it back there on a click.
 */
const BackToPlace = ({
  draft,
  walk,
  along,
  onGo,
}: {
  readonly draft: Draft;
  /** The way of the place left. */
  readonly walk: PlayWalk;
  /** Whether the reading stands on that way, so the rest of it shows faded under this line. */
  readonly along: boolean;
  readonly onGo: () => void;
}) => {
  const node = walk.nodes.at(-1);
  if (node === undefined) {
    return null;
  }

  return (
    <button
      type='button'
      className='mx-3.5 -mt-2 mb-3 flex items-center gap-2 self-start rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground'
      onClick={onGo}
    >
      <IconArrowForwardUp className='size-3.5 shrink-0' />
      {along ? 'Dál, kde čtení bylo:' : 'Zpět, kde čtení bylo:'}
      <IdTag id={node.id} color={colorOf(draft, node.id)} />
    </button>
  );
};

export interface ReadingPanelProps {
  readonly draft: Draft;
  readonly play: Play;
  /** The way of `play` in the draft as it is now. */
  readonly walk: PlayWalk;
  readonly mode: ReadingMode;
  readonly onMode: (mode: ReadingMode) => void;
  /**
   * Where the reading was before it went back or was moved to a node picked; its way on shows
   * faded under the node the reading stands on, and a line takes the reading back there.
   */
  readonly left?: Play | undefined;
  readonly onPlay: (play: Play) => void;
  /** Marks the node read, or takes the mark away. */
  readonly onToggleRead: (id: string) => void;
  /** Takes the marks of every node away. */
  readonly onClearRead: () => void;
  /** Reads again from where this reading started. */
  readonly onRestart: () => void;
  /** Opens the node in the detail. */
  readonly onEdit: (id: string) => void;
  readonly onClose: () => void;
  /** The width the panel was dragged to, in pixels; none for the width it has at first. */
  readonly width?: number | undefined;
  /**
   * Drags the panel's left edge; none for the width at first, `done` once the drag ends. Without
   * it the panel keeps its width.
   */
  readonly onWidth?: ((width: number | undefined, done: boolean) => void) | undefined;
  /** Where the panel floats. */
  readonly className?: string;
}

/**
 * A reading of the draft beside the canvas, to read one line of the story through: the way from
 * its start as one piece of prose, the nodes parted by lines across the panel, each with its small
 * header, its segments parted by three small dots and the choice taken under it; the choices of
 * the node reached right under its text. It shows the summaries only, or the content with the summary standing in for a node
 * not written yet. Nodes are marked read by hand, and the marks are kept in the draft.
 */
export const ReadingPanel = ({
  draft,
  play,
  walk,
  left,
  mode,
  onMode,
  onPlay,
  onToggleRead,
  onClearRead,
  onRestart,
  onEdit,
  onClose,
  width,
  onWidth,
  className,
}: ReadingPanelProps) => {
  const panel = React.useRef<HTMLElement>(null);
  const scroller = React.useRef<HTMLDivElement>(null);
  /** The node the reading stands on, scrolled to at each step. */
  const reached = React.useRef<HTMLElement>(null);
  const steps = walk.nodes.length;
  const reachedId = walk.nodes.at(-1)?.id;
  /** Whether the way was scrolled to once already. */
  const shown = React.useRef(false);
  // A step on scrolls to the end of the node reached, at once as the panel opens and smoothly
  // later; a step back scrolls too, to the node the reading went back to, with the faded way the
  // reading left under it.
  React.useEffect(() => {
    const element = scroller.current;
    const node = reached.current;
    if (steps > 0 && reachedId !== undefined && element !== null && node !== null) {
      element.scrollTo({
        top: node.offsetTop + node.offsetHeight + 24 - element.clientHeight,
        behavior: shown.current ? 'smooth' : 'auto',
      });
      shown.current = true;
    }
    // The node reached too: a click on the graph may move the reading to a way as long.
  }, [steps, reachedId]);

  const leftWalk = React.useMemo(
    () => (left === undefined ? undefined : walkPlay(draft, left)),
    [draft, left],
  );
  /** Whether the reading stands on the way it left, back on it, so the rest of it shows faded. */
  const along = left !== undefined && isAlong(play, left);
  const ahead = along && leftWalk !== undefined ? leftWalk.nodes.slice(steps) : [];

  const read = readCount(draft);
  return (
    <aside
      ref={panel}
      aria-label='Čtení'
      style={width === undefined ? undefined : { width }}
      className={cn(
        // Not clipped, so the edge to drag reaches out over its border; the way scrolls inside.
        'relative flex w-[28rem] animate-in flex-col rounded-xl border bg-background shadow-lg fade-in slide-in-from-right-2',
        className,
      )}
    >
      {onWidth !== undefined && <SideResizeHandle panel={panel} onWidth={onWidth} />}
      <header className='flex h-12 shrink-0 items-center gap-1 border-b px-2'>
        <ModeSwitch mode={mode} onMode={onMode} />
        <span className='ml-2 min-w-0 flex-1 truncate text-xs text-muted-foreground'>
          {nodesText(steps)} · {charactersText(walkCharacters(walk))}
        </span>
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label='Krok zpět'
          title='Krok zpět (Backspace)'
          disabled={steps < 2}
          onClick={() => {
            onPlay(backTo(play, walk, steps - 2));
          }}
        >
          <IconArrowBackUp />
        </Button>
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label='Znovu od začátku'
          title='Znovu od začátku'
          onClick={onRestart}
        >
          <IconRotate />
        </Button>
        {read > 0 && (
          <RemoveButton
            title='Zrušit všechna přečtení'
            question={`Zrušit značku přečtení u všech uzlů (${read})?`}
            detail='Značky zmizí ze všech uzlů konceptu. Vrátit to jde tlačítkem Zpět.'
            confirmText='Zrušit přečtení'
            className='flex h-7 items-center gap-1 px-2 text-xs'
            onConfirm={onClearRead}
          >
            Přečteno {read}
            <IconX className='size-3' />
          </RemoveButton>
        )}
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label='Ukončit čtení'
          title='Ukončit čtení (Esc)'
          onClick={onClose}
        >
          <IconX />
        </Button>
      </header>

      <div ref={scroller} className='relative min-h-0 flex-1 overflow-y-auto'>
        {steps === 0 ? (
          <p className='px-6 py-10 text-center text-sm text-muted-foreground'>
            Uzel, kde čtení začalo, už v konceptu není.
          </p>
        ) : (
          // Room under the last node, so the line closing it shows above the panel's edge.
          <div className='flex flex-col pb-8'>
            {walk.nodes.map((node, step) => {
              const index = walk.choices[step];
              return (
                <NodeSection
                  // A node may be passed more than once, in a loop.
                  key={`${step}-${node.id}`}
                  ref={step === steps - 1 ? reached : undefined}
                  draft={draft}
                  node={node}
                  step={step}
                  mode={mode}
                  taken={index === undefined ? undefined : node.choices[index]}
                  current={step === steps - 1}
                  faded={false}
                  onGo={() => {
                    onPlay(backTo(play, walk, step));
                  }}
                  onEdit={onEdit}
                  onToggleRead={onToggleRead}
                >
                  {step === steps - 1 && (
                    <ChoiceList
                      draft={draft}
                      walk={walk}
                      onward={ahead.length > 0 ? leftWalk?.choices[steps - 1] : undefined}
                      onChoose={(choice) => {
                        onPlay(choose(play, walk, choice));
                      }}
                    />
                  )}
                </NodeSection>
              );
            })}
            {left !== undefined && leftWalk !== undefined && (ahead.length > 0 || !along) && (
              <BackToPlace
                draft={draft}
                walk={leftWalk}
                along={along}
                onGo={() => {
                  onPlay(left);
                }}
              />
            )}
            {leftWalk !== undefined &&
              ahead.map((node, place) => {
                const step = steps + place;
                const index = leftWalk.choices[step];
                return (
                  <NodeSection
                    key={`ahead-${step}-${node.id}`}
                    draft={draft}
                    node={node}
                    step={step}
                    mode={mode}
                    taken={index === undefined ? undefined : node.choices[index]}
                    current={false}
                    faded
                    onGo={() => {
                      onPlay(backTo(left ?? play, leftWalk, step));
                    }}
                    onEdit={onEdit}
                    onToggleRead={onToggleRead}
                  />
                );
              })}
          </div>
        )}
      </div>
    </aside>
  );
};
