import {
  IconArrowsJoin,
  IconArrowsSplit,
  IconClock,
  IconNote,
  IconTrash,
} from '@tabler/icons-react';
import * as React from 'react';

import { tagColor } from '@/features/story/tag-colors';
import { cn } from '@/lib/utils';

import { draftNodeId, isNewNodeId, incoming, type Draft, type DraftNode } from './draft';
import {
  linkChoice,
  moveChoice,
  removeChoice,
  renameNode,
  updateNode,
  withNote,
} from './draft-edit';
import { RemoveButton } from './draft-node-card';
import {
  AddChoice,
  ChoiceButtons,
  ChoiceList,
  FIELD_BOX,
  Field,
  FirstSegmentTools,
  IdEditor,
  Section,
  Source,
} from './focus-panel';
import { SegmentEditor } from './segment-editor';

/** When a node last changed, as the author reads it, to the second, e.g. „27. 11. 2026 18:04:05“. */
const EDITED_AT = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'medium' });

const editedAt = (iso: string) => EDITED_AT.format(new Date(iso));

export interface FocusViewProps {
  readonly draft: Draft;
  /** The node in focus. */
  readonly id: string;
  /** Opens a neighbour in focus instead. */
  readonly onOpen: (id: string) => void;
  /**
   * Without it the node is only read. `field` names what was typed into, so that the keystrokes
   * into one field make one step of the history.
   */
  readonly onChange?: (draft: Draft, field?: string) => void;
  /** The open node got another id, by hand or after its summary. */
  readonly onRename?: (from: string, to: string) => void;
  /** Removes the open node, after a yes; without it the node has no remove button here. */
  readonly onRemove?: () => void;
  /**
   * Which opening of a node this is: a new value starts the text editor anew, with its own undo,
   * while a rename keeps it. The node's id by default, which a rename changes.
   */
  readonly opening?: string | number;
  /**
   * Over the node's text, beside the side panel: the way along the nodes, the node's id to write,
   * given here, the layouts and a cross.
   */
  readonly header?: (idEditor: React.ReactNode) => React.ReactNode;
  /**
   * Whether the side panel on the left is shown, with the id, where the story comes from and goes,
   * the note and the remove button; without it only the node's text is, as in the narrow panel
   * beside the graph, whose cards show the rest. Shown by default.
   */
  readonly sidePanel?: boolean;
  /**
   * Whether a new opening takes the focus into the text, or the summary of a node without one; not
   * for a node opened by selecting it on the graph, whose keys go on working. Takes it by default.
   */
  readonly takeFocus?: boolean;
  readonly className?: string;
}

/**
 * The column the node is written in, in the middle of the detail: 320 px of text, about as wide
 * as the player's phone, with a gutter on either side.
 */
const NODE_COLUMN = 'mx-auto w-full max-w-[calc(320px+7rem)] px-14';

/**
 * One node over the whole screen, the place to write it. A panel on the left holds its id, the
 * nodes leading here, its choices with where they lead and a way to add the next node, and its
 * note; the rest is one piece to write in, the summary as its heading and the segments' text with
 * their themes under it. Opening a neighbour reads the story like a book.
 */
export const FocusView = ({
  draft,
  id,
  onOpen,
  onChange,
  onRename,
  onRemove,
  opening = id,
  header,
  sidePanel = true,
  takeFocus = true,
  className,
}: FocusViewProps) => {
  /**
   * The id follows the summary being written: in a new node, from when its empty summary is
   * entered till it is left, as the id of a new node is made from its summary. Holds the node's
   * numbered id, which comes back when the summary is emptied again.
   */
  const following = React.useRef<string | undefined>(undefined);
  /** The choice added last here, its text to be written first. */
  const [added, setAdded] = React.useState<{ readonly id: string; readonly index: number }>();
  const node = draft.nodes.find((candidate) => {
    return candidate.id === id;
  });
  const summaryField = React.useRef<HTMLTextAreaElement>(null);
  /**
   * Whether the node had no summary yet, spaces alone being none, when it was opened: then it is
   * summed up first, and the text editor does not take the focus. Kept for the opening, so writing
   * the summary changes nothing.
   */
  const emptySummary = node !== undefined && node.summary.trim() === '' && onChange !== undefined;
  // Settled when a node is opened, not as its summary is written or its id follows it; state, as
  // React may forget a memo.
  const [opened, setOpened] = React.useState({ opening, summaryFirst: emptySummary });
  if (opened.opening !== opening) {
    setOpened({ opening, summaryFirst: emptySummary });
  }

  const summaryFirst = opened.opening === opening ? opened.summaryFirst : emptySummary;
  // Each opening anew, even of one node with no summary after another.
  const takesFocus = React.useRef(takeFocus);
  React.useEffect(() => {
    takesFocus.current = takeFocus;
  }, [takeFocus]);
  React.useEffect(() => {
    // As the node is opened only: a focus allowed later moves nothing.
    if (opened.summaryFirst && takesFocus.current) {
      summaryField.current?.focus();
    }
  }, [opened]);
  if (node === undefined) {
    return null;
  }

  const others = new Set(
    draft.nodes.flatMap((other) => {
      return other.id === id ? [] : [other.id];
    }),
  );
  /** The open node renamed, its choices in other nodes too, and the history step named. */
  const rename = (changed: Draft, to: string, field?: string) => {
    onChange?.(renameNode(changed, id, to), field);
    if (to !== id) {
      onRename?.(id, to);
    }
  };

  /** A node's color, of its id's tag, as on the canvas. */
  const colorOf = (target: string) => {
    const index = draft.nodes.findIndex((candidate) => {
      return candidate.id === target;
    });
    return index < 0 ? undefined : tagColor(index);
  };

  const summaryOf = (target: string) =>
    draft.nodes.find((candidate) => {
      return candidate.id === target;
    })?.summary ?? target;
  const from = incoming(draft, id);
  const focusIndex = added?.id === id ? added.index : undefined;
  /** A change of the open node, as a step of the history named by `field`. */
  const edit =
    onChange === undefined
      ? undefined
      : (field: string, change: (current: DraftNode) => DraftNode) => {
          onChange(updateNode(draft, id, change), `focus:${id}:${field}`);
        };

  /** Writes a choice's text, as a step of the history of its own. */
  const writeLabel =
    edit &&
    ((index: number, label: string) => {
      edit(`choice:${index}`, (current) => ({
        ...current,
        choices: current.choices.map((other, at) => (at === index ? { ...other, label } : other)),
      }));
    });

  return (
    <div
      className={cn(
        'grid h-full min-h-0',
        sidePanel ? 'grid-cols-[20rem_minmax(0,1fr)]' : 'grid-cols-[minmax(0,1fr)]',
        className,
      )}
    >
      {sidePanel && (
        <aside className='flex min-h-0 flex-col overflow-y-auto border-r bg-muted/30 p-4'>
          {/* The tags are grey till the pointer is over the part: where the story comes from is
          only for reference here. */}
          <Section title='Odkud' icon={IconArrowsJoin} className='group/from'>
            {from.length === 0 && (
              <p className='text-sm text-muted-foreground'>Tady příběh začíná.</p>
            )}
            <div className='flex flex-col gap-1'>
              {from.map(({ from: source, choice, index }) => (
                <Source
                  key={`${source.id}-${index}`}
                  id={source.id}
                  color={colorOf(source.id)}
                  summary={source.summary}
                  label={choice.label}
                  onClick={() => {
                    onOpen(source.id);
                  }}
                />
              ))}
            </div>
          </Section>
          <Section title='Kam' icon={IconArrowsSplit}>
            {node.choices.length === 0 && (
              <p className='text-sm text-muted-foreground'>Konec příběhu, uzel nemá volby.</p>
            )}
            <ChoiceList
              node={node}
              colorOf={colorOf}
              summaryOf={summaryOf}
              onOpen={onOpen}
              onMove={
                onChange &&
                ((index, offset) => {
                  onChange(moveChoice(draft, id, index, offset));
                })
              }
              onRemove={
                onChange &&
                ((index) => {
                  onChange(removeChoice(draft, id, index));
                })
              }
            />
            {onChange !== undefined && (
              <AddChoice
                draft={draft}
                id={id}
                colorOf={colorOf}
                onAdd={(target) => {
                  // The open node stays open; the new node is opened by its tag when wanted. The new
                  // choice's text is written first.
                  onChange(linkChoice(draft, id, 'new', target).draft);
                  setAdded({ id, index: node.choices.length });
                }}
              />
            )}
          </Section>
          <Section title='Poznámka pro převod' icon={IconNote}>
            <div className={cn('flex text-sm text-muted-foreground', FIELD_BOX)}>
              <Field
                value={node.note ?? ''}
                placeholder='Podmínky, stav, QR kód místo tlačítek…'
                onChange={
                  edit &&
                  ((note) => {
                    edit('note', (current) => withNote(current, note));
                  })
                }
                // Three lines at least, so it reads as a place for more than a word.
                className='min-h-[3lh]'
              />
            </div>
          </Section>
          <Section title='Naposledy upraveno' icon={IconClock}>
            <p className='text-sm text-muted-foreground'>
              {node.updatedAt === undefined ? 'Zatím neupraveno' : editedAt(node.updatedAt)}
            </p>
          </Section>
          {onRemove !== undefined && (
            <div className='-mx-4 mt-auto border-t px-4 pt-3'>
              <RemoveButton
                title='Smazat uzel'
                question={`Smazat uzel ${node.id}?`}
                detail='Volby, které do něj vedou, se smažou taky. Vrátit to jde tlačítkem Zpět.'
                onConfirm={onRemove}
                className='flex items-center gap-2 px-2 py-1.5 text-sm'
              >
                <IconTrash className='size-4' /> Smazat uzel
              </RemoveButton>
            </div>
          )}
        </aside>
      )}
      {/* One piece to write in: the summary on top, the segments' text under it, the choices at
        the bottom; lines across the whole width part them. */}
      <main className='flex min-h-0 min-w-0 flex-col'>
        {header?.(
          <IdEditor
            // A new node, a new field.
            key={node.id}
            id={node.id}
            color={colorOf(id)}
            onId={
              onChange &&
              ((typed) => {
                following.current = undefined;
                rename(draft, draftNodeId(typed, others));
              })
            }
          />,
        )}
        {/* The summary and the choices stay in place; only the text between them scrolls. */}
        <div className='shrink-0 border-b'>
          <div className={cn(NODE_COLUMN, 'relative py-4')}>
            {/* The summary above the text, named, with no ground of its own: it says what happens
            in the node, the players never read it. In line with the text under it. */}
            <label className='flex flex-col gap-2'>
              <span className='text-xs font-medium tracking-widest text-muted-foreground uppercase'>
                Shrnutí
              </span>
              <Field
                value={node.summary}
                placeholder='Co se v uzlu stane, jednou větou'
                onFocus={() => {
                  following.current =
                    node.summary.trim() === '' && isNewNodeId(node.id) ? node.id : undefined;
                }}
                onBlur={() => {
                  following.current = undefined;
                }}
                onChange={
                  edit &&
                  ((summary) => {
                    if (following.current !== undefined) {
                      rename(
                        updateNode(draft, id, (current) => ({ ...current, summary })),
                        draftNodeId(summary, others, following.current),
                        // One step of the history while the id follows, though it changes each
                        // time: keyed by the numbered id the node had when the summary was focused,
                        // which stays the same, so another node's summary is a step of its own.
                        `focus:${following.current}:following-summary`,
                      );
                      return;
                    }

                    edit('summary', (current) => ({ ...current, summary }));
                  })
                }
                inputRef={summaryField}
                className='text-base leading-6'
              />
            </label>
            {/* On the line under the summary, which is the first segment's divider too. */}
            <FirstSegmentTools
              theme={node.segments[0]?.theme}
              note={node.segments[0]?.note}
              onNote={
                edit &&
                ((note) => {
                  edit('segments:first-note', (current) => ({
                    ...current,
                    segments: current.segments.map((segment, index) => {
                      if (index !== 0) {
                        return segment;
                      }

                      const { note: _old, ...rest } = segment;
                      return note.trim() === '' ? rest : { ...rest, note };
                    }),
                  }));
                })
              }
              onTheme={
                edit &&
                ((theme) => {
                  edit('segments:first-theme', (current) => ({
                    ...current,
                    segments: current.segments.map((segment, index) => {
                      if (index !== 0) {
                        return segment;
                      }

                      const { theme: _old, ...rest } = segment;
                      return theme === undefined ? rest : { ...rest, theme };
                    }),
                  }));
                })
              }
            />
          </div>
        </div>
        <div className='flex min-h-0 flex-1 flex-col overflow-y-auto'>
          <div className={cn(NODE_COLUMN, 'flex flex-1 flex-col pt-7 pb-5')}>
            {/* Keyed by the opening, so its undo history does not reach into the node opened
            before, and a rename while the summary is written does not start it anew. */}
            <SegmentEditor
              key={opening}
              value={node.segments}
              {...(edit === undefined
                ? { readOnly: true }
                : {
                    onChange: (segments) => {
                      edit('segments', (current) => ({ ...current, segments }));
                    },
                  })}
              // Not over the summary to be written first; the strict mode of development makes the
              // text editor anew after the summary took the focus, so the order of effects is no
              // help.
              autoFocus={takeFocus && !summaryFirst}
              firstThemeOutside
              fontSize={18}
              // The rest of the height, so a click anywhere below the text writes.
              className='min-h-64 flex-1'
            />
          </div>
        </div>
        <div className='shrink-0 border-t'>
          <div className={cn(NODE_COLUMN, 'pt-5 pb-8')}>
            <ChoiceButtons
              node={node}
              summaryOf={summaryOf}
              onLabel={writeLabel}
              onOpen={onOpen}
              focusIndex={focusIndex}
            />
          </div>
        </div>
      </main>
    </div>
  );
};
