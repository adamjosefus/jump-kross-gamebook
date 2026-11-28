import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';
import { fn } from 'storybook/test';

import { TooltipProvider } from '@/components/ui/tooltip';

import type { Draft } from './draft';
import { DraftCanvas } from './draft-canvas';
import { SAMPLE_DRAFT } from './sample-draft';

/** The canvas over a draft kept in the story, so drawn out nodes and edges stay. */
const Editing = ({
  initial,
  onOpen,
}: {
  readonly initial: Draft;
  readonly onOpen?: (id: string) => void;
}) => {
  const [draft, setDraft] = React.useState(initial);
  return (
    <DraftCanvas draft={draft} onChange={setDraft} {...(onOpen === undefined ? {} : { onOpen })} />
  );
};

const meta = {
  title: 'Editor/Plátno',
  component: Editing,
  decorators: [
    (Story) => (
      <TooltipProvider>
        <div className='h-[calc(100vh-4rem)] rounded-lg border'>
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
  args: { onOpen: fn() },
  parameters: {
    docs: {
      description: {
        component:
          'Klik uzel vybere a vycentruje, dvojklik, Enter nebo mezerník ho otevře v detailu. Kolečko v rohu karty přetáhněte na uzel, nebo do prázdna pro nový uzel; Esc nebo pravé tlačítko tažení zruší.',
      },
    },
  },
} satisfies Meta<typeof Editing>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sample: Story = {
  name: 'Ukázkový koncept',
  args: { initial: SAMPLE_DRAFT },
};

export const OneNode: Story = {
  name: 'Jeden uzel',
  args: {
    initial: {
      version: 1,
      nodes: [{ id: 'uzel', summary: 'První uzel', segments: [{ text: '' }], choices: [] }],
    },
  },
};

export const Problems: Story = {
  name: 'Uzly s problémy',
  args: {
    initial: {
      version: 1,
      starts: ['domov'],
      nodes: [
        {
          id: 'domov',
          summary: 'Tým stojí doma a rozhoduje se',
          segments: [{ text: 'Kam dál?' }],
          // Two choices of the same text: a problem of this node.
          choices: [
            { label: 'Ven', to: 'park' },
            { label: 'Ven', to: 'obchod' },
          ],
        },
        { id: 'park', summary: 'Procházka parkem', segments: [{ text: '' }], choices: [] },
        { id: 'obchod', summary: 'Nákup v obchodě', segments: [{ text: '' }], choices: [] },
        // Nothing leads here and it is not the start: it hangs loose.
        { id: 'sklep', summary: 'Zapomenutý sklep', segments: [{ text: '' }], choices: [] },
      ],
    },
  },
};

export const Empty: Story = {
  name: 'Prázdný koncept',
  args: { initial: { version: 1, starts: [], nodes: [] } },
};
