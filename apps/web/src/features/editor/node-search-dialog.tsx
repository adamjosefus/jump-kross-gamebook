import { IconSearch } from '@tabler/icons-react';
import * as React from 'react';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { tagColor } from '@/features/story/tag-colors';
import { cn } from '@/lib/utils';

import type { Draft } from './draft';
import { IdTag } from './focus-panel';
import { MAX_MATCHES, searchNodes, type MatchField } from './node-search';

/** What the result says about where the words were found, when it shows a piece of the text. */
const FIELD_TEXT: Readonly<Record<MatchField, string>> = {
  id: 'id',
  summary: 'shrnutí',
  segment: 'text',
  choice: 'volba',
  note: 'poznámka',
};

/**
 * A search through the nodes of the draft by their id, summary, text, choices and notes, as a
 * dialog over the canvas. The arrows move through the results, Enter or a click picks one, Esc
 * closes it.
 */
export const NodeSearchDialog = ({
  draft,
  open,
  onOpenChange,
  onPick,
}: {
  readonly draft: Draft;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The node picked; the dialog closes after it. */
  readonly onPick: (id: string) => void;
}) => {
  const [query, setQuery] = React.useState('');
  /** The result the arrows stand on, which Enter picks. */
  const [active, setActive] = React.useState(0);
  // One more than shown, to tell whether some are left out.
  const found = React.useMemo(() => searchNodes(draft, query, MAX_MATCHES + 1), [draft, query]);
  const matches = React.useMemo(() => found.slice(0, MAX_MATCHES), [found]);
  const list = React.useRef<HTMLUListElement>(null);
  const shown = Math.min(active, Math.max(0, matches.length - 1));
  // Each search starts empty.
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setQuery('');
      setActive(0);
    }
  }

  // The result the arrows moved to stays in sight.
  React.useEffect(() => {
    list.current?.children[shown]?.scrollIntoView({ block: 'nearest' });
  }, [shown]);

  /** A node was picked: the focus is not given back to what opened the search; see below. */
  const picked = React.useRef(false);
  const pick = (id: string) => {
    picked.current = true;
    onOpenChange(false);
    onPick(id);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={() => {
          picked.current = false;
        }}
        // With a node picked, the focus is left on the page, not given back to the magnifier: the
        // next Enter opens the node selected, not the search again.
        onCloseAutoFocus={(event) => {
          if (picked.current) {
            event.preventDefault();
          }
        }}
        // High on the screen, so the results grow down and the field does not jump.
        className='top-[15vh] flex max-h-[70vh] translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl data-open:slide-in-from-top-2'
      >
        <DialogTitle className='sr-only'>Hledat uzel</DialogTitle>
        <DialogDescription className='sr-only'>
          Hledá v id, shrnutí, textu, volbách a poznámkách uzlů.
        </DialogDescription>
        <label className='flex items-center gap-2 border-b px-3'>
          <IconSearch className='size-4 shrink-0 text-muted-foreground' />
          <input
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the dialog is opened to type into it
            autoFocus
            role='combobox'
            aria-expanded={matches.length > 0}
            aria-controls='node-search-results'
            aria-activedescendant={matches.length > 0 ? `node-search-${shown}` : undefined}
            className='h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground'
            placeholder='Hledat uzel podle id, shrnutí nebo textu…'
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                setActive(
                  matches.length === 0 ? 0 : (shown + step + matches.length) % matches.length,
                );
                return;
              }

              const match = matches[shown];
              if (event.key === 'Enter' && match !== undefined) {
                event.preventDefault();
                pick(match.node.id);
              }
            }}
          />
        </label>
        {query.trim() === '' ? (
          <p className='px-3 py-6 text-center text-sm text-muted-foreground'>
            Pište id, shrnutí, kus textu, volbu nebo poznámku. Diakritika ani velká písmena nehrají
            roli.
          </p>
        ) : matches.length === 0 ? (
          <p className='px-3 py-6 text-center text-sm text-muted-foreground'>
            Žádný uzel neodpovídá „{query.trim()}“.
          </p>
        ) : (
          <ul
            ref={list}
            id='node-search-results'
            role='listbox'
            aria-label='Nalezené uzly'
            className='min-h-0 flex-1 overflow-y-auto p-1'
          >
            {matches.map((match, place) => (
              // The field keeps the focus; the arrows move through the results.
              // oxlint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={match.node.id}
                id={`node-search-${place}`}
                role='option'
                aria-selected={place === shown}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 rounded-md px-2 py-1.5',
                  place === shown && 'bg-accent text-accent-foreground',
                )}
                onMouseMove={() => {
                  setActive(place);
                }}
                onClick={() => {
                  pick(match.node.id);
                }}
              >
                <span className='flex min-w-0 items-center gap-2'>
                  <IdTag id={match.node.id} color={tagColor(match.index)} />
                  <span className='truncate'>
                    {match.node.summary === '' ? (
                      <span className='text-muted-foreground'>Bez shrnutí</span>
                    ) : (
                      match.node.summary
                    )}
                  </span>
                </span>
                {match.excerpt !== undefined && (
                  <span className='truncate text-xs text-muted-foreground'>
                    <span className='font-medium'>{FIELD_TEXT[match.field]}:</span> {match.excerpt}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {found.length > MAX_MATCHES && (
          <p className='border-t px-3 py-1.5 text-xs text-muted-foreground'>
            Ukazuje se prvních {MAX_MATCHES} uzlů; zpřesněte hledání.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
};
