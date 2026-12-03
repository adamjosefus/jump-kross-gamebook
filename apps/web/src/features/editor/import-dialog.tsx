import {
  IconAlertTriangle,
  IconBraces,
  IconClipboardText,
  IconSchema,
  IconUpload,
} from '@tabler/icons-react';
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
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ToolbarMenu } from '@/features/story/graph-toolbar';

import { choicesText, nodesText, type Draft } from './draft';
import { draftOfText } from './draft-file';
import { fromMermaid, type MermaidImport } from './draft-mermaid';

/**
 * Where an import comes from: a Mermaid diagram pasted as text, or a file picked on the disk, a
 * Mermaid diagram or a draft, already read.
 */
export type ImportSource =
  | { readonly kind: 'text' }
  | { readonly kind: 'file'; readonly name: string; readonly read: MermaidImport };

/** What a file picked to import holds: a draft by its `.json`, a Mermaid diagram otherwise. */
const readImportFile = async (file: File): Promise<ImportSource> => {
  let text: string;
  try {
    text = await file.text();
  } catch {
    return {
      kind: 'file',
      name: file.name,
      read: { kind: 'error', message: `Soubor ${file.name} se nepodařilo přečíst.` },
    };
  }

  if (!file.name.toLowerCase().endsWith('.json')) {
    return { kind: 'file', name: file.name, read: fromMermaid(text) };
  }

  const draft = draftOfText(text);
  return {
    kind: 'file',
    name: file.name,
    read:
      draft === undefined
        ? { kind: 'error', message: 'Soubor nemá tvar konceptu.' }
        : { kind: 'draft', draft, skipped: [] },
  };
};

/** What the file pickers of the import offer, by what is imported. */
const MERMAID_ACCEPT = '.mmd,.mermaid,.md,.txt,text/plain,text/markdown';
const DRAFT_ACCEPT = '.json,application/json';

/**
 * The menu of what can be brought into the draft open now: a Mermaid diagram from a file or as
 * text, or another draft. Each replaces the whole draft, after the dialog warns.
 */
export const ImportMenu = ({ onImport }: { readonly onImport: (source: ImportSource) => void }) => {
  const mermaidPicker = React.useRef<HTMLInputElement>(null);
  const draftPicker = React.useRef<HTMLInputElement>(null);
  /** Whether the menu closes by an item chosen, not by Esc or a click outside. */
  const chose = React.useRef(false);
  const picked = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // The same file picked again is read again.
    event.target.value = '';
    if (file !== undefined) {
      void readImportFile(file).then(onImport);
    }
  };

  return (
    <>
      <ToolbarMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant='ghost' size='icon-sm' aria-label='Import'>
                <IconUpload />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent sideOffset={6}>Import</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          align='end'
          className='w-72'
          // After an item chosen the focus is not given back to the icon, whose tooltip would
          // show and stay; closed by Esc it is, so the keyboard keeps its place in the toolbar.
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
              mermaidPicker.current?.click();
            }}
          >
            <IconSchema />
            <span className='flex flex-col'>
              Mermaid ze souboru…
              <span className='text-xs text-muted-foreground'>Diagram .mmd, třeba z exportu</span>
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              chose.current = true;
              onImport({ kind: 'text' });
            }}
          >
            <IconClipboardText />
            <span className='flex flex-col'>
              Mermaid jako text…
              <span className='text-xs text-muted-foreground'>Vložený diagram, třeba od LLM</span>
            </span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              chose.current = true;
              draftPicker.current?.click();
            }}
          >
            <IconBraces />
            <span className='flex flex-col'>
              Koncept (JSON)…
              <span className='text-xs text-muted-foreground'>Obsah jiného souboru konceptu</span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </ToolbarMenu>
      {/* Outside the menu, which is gone once an item is chosen. */}
      <input
        ref={mermaidPicker}
        type='file'
        accept={MERMAID_ACCEPT}
        className='hidden'
        onChange={picked}
      />
      <input
        ref={draftPicker}
        type='file'
        accept={DRAFT_ACCEPT}
        className='hidden'
        onChange={picked}
      />
    </>
  );
};

/** What the editor found, e.g. „3 uzly a 4 volby“. */
const foundText = (draft: Draft) => {
  const choices = draft.nodes.reduce((sum, node) => {
    return sum + node.choices.length;
  }, 0);
  return `${nodesText(draft.nodes.length)} a ${choicesText(choices)}`;
};

/** What a diagram written by hand may look like, for the empty field. */
const PLACEHOLDER = `flowchart TD
  pekarna[Tým dorazí k pekárně] --> les[Vydá se do lesa]
  pekarna -->|Přes most| reka[Přejde řeku]
  les --> konec[Konec]
  reka --> konec`;

/**
 * An import about to replace the draft open now: what the editor found in it, or why there is no
 * draft in it, and a warning naming the file and how much it overwrites. Only „Přepsat koncept“
 * replaces it, as one step undo takes back. A diagram pasted as text is read as it is typed.
 */
export const ImportDialog = ({
  source,
  fileName,
  nodes,
  onReplace,
  onCancel,
}: {
  /** Closed without one. */
  readonly source: ImportSource | undefined;
  /** The file the draft open now is in, and how many nodes it has, for the warning. */
  readonly fileName: string;
  readonly nodes: number;
  readonly onReplace: (draft: Draft) => void;
  readonly onCancel: () => void;
}) => {
  // The import shown last, still in the dialog while it closes, so its content does not change.
  const [shown, setShown] = React.useState(source);
  if (source !== undefined && source !== shown) {
    setShown(source);
  }

  const [text, setText] = React.useState('');
  const field = React.useRef<HTMLTextAreaElement>(null);
  const typed = React.useMemo(
    () => (shown?.kind !== 'text' || text.trim() === '' ? undefined : fromMermaid(text)),
    [shown, text],
  );
  const read = shown?.kind === 'file' ? shown.read : typed;
  const draft = read?.kind === 'draft' ? read.draft : undefined;

  return (
    <Dialog
      open={source !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          onCancel();
        }
      }}
    >
      <DialogContent
        className='flex max-h-[90vh] flex-col sm:max-w-2xl'
        // The field takes the focus when there is one to write into.
        onOpenAutoFocus={(event) => {
          if (field.current !== null) {
            event.preventDefault();
            field.current.focus();
          }
        }}
        // Closed, the field starts empty next time.
        onCloseAutoFocus={() => {
          setText('');
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {shown?.kind === 'file' ? `Import ${shown.name}` : 'Import diagramu Mermaid'}
          </DialogTitle>
          <DialogDescription>
            {shown?.kind === 'text'
              ? 'Vložte vývojový diagram (flowchart), třeba odpověď LLM. Koncept z něj přepíše ten, který je teď otevřený.'
              : 'Koncept ze souboru přepíše ten, který je teď otevřený.'}
          </DialogDescription>
        </DialogHeader>
        {shown?.kind === 'text' && (
          <Textarea
            ref={field}
            aria-label='Diagram Mermaid'
            value={text}
            placeholder={PLACEHOLDER}
            spellCheck={false}
            onChange={(event) => {
              setText(event.target.value);
            }}
            className='[field-sizing:fixed] h-64 min-h-0 resize-none font-mono text-xs md:text-xs'
          />
        )}
        <p aria-live='polite' className='text-sm'>
          {read?.kind === 'error' && <span className='text-destructive'>{read.message}</span>}
          {draft !== undefined && (
            <span className='text-muted-foreground'>Nalezeno: {foundText(draft)}.</span>
          )}
        </p>
        {/* Also with no draft at all, where they may be why. */}
        {read?.skipped !== undefined && read.skipped.length > 0 && (
          <div className='flex min-w-0 flex-col gap-1 text-sm'>
            <span className='text-muted-foreground'>Tyto řádky editor nepřečetl a vynechá je:</span>
            <pre className='max-h-32 overflow-auto rounded-md bg-muted px-2 py-1 text-xs'>
              {read.skipped.join('\n')}
            </pre>
          </div>
        )}
        <p className='flex items-start gap-2 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100'>
          <IconAlertTriangle className='mt-0.5 size-4 shrink-0' />
          <span>
            Import přepíše celý koncept v souboru <code>{fileName}</code> ({nodesText(nodes)}).
            Vrátit ho jde tlačítkem Zpět v liště nebo ⌘Z.
          </span>
        </p>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant='outline'>Zrušit</Button>
          </DialogClose>
          <Button
            variant='destructive'
            disabled={draft === undefined}
            onClick={() => {
              if (draft !== undefined) {
                onReplace(draft);
              }
            }}
          >
            Přepsat koncept
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
