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
  smoothEdges = false,
  alignEnds = false,
}: {
  readonly initial: Draft;
  readonly onOpen?: (id: string) => void;
  readonly smoothEdges?: boolean;
  readonly alignEnds?: boolean;
}) => {
  const [draft, setDraft] = React.useState(initial);
  return (
    <DraftCanvas
      draft={draft}
      onChange={setDraft}
      smoothEdges={smoothEdges}
      alignEnds={alignEnds}
      {...(onOpen === undefined ? {} : { onOpen })}
    />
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

/** A story that branches, merges and skips levels, so the arrows run far and cross. */
const BRANCHING = (
  [
    [
      'vyslech',
      'Výslech u inkvizitora',
      [
        ['Jít dál', 'chodba'],
        ['Zůstat', 'cela'],
      ],
    ],
    [
      'chodba',
      'Chodbou k bratru Vilémovi',
      [
        ['Zeptat se', 'tak_tedy_ty'],
        ['Mlčet', 'kaple'],
        ['Utéct', 'brana'],
      ],
    ],
    [
      'cela',
      'Noc v cele',
      [
        ['', 'tak_tedy_ty'],
        ['Přiznat se', 'zpoved'],
      ],
    ],
    [
      'tak_tedy_ty',
      'Inkvizitor: „Tak tedy ty.“',
      [
        ['Zapřít', 'obvineni'],
        ['Obvinit druhého', 'obvineni'],
        ['Mlčet', 'obvineni'],
        ['Utéct', 'soud'],
      ],
    ],
    [
      'kaple',
      'V kapli se modlí mnich',
      [
        ['', 'obvineni'],
        ['Jít ke zpovědi', 'zpovednice'],
      ],
    ],
    [
      'zpoved',
      'Zpověď před převorem',
      [
        ['Pokání', 'zpovednice'],
        ['Odejít', 'les'],
      ],
    ],
    ['obvineni', 'Obviňují mě z vraždy. Co teď?', [['Bránit se', 'soud']]],
    [
      'brana',
      'U brány stojí stráž',
      [
        ['Vrátit se', 'soud'],
        ['Utéct přes zeď', 'hranice'],
      ],
    ],
    [
      'soud',
      'Soud',
      [
        ['Očistili mě', 'konec_ocisteni'],
        ['Pravda', 'konec_pravda'],
        ['Hranice', 'hranice'],
        ['Utéct s františkánem', 'konec_utek'],
        ['Prošlo mi to', 'konec_proslo'],
      ],
    ],
    [
      'zpovednice',
      'Ve zpovědnici',
      [
        ['Upálili ji', 'konec_upalena'],
        ['Pravda', 'konec_pravda'],
      ],
    ],
    [
      'les',
      'Bloudím lesem',
      [
        ['', 'konec_upalena'],
        ['', 'konec_proslo'],
      ],
    ],
    ['hranice', 'Konec: Hranice', []],
    ['konec_ocisteni', 'Konec: Očistili mě', []],
    ['konec_pravda', 'Pravda: zabil jsem ho já', []],
    ['konec_utek', 'Konec: Utíkám s františkánem', []],
    ['konec_proslo', 'Konec: Prošlo mi to', []],
    ['konec_upalena', 'Konec: Upálili ji jako čarodějnici', []],
  ] as const
).map(([id, summary, choices]) => ({
  id,
  summary,
  segments: [{ text: '' }],
  choices: choices.map(([label, to]) => ({ label, to })),
}));

const BRANCHING_DRAFT: Draft = { version: 1, starts: ['vyslech'], nodes: BRANCHING };

export const SmoothEdges: Story = {
  name: 'Plynulé šipky',
  args: { initial: BRANCHING_DRAFT, smoothEdges: true },
};

export const AlignedEnds: Story = {
  name: 'Zarovnané konce',
  args: { initial: BRANCHING_DRAFT, alignEnds: true },
};
