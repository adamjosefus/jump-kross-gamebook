import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';

import type { DraftSegment } from './draft';
import { SAMPLE_DRAFT } from './sample-draft';
import { segmentsToDoc } from './segment-doc';
import { SegmentEditor } from './segment-editor';

/** The editor beside the text it holds, so what the keys do to the segments can be seen. */
const WithText = ({ initial }: { readonly initial: readonly DraftSegment[] }) => {
  const [segments, setSegments] = React.useState(initial);
  return (
    <div className='grid max-w-5xl grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-8'>
      <SegmentEditor value={segments} onChange={setSegments} autoFocus />
      <pre className='overflow-auto rounded-md bg-muted p-3 text-xs text-muted-foreground'>
        {segmentsToDoc(segments)}
        {'\n\n'}
        {JSON.stringify(segments, null, 2)}
      </pre>
    </div>
  );
};

const meta = {
  title: 'Editor/Segmenty',
  component: WithText,
  parameters: {
    docs: {
      description: {
        component:
          '`---` (nebo `—-`) a Enter rozdělí segment, `/` na začátku řádku nabídne příkazy, poznámka je v popoveru oddělovače, Backspace na začátku segmentu ho spojí s předchozím.',
      },
    },
  },
} satisfies Meta<typeof WithText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  name: 'Prázdný',
  args: { initial: [{ text: '' }] },
};

export const Node: Story = {
  name: 'Uzel',
  args: { initial: SAMPLE_DRAFT.nodes[0].segments },
};

export const ManyThemes: Story = {
  name: 'Hodně témat',
  args: {
    initial: [
      { theme: 'intro', text: '# Poklad starého mlýna' },
      { text: 'Hledá se ztracený poklad mlynáře Matěje. **Kdo ho najde dřív?**' },
      { theme: 'green', text: '_V lese je ticho._', note: 'Ráno, mlha.' },
      { theme: 'red', text: '„Stůjte!“ ozve se za vámi.' },
      { theme: 'letter', text: 'Milý Matěji,\n\npoklad je tam, kde voda nepadá.' },
      { theme: 'description', text: 'Dopis najdete u mlýnského kola.' },
    ],
  },
};

/** Everything of markdown the player renders, its marks hidden away from the cursor. */
export const Markdown: Story = {
  name: 'Markdown',
  args: {
    initial: [
      {
        text: [
          '# Poklad starého mlýna',
          '',
          '## Kapitola první',
          '',
          '### U mlýnského kola',
          '',
          'Text s **tučným slovem**, *kurzívou* a `kódem 1234`.',
          '',
          '> Kdo hledá, najde.',
          '',
          '- chleba',
          '- rohlíky',
          '',
          '1. Jít ke mlýnu',
          '2. Najít kolo',
        ].join('\n'),
      },
    ],
  },
};
