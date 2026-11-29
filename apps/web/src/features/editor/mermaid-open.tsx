import { IconDeviceFloppy } from '@tabler/icons-react';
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

import { choicesText, nodesText } from './draft';
import { draftNameOf, type OpenedDiagram } from './draft-file';

/**
 * A Mermaid diagram just opened: what the editor found in it, and the way on, a draft file of its
 * own next to it. The diagram stays as it was; the editor writes only into the new file.
 */
export const DiagramDialog = ({
  diagram,
  onSave,
  onCancel,
}: {
  /** Closed without one. */
  readonly diagram: OpenedDiagram | undefined;
  readonly onSave: (diagram: OpenedDiagram) => void;
  readonly onCancel: () => void;
}) => {
  const choices =
    diagram?.draft.nodes.reduce((sum, node) => {
      return sum + node.choices.length;
    }, 0) ?? 0;

  return (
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
          <DialogTitle>Diagram {diagram?.handle.name}</DialogTitle>
          <DialogDescription>
            V diagramu je {nodesText(diagram?.draft.nodes.length ?? 0)} a {choicesText(choices)}.
            Editor z něj založí nový koncept: vyberete, kam uložit soubor JSON, a dál se píše do
            něj. Diagram zůstane, jak je.
          </DialogDescription>
        </DialogHeader>
        {diagram !== undefined && diagram.skipped.length > 0 && (
          <div className='flex min-w-0 flex-col gap-1 text-sm'>
            <span className='text-muted-foreground'>Tyto řádky editor nepřečetl a vynechá je:</span>
            <pre className='max-h-32 overflow-auto rounded-md bg-muted px-2 py-1 text-xs'>
              {diagram.skipped.join('\n')}
            </pre>
          </div>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant='outline'>Zrušit</Button>
          </DialogClose>
          <Button
            onClick={() => {
              if (diagram !== undefined) {
                onSave(diagram);
              }
            }}
          >
            <IconDeviceFloppy /> Uložit jako{' '}
            {diagram === undefined ? '' : draftNameOf(diagram.handle.name)}…
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
