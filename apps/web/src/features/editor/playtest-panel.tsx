import {
  IconArrowBackUp,
  IconChevronRight,
  IconEdit,
  IconFlag,
  IconNote,
  IconRotate,
  IconX,
} from '@tabler/icons-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { NodeSegments } from '@/features/player/node-segments';
import { cn } from '@/lib/utils';

import { nodesText, type DraftNode } from './draft';
import { charactersText } from './numbers';
import { backTo, choose, playerNode, walkCharacters, type Play, type PlayWalk } from './playtest';

export interface PlaytestPanelProps {
  readonly play: Play;
  /** The way of `play` in the draft as it is now. */
  readonly walk: PlayWalk;
  readonly onPlay: (play: Play) => void;
  /** Plays again from where this play started. */
  readonly onRestart: () => void;
  /** Opens the node in the detail. */
  readonly onEdit: (id: string) => void;
  readonly onClose: () => void;
  /** Where the panel floats. */
  readonly className?: string;
}

/**
 * A play through the draft beside the canvas: the node the play stands on, as the players see it
 * on a phone, the tools of the play over it and the node's note under it. The draft has no logic,
 * so every choice is offered; the note says what the game would check.
 */
export const PlaytestPanel = ({
  play,
  walk,
  onPlay,
  onRestart,
  onEdit,
  onClose,
  className,
}: PlaytestPanelProps) => {
  const node = walk.nodes.at(-1);
  const step = walk.nodes.length;
  const ended = node !== undefined && node.choices.length === 0;
  const view = React.useMemo(() => (node === undefined ? undefined : playerNode(node)), [node]);

  return (
    <aside
      aria-label='Zkušební hraní'
      className={cn(
        'flex w-[23rem] animate-in flex-col gap-3 rounded-xl border bg-background/85 p-3 shadow-lg backdrop-blur-md fade-in slide-in-from-right-2',
        className,
      )}
    >
      <div className='flex items-center gap-1'>
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label='Krok zpět'
          title='Krok zpět: vrátit poslední volbu'
          disabled={step < 2}
          onClick={() => {
            onPlay(backTo(play, walk, step - 2));
          }}
        >
          <IconArrowBackUp />
        </Button>
        <span className='min-w-0 flex-1 truncate px-1 text-sm text-muted-foreground'>
          {node === undefined ? (
            'Hra'
          ) : (
            <>
              Uzel {step} · <code>{node.id}</code>
            </>
          )}
        </span>
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label='Upravit uzel'
          title='Upravit uzel v detailu'
          disabled={node === undefined}
          onClick={() => {
            if (node !== undefined) {
              onEdit(node.id);
            }
          }}
        >
          <IconEdit />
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
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label='Ukončit hraní'
          title='Ukončit hraní (Esc)'
          onClick={onClose}
        >
          <IconX />
        </Button>
      </div>

      {/* Exactly what the players see, in a frame of a phone's proportions. */}
      <div className='phone-preview relative mx-auto aspect-[9/18] max-h-[44rem] min-h-0 w-full flex-1 overflow-hidden rounded-[2.5rem] border-4 bg-background shadow-lg'>
        <div className='flex size-full flex-col overflow-auto font-story'>
          {view === undefined ? (
            <p className='m-auto px-8 text-center font-sans text-sm text-muted-foreground'>
              Uzel, kde hra začala, už v konceptu není.
            </p>
          ) : (
            <NodeSegments
              node={view}
              // A step further or back is another visit, which starts at the first segment.
              revision={step}
              visitScope='editor-play'
              busy={false}
              animated={false}
              onCode={() => undefined}
              onPick={(choice) => {
                onPlay(choose(play, walk, choice.index));
              }}
            />
          )}
        </div>
        <div className='pointer-events-none absolute top-2.5 left-1/2 z-50 h-7 w-24 -translate-x-1/2 rounded-full bg-black' />
        <div className='pointer-events-none absolute bottom-2 left-1/2 z-50 h-1 w-28 -translate-x-1/2 rounded-full bg-foreground/60' />
      </div>

      {ended && (
        <p className='flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm'>
          <IconFlag className='size-4 shrink-0' />
          Konec: {nodesText(step)}, {charactersText(walkCharacters(walk))}
        </p>
      )}

      {/* The game would check what the note says; the draft does not, so it is shown. */}
      {node?.note !== undefined && node.note.trim() !== '' && (
        <p className='flex gap-2 rounded-md bg-amber-100 px-3 py-2 text-sm whitespace-pre-wrap text-amber-950 dark:bg-amber-950 dark:text-amber-100'>
          <IconNote className='mt-0.5 size-4 shrink-0' />
          {node.note}
        </p>
      )}
    </aside>
  );
};

/**
 * The way of a play as a line of crumbs over the bottom of the canvas, with how much text it has;
 * a click on a crumb takes the play back there.
 */
export const PlayWayBar = ({
  play,
  walk,
  onPlay,
}: {
  readonly play: Play;
  readonly walk: PlayWalk;
  readonly onPlay: (play: Play) => void;
}) => (
  <nav
    aria-label='Cesta hry'
    className='pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border bg-background/90 px-2 py-1 text-sm shadow-md backdrop-blur-md'
  >
    {walk.nodes.map((node: DraftNode, step) => {
      const last = step === walk.nodes.length - 1;
      return (
        <React.Fragment key={`${step}-${node.id}`}>
          {step > 0 && <IconChevronRight className='size-3.5 shrink-0 text-muted-foreground' />}
          <button
            type='button'
            disabled={last}
            title={last ? node.summary : `Vrátit hru sem: ${node.summary}`}
            className={cn(
              'max-w-48 shrink-0 truncate rounded px-1.5 py-0.5',
              last ? 'font-medium' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
            onClick={() => {
              onPlay(backTo(play, walk, step));
            }}
          >
            {node.summary.trim() === '' ? node.id : node.summary}
          </button>
        </React.Fragment>
      );
    })}
    <span className='ml-2 shrink-0 text-muted-foreground'>
      {charactersText(walkCharacters(walk))}
    </span>
  </nav>
);
