import { THEMES, type Theme } from '@gamebook/core';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconCheck,
  IconChevronDown,
  IconGripVertical,
  IconNote,
  IconPencil,
  IconPlus,
  IconSquareRoundedPlus,
  IconTrash,
} from '@tabler/icons-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { TagColor } from '@/features/story/tag-colors';
import { cn } from '@/lib/utils';

import {
  incoming,
  NEXT_LABEL,
  SAME_LABEL_WARNING,
  sameLabelChoices,
  type Draft,
  type DraftNode,
} from './draft';
import { RemoveButton } from './draft-node-card';

/** A node's id as a tag in its color, as on its card. */
export const IdTag = ({
  id,
  color,
  quiet = false,
}: {
  readonly id: string;
  readonly color: TagColor | undefined;
  /** Grey till the pointer is over the part it is in, `group/from`. */
  readonly quiet?: boolean;
}) => (
  <span
    className={cn(
      quiet && 'grayscale transition-[filter] group-hover/from:grayscale-0',
      // A block of its own, so it is as high wherever it sits, in a flex row or in a button.
      'inline-block max-w-full shrink-0 truncate rounded-md px-2 py-0.5 align-middle font-mono text-xs leading-4 font-semibold',
      color?.tag ?? 'bg-muted',
    )}
  >
    {id}
  </span>
);

/** A choice's text as the players see it, quoted, or the plain arrow. */
const ChoiceName = ({ label, invalid }: { readonly label: string; readonly invalid?: boolean }) => {
  if (label === '') {
    return (
      <span className={invalid === true ? 'text-destructive' : 'text-muted-foreground'}>
        {NEXT_LABEL}
      </span>
    );
  }

  return <span className={cn(invalid === true && 'text-destructive')}>„{label}“</span>;
};

/** A node leading here, to open, on one line: the choice that leads here and the node's id. */
export const Source = ({
  id,
  color,
  summary,
  label,
  onClick,
}: {
  readonly id: string;
  readonly color: TagColor | undefined;
  readonly summary: string;
  readonly label: string;
  readonly onClick: () => void;
}) => (
  <button
    type='button'
    onClick={onClick}
    title={`Otevřít uzel ${id}: ${summary}`}
    className='flex h-9 w-full min-w-0 items-center gap-2 rounded-md border bg-card px-2 text-left text-sm hover:bg-accent'
  >
    <span className='min-w-0 flex-1 truncate'>
      <ChoiceName label={label} />
    </span>
    <IdTag id={id} color={color} quiet />
  </button>
);

/**
 * The node's id as its tag, with a pencil to write it over: the field takes it when confirmed by
 * its tick or Enter, Esc leaves it as it was.
 */
export const IdEditor = ({
  id,
  color,
  onId,
}: {
  readonly id: string;
  readonly color: TagColor | undefined;
  readonly onId: ((id: string) => void) | undefined;
}) => {
  const [typed, setTyped] = React.useState<string>();
  if (typed === undefined || onId === undefined) {
    return (
      <div className='flex min-w-0 items-center gap-1'>
        <IdTag id={id} color={color} />
        {onId !== undefined && (
          <Button
            variant='ghost'
            size='icon-xs'
            title='Upravit id'
            aria-label='Upravit id'
            onClick={() => {
              setTyped(id);
            }}
          >
            <IconPencil />
          </Button>
        )}
      </div>
    );
  }

  const confirm = () => {
    if (typed.trim() !== '' && typed !== id) {
      onId(typed);
    }

    setTyped(undefined);
  };

  return (
    <form
      className='flex items-center gap-1'
      onSubmit={(event) => {
        event.preventDefault();
        confirm();
      }}
    >
      <input
        // Written in as soon as the pencil is clicked.
        autoFocus
        value={typed}
        aria-label='Id uzlu'
        onChange={(event) => {
          setTyped(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            // Only the field gives up, not the dialog around it.
            event.stopPropagation();
            setTyped(undefined);
          }
        }}
        className='min-w-0 flex-1 rounded-md border bg-background px-2 py-1 font-mono text-sm outline-none focus:border-ring'
      />
      <Button
        type='submit'
        variant='ghost'
        size='icon-xs'
        title='Potvrdit id'
        aria-label='Potvrdit id'
      >
        <IconCheck />
      </Button>
    </form>
  );
};

/** Where a dragged choice lands: before the row under the pointer, or after it past its middle. */
const dropIndex = (event: React.DragEvent<HTMLElement>, index: number) => {
  const box = event.currentTarget.getBoundingClientRect();
  return event.clientY > box.top + box.height / 2 ? index + 1 : index;
};

/**
 * The choices, a line each: a handle to drag the choice to another place in the order, its text
 * and the tag of the node it leads to, which open that node, and a bin to remove the choice. The
 * texts are written in `ChoiceButtons`, under the node's text.
 */
export const ChoiceList = ({
  node,
  colorOf,
  summaryOf,
  onMove,
  onRemove,
  onOpen,
}: {
  readonly node: DraftNode;
  readonly colorOf: (id: string) => TagColor | undefined;
  readonly summaryOf: (id: string) => string;
  readonly onMove: ((index: number, offset: number) => void) | undefined;
  readonly onRemove: ((index: number) => void) | undefined;
  readonly onOpen: (id: string) => void;
}) => {
  /** The choice dragged now, and where it would land. */
  const [drag, setDrag] = React.useState<{ readonly from: number; readonly to: number }>();
  const sameLabel = sameLabelChoices(node.choices);
  const movable = onMove !== undefined && node.choices.length > 1;
  return (
    <div className='flex flex-col gap-1'>
      {node.choices.map((choice, index) => {
        const invalid = sameLabel.has(index);
        return (
          <div
            // The choices have no ids; their order is all there is.
            key={index}
            className={cn('relative flex flex-col gap-1', drag?.from === index && 'opacity-40')}
            onDragOver={(event) => {
              if (drag === undefined) {
                return;
              }

              event.preventDefault();
              const to = dropIndex(event, index);
              if (to !== drag.to) {
                setDrag({ ...drag, to });
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (drag === undefined) {
                return;
              }

              // Where it lands once taken out of its place.
              const landing = drag.to > drag.from ? drag.to - 1 : drag.to;
              if (landing !== drag.from) {
                onMove?.(drag.from, landing - drag.from);
              }

              setDrag(undefined);
            }}
          >
            {/* A line where the dragged choice would land. */}
            {drag !== undefined && drag.to === index && (
              <span className='pointer-events-none absolute inset-x-0 -top-[3px] h-0.5 rounded bg-sky-500' />
            )}
            {drag !== undefined && drag.to === index + 1 && index === node.choices.length - 1 && (
              <span className='pointer-events-none absolute inset-x-0 -bottom-[3px] h-0.5 rounded bg-sky-500' />
            )}
            <div className='flex items-center gap-1'>
              {/* The handle to drag the choice by. */}
              <span
                draggable={movable}
                title={movable ? 'Přetažením změníte pořadí' : undefined}
                onDragStart={(event) => {
                  // The row beside the handle goes with the pointer.
                  const row = event.currentTarget.nextElementSibling;
                  if (row instanceof HTMLElement) {
                    event.dataTransfer.setDragImage(row, 8, row.offsetHeight / 2);
                  }

                  event.dataTransfer.effectAllowed = 'move';
                  setDrag({ from: index, to: index });
                }}
                onDragEnd={() => {
                  setDrag(undefined);
                }}
                className={cn(
                  // Framed like the remove button on the other side of the row.
                  'flex h-9 w-7 shrink-0 items-center justify-center rounded-md border bg-card text-muted-foreground',
                  // Nothing to reorder, no handle: a lone choice is as wide as the rows around.
                  movable
                    ? 'cursor-grab hover:bg-accent hover:text-foreground active:cursor-grabbing'
                    : 'hidden',
                )}
              >
                <IconGripVertical className='size-3.5' />
              </span>
              {/* Only read here: the text is written in the buttons under the node's text. */}
              <button
                type='button'
                title={
                  invalid
                    ? SAME_LABEL_WARNING
                    : `Otevřít uzel ${choice.to}: ${summaryOf(choice.to)}`
                }
                onClick={() => {
                  onOpen(choice.to);
                }}
                className={cn(
                  'flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border bg-card px-2 text-left text-sm hover:bg-accent',
                  invalid && 'border-destructive',
                )}
              >
                <span className='min-w-0 flex-1 truncate'>
                  <ChoiceName label={choice.label} invalid={invalid} />
                </span>
                {invalid && <IconAlertTriangle className='size-4 shrink-0 text-destructive' />}
                <IdTag id={choice.to} color={colorOf(choice.to)} />
              </button>
              {onRemove !== undefined && (
                <RemoveButton
                  title='Smazat volbu'
                  question={`Smazat volbu ${index + 1}?`}
                  detail={`Vede do uzlu ${choice.to}; ten zůstane.`}
                  onConfirm={() => {
                    onRemove(index);
                  }}
                  className='flex size-9 shrink-0 items-center justify-center rounded-md border bg-card'
                >
                  <IconTrash className='size-4' />
                </RemoveButton>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

/**
 * The choices as the players see them, under the node's text: a button each, its text written
 * right in it, and a round button at its end that opens the node the choice leads to. A text the
 * button shares with another one frames it red.
 */
export const ChoiceButtons = ({
  node,
  summaryOf,
  onLabel,
  onOpen,
  focusIndex,
}: {
  readonly node: DraftNode;
  readonly summaryOf: (id: string) => string;
  readonly onLabel: ((index: number, label: string) => void) | undefined;
  readonly onOpen: (id: string) => void;
  /** The choice just added, its text to be written first. */
  readonly focusIndex: number | undefined;
}) => {
  const sameLabel = sameLabelChoices(node.choices);
  return (
    <section aria-label='Volby pro hráče'>
      {/* The buttons in a column, as on the player's screen. */}
      <div className='flex flex-col gap-2'>
        {node.choices.length === 0 && (
          <p className='text-sm text-muted-foreground'>Konec příběhu, uzel nemá volby.</p>
        )}
        {node.choices.map((choice, index) => {
          const invalid = sameLabel.has(index);
          return (
            // As the player's button, smaller: round, the text in the middle. The choices have no
            // ids; their order is all there is.
            <label
              key={index}
              {...(invalid ? { title: SAME_LABEL_WARNING } : {})}
              className={cn(
                'relative flex h-12 w-full items-center rounded-full border bg-muted/40 px-12 transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/40 hover:border-foreground/30',
                invalid && 'border-destructive',
              )}
            >
              <input
                value={choice.label}
                placeholder={NEXT_LABEL}
                autoFocus={focusIndex === index}
                readOnly={onLabel === undefined}
                aria-label={`Text volby ${index + 1}`}
                aria-invalid={invalid || undefined}
                onChange={(event) => {
                  onLabel?.(index, event.target.value);
                }}
                className='min-w-0 flex-1 bg-transparent text-center text-base font-medium outline-none placeholder:text-muted-foreground/50'
              />
              {/* Where the player's thumb is: it goes on to the node the choice leads to. */}
              <button
                type='button'
                title={`Otevřít uzel ${choice.to}: ${summaryOf(choice.to)}`}
                aria-label={`Otevřít uzel ${choice.to}`}
                onClick={(event) => {
                  // Not into the text, as a click on the label would.
                  event.preventDefault();
                  onOpen(choice.to);
                }}
                className='absolute right-1 flex size-10 items-center justify-center rounded-full bg-foreground text-background shadow-sm transition-transform outline-none hover:scale-105 focus-visible:ring-[3px] focus-visible:ring-ring/50'
              >
                <IconArrowRight className='size-4' />
              </button>
            </label>
          );
        })}
      </div>
    </section>
  );
};

/**
 * A new choice of the open node: into a new node, or into one of the other nodes, picked from a
 * list without the nodes leading here. The open node stays open either way.
 */
export const AddChoice = ({
  draft,
  id,
  colorOf,
  onAdd,
}: {
  readonly draft: Draft;
  readonly id: string;
  readonly colorOf: (id: string) => TagColor | undefined;
  /** Without a target, into a new node. */
  readonly onAdd: (target: string | undefined) => void;
}) => {
  const [open, setOpen] = React.useState(false);
  const pick = (target: string | undefined) => {
    setOpen(false);
    onAdd(target);
  };

  // Not the node itself, nor the nodes leading into it: a choice back the way the players came.
  const before = new Set(incoming(draft, id).map(({ from }) => from.id));
  const targets = draft.nodes.filter((other) => {
    return other.id !== id && !before.has(other.id);
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant='outline' className='h-9 justify-center'>
          Přidat volbu <IconPlus />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align='start'
        className='flex max-h-80 w-72 flex-col gap-0.5 overflow-y-auto p-1'
      >
        <Button
          variant='outline'
          className='h-9 justify-center'
          onClick={() => {
            pick(undefined);
          }}
        >
          Do nového uzlu <IconSquareRoundedPlus />
        </Button>
        {/* The new node apart from the nodes there are. */}
        <div role='separator' className='-mx-1 my-1 h-px bg-border' />
        {targets.length === 0 && (
          <p className='px-2 pb-1 text-sm text-muted-foreground'>Jiný uzel tu není.</p>
        )}
        {targets.map((other) => (
          <button
            type='button'
            key={other.id}
            onClick={() => {
              pick(other.id);
            }}
            className='flex min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent'
          >
            <IdTag id={other.id} color={colorOf(other.id)} />
            <span className='truncate text-muted-foreground'>{other.summary}</span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
};

/** A part of the side panel, named above it. */
export const Section = ({
  title,
  icon: SectionIcon,
  className,
  children,
}: {
  readonly title: string;
  /** Shown before the title, so each part is found at a glance. */
  readonly icon: React.ComponentType<{ readonly className?: string }>;
  readonly className?: string;
  readonly children: React.ReactNode;
}) => (
  // Divided from the part above by a line across the whole panel.
  <section
    className={cn(
      '-mx-4 flex flex-col gap-2 border-t px-4 py-4 first:border-t-0 first:pt-0',
      className,
    )}
  >
    <h2 className='flex items-center gap-1.5 text-xs font-medium tracking-widest text-muted-foreground uppercase'>
      <SectionIcon className='size-3.5 shrink-0' />
      {title}
    </h2>
    {children}
  </section>
);

/** A text field without a frame that grows with its text; read-only without `onChange`. */
export const Field = ({
  value,
  placeholder,
  onChange,
  onFocus,
  onBlur,
  inputRef,
  className,
}: {
  readonly value: string;
  readonly placeholder: string;
  readonly onChange: ((value: string) => void) | undefined;
  readonly onFocus?: () => void;
  readonly onBlur?: () => void;
  /** The field, to be focused from outside. */
  readonly inputRef?: React.Ref<HTMLTextAreaElement>;
  readonly className?: string;
}) => {
  const props = {
    value,
    placeholder,
    readOnly: onChange === undefined,
    ...(onFocus === undefined ? {} : { onFocus }),
    ...(onBlur === undefined ? {} : { onBlur }),
  };
  const look = 'w-full bg-transparent outline-none placeholder:text-muted-foreground/60';
  return (
    <textarea
      {...props}
      ref={inputRef}
      rows={1}
      onChange={(event) => {
        onChange?.(event.target.value);
      }}
      className={cn(look, '[field-sizing:content] resize-none', className)}
    />
  );
};

/**
 * How the first segment's tools change with the pointer over their line, `group/first`, or the
 * keyboard's focus in it: in at once and fast, out a moment after the pointer left, as on the
 * editor's dividers (`segment-look.ts`).
 */
const FIRST_TOOLS_MOTION =
  'transition-[opacity,translate] delay-[80ms] duration-200 ease-[ease] group-focus-within/first:delay-0 group-focus-within/first:duration-150 group-focus-within/first:ease-[cubic-bezier(0.23,1,0.32,1)] group-hover/first:delay-0 group-hover/first:duration-150 group-hover/first:ease-[cubic-bezier(0.23,1,0.32,1)]';

/** A tool unseen till wanted, a small step from its place; still there for the Tab key. */
const FIRST_TOOLS_HIDDEN =
  'translate-x-1 opacity-0 group-focus-within/first:translate-x-0 group-focus-within/first:opacity-100 group-hover/first:translate-x-0 group-hover/first:opacity-100 motion-reduce:translate-x-0';

/**
 * The first segment's note and theme, on the line between the summary and the text, where the
 * editor would draw the segment's divider: a button with the note in a popover, then the theme's
 * picker. The default theme's picker and a missing note show only under the pointer or the
 * keyboard's focus, a tiny ring in their place otherwise, as on the editor's dividers. The pointer
 * anywhere along the line brings them: the strip around the line is as wide as the text, and as
 * high above the line as the room under the summary.
 */
export const FirstSegmentTools = ({
  theme,
  note,
  onTheme,
  onNote,
}: {
  readonly theme: Theme | undefined;
  readonly note: string | undefined;
  readonly onTheme: ((theme: Theme | undefined) => void) | undefined;
  readonly onNote: ((note: string) => void) | undefined;
}) => {
  const plain = theme === undefined || theme === 'default';
  return (
    // The tools' middle on the line: the strip reaches half their height under it.
    <div className='group/first absolute inset-x-14 -bottom-[11px] z-10 flex h-[27px] items-end justify-end text-muted-foreground'>
      <div className='relative flex h-5.5 items-center gap-1'>
        {plain && note === undefined && (
          <span
            className={cn(
              'pointer-events-none absolute right-0 size-[7px] rounded-full border border-muted-foreground bg-background group-focus-within/first:opacity-0 group-hover/first:opacity-0',
              FIRST_TOOLS_MOTION,
            )}
          />
        )}
        <Popover>
          <PopoverTrigger asChild>
            <button
              type='button'
              title={note ?? 'Přidat poznámku k segmentu'}
              aria-label='Poznámka k prvnímu segmentu'
              className={cn(
                'flex size-5.5 items-center justify-center rounded-md bg-background shadow-[-6px_0_0_var(--background)] outline-none hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40',
                FIRST_TOOLS_MOTION,
                note === undefined
                  ? cn(
                      FIRST_TOOLS_HIDDEN,
                      'data-[state=open]:translate-x-0 data-[state=open]:opacity-100',
                    )
                  : 'text-foreground',
              )}
            >
              <IconNote className='size-3.5' />
            </button>
          </PopoverTrigger>
          <PopoverContent align='end' className='flex w-72 flex-col gap-1.5 p-3'>
            <label className='flex flex-col gap-1.5 text-xs font-medium text-muted-foreground'>
              Poznámka k segmentu
              <textarea
                // Written in as soon as it opens.
                autoFocus
                rows={3}
                value={note ?? ''}
                readOnly={onNote === undefined}
                placeholder='Pro autora a převod, hráči ji neuvidí'
                onChange={(event) => {
                  onNote?.(event.target.value);
                }}
                className='min-h-22 resize-y rounded-md border bg-transparent px-2 py-1.5 text-sm font-normal text-foreground outline-none focus:border-ring'
              />
            </label>
          </PopoverContent>
        </Popover>
        <label
          className={cn(
            'relative flex items-center bg-background shadow-[-6px_0_0_var(--background)] focus-within:text-foreground hover:text-foreground',
            FIRST_TOOLS_MOTION,
            plain && FIRST_TOOLS_HIDDEN,
          )}
        >
          <span className='sr-only'>Téma prvního segmentu</span>
          <select
            value={theme ?? 'default'}
            disabled={onTheme === undefined}
            title='Téma segmentu'
            onChange={(event) => {
              const picked = THEMES.find((name) => {
                return name === event.target.value;
              });
              onTheme?.(picked === 'default' ? undefined : picked);
            }}
            className='cursor-pointer appearance-none rounded-md border bg-background py-0 pr-6 pl-2 font-sans text-2xs leading-5 font-medium outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40'
          >
            {THEMES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <IconChevronDown className='pointer-events-none absolute right-2 size-2.5' />
        </label>
      </div>
    </div>
  );
};

/** The look of a field to write in: framed, with a ring while it is written in. */
export const FIELD_BOX =
  'rounded-lg border bg-card px-3 py-2 transition-[border-color,box-shadow] hover:border-foreground/30 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/40';
