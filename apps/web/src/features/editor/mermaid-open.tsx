import { IconAlertTriangle, IconDeviceFloppy } from '@tabler/icons-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

import { choicesText, nodesText } from './draft';
import { diagramDraftName, type OpenedDiagram } from './draft-file';
import { fromMermaid } from './draft-mermaid';

/** What the editor found in a diagram, e.g. „3 uzly a 4 volby“. */
const foundText = (diagram: OpenedDiagram) => {
  const choices = diagram.draft.nodes.reduce((sum, node) => {
    return sum + node.choices.length;
  }, 0);
  return `${nodesText(diagram.draft.nodes.length)} a ${choicesText(choices)}`;
};

/** The lines of a diagram the draft leaves out, when there are any. */
const Skipped = ({ diagram }: { readonly diagram: OpenedDiagram | undefined }) => {
  if (diagram === undefined || diagram.skipped.length === 0) {
    return null;
  }

  return (
    <div className='flex min-w-0 flex-col gap-1 text-sm'>
      <span className='text-muted-foreground'>Tyto řádky editor nepřečetl a vynechá je:</span>
      <pre className='max-h-32 overflow-auto rounded-md bg-muted px-2 py-1 text-xs'>
        {diagram.skipped.join('\n')}
      </pre>
    </div>
  );
};

/** Why saving the draft file failed; shown in the dialog, which covers the page under it. */
const SaveError = ({ error }: { readonly error: string | undefined }) =>
  error === undefined ? null : (
    <p role='alert' className='text-sm text-destructive'>
      {error}
    </p>
  );

/** The button that saves a diagram's draft into a new file, named as it will be offered. */
const SaveButton = ({
  diagram,
  onSave,
}: {
  readonly diagram: OpenedDiagram | undefined;
  readonly onSave: (diagram: OpenedDiagram) => void;
}) => (
  <Button
    disabled={diagram === undefined}
    onClick={() => {
      if (diagram !== undefined) {
        onSave(diagram);
      }
    }}
  >
    <IconDeviceFloppy /> Uložit jako {diagram === undefined ? '' : diagramDraftName(diagram)}…
  </Button>
);

/**
 * A Mermaid diagram just opened: what the editor found in it, and the way on, a draft file of its
 * own next to it. The diagram stays as it was; the editor writes only into the new file.
 */
export const DiagramDialog = ({
  diagram,
  error,
  onSave,
  onCancel,
}: {
  /** Closed without one. */
  readonly diagram: OpenedDiagram | undefined;
  readonly error: string | undefined;
  readonly onSave: (diagram: OpenedDiagram) => void;
  readonly onCancel: () => void;
}) => (
  <Dialog
    open={diagram !== undefined}
    onOpenChange={(open) => {
      if (!open) {
        onCancel();
      }
    }}
  >
    <DialogContent className='sm:max-w-lg'>
      <DialogHeader>
        <DialogTitle>Diagram {diagram?.handle?.name}</DialogTitle>
        <DialogDescription>
          V diagramu je {diagram === undefined ? '' : foundText(diagram)}. Editor z něj založí nový
          koncept: vyberete, kam uložit soubor JSON, a dál se píše do něj. Diagram zůstane, jak je.
        </DialogDescription>
      </DialogHeader>
      <Skipped diagram={diagram} />
      <SaveError error={error} />
      <DialogFooter>
        <DialogClose asChild>
          <Button variant='outline'>Zrušit</Button>
        </DialogClose>
        <SaveButton diagram={diagram} onSave={onSave} />
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

/** What a diagram written by hand may look like, for the empty field. */
const PLACEHOLDER = `flowchart TD
  pekarna[Tým dorazí k pekárně] --> les[Vydá se do lesa]
  pekarna -->|Přes most| reka[Přejde řeku]
  les --> konec[Konec]
  reka --> konec`;

/** The draft open now, which a pasted diagram replaces. */
export interface ReplacedDraft {
  readonly fileName: string;
  readonly nodes: number;
}

/**
 * A Mermaid diagram pasted as text, as an LLM writes it: what the editor found in it as it is
 * written, and the way on. With a draft open, the diagram replaces it in its file, after a warning,
 * as one step undo takes back; without one, it goes into a new draft file the author names.
 */
export const PasteDiagramDialog = ({
  open,
  replacing,
  error,
  onSave,
  onCancel,
}: {
  readonly open: boolean;
  /** The draft open now; none on the start screen. */
  readonly replacing?: ReplacedDraft;
  readonly error: string | undefined;
  /** Saves the diagram's draft: in place of `replacing`, or into a new file. */
  readonly onSave: (diagram: OpenedDiagram) => void;
  readonly onCancel: () => void;
}) => {
  const [text, setText] = React.useState('');
  const field = React.useRef<HTMLTextAreaElement>(null);
  const read = React.useMemo(() => (text.trim() === '' ? undefined : fromMermaid(text)), [text]);
  const diagram: OpenedDiagram | undefined =
    read?.kind === 'draft' ? { draft: read.draft, skipped: read.skipped } : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onCancel();
        }
      }}
    >
      <DialogContent
        className='flex max-h-[90vh] flex-col sm:max-w-2xl'
        // The field takes the focus, opened from the start screen or from the menu alike.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          field.current?.focus();
        }}
        // Closed, the field starts empty next time.
        onCloseAutoFocus={() => {
          setText('');
        }}
      >
        <DialogHeader>
          <DialogTitle>Vložit diagram Mermaid</DialogTitle>
          <DialogDescription>
            Vložte vývojový diagram (<code>flowchart</code>), třeba odpověď LLM.{' '}
            {replacing === undefined
              ? 'Editor z něj založí nový koncept: vyberete, kam uložit soubor JSON, a dál se píše do něj.'
              : 'Koncept z něj nahradí ten, který je teď otevřený.'}
          </DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label='Diagram Mermaid'
          value={text}
          placeholder={PLACEHOLDER}
          spellCheck={false}
          ref={field}
          onChange={(event) => {
            setText(event.target.value);
          }}
          className='[field-sizing:fixed] h-64 min-h-0 resize-none font-mono text-xs md:text-xs'
        />
        <p aria-live='polite' className='text-sm'>
          {read?.kind === 'error' && <span className='text-destructive'>{read.message}</span>}
          {diagram !== undefined && (
            <span className='text-muted-foreground'>V diagramu je {foundText(diagram)}.</span>
          )}
        </p>
        <Skipped diagram={diagram} />
        {replacing !== undefined && (
          <p className='flex items-start gap-2 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100'>
            <IconAlertTriangle className='mt-0.5 size-4 shrink-0' />
            <span>
              Diagram přepíše celý koncept v souboru <code>{replacing.fileName}</code> (
              {nodesText(replacing.nodes)}). Vrátit ho jde tlačítkem Zpět v liště nebo ⌘Z.
            </span>
          </p>
        )}
        <SaveError error={error} />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant='outline'>Zrušit</Button>
          </DialogClose>
          {replacing === undefined ? (
            <SaveButton diagram={diagram} onSave={onSave} />
          ) : (
            <Button
              variant='destructive'
              disabled={diagram === undefined}
              onClick={() => {
                if (diagram !== undefined) {
                  onSave(diagram);
                }
              }}
            >
              Přepsat koncept
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
