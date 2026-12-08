import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';

import { TooltipProvider } from '@/components/ui/tooltip';

import type { DraftNode } from './draft';
import { DraftNodeCard } from './draft-node-card';
import { SAMPLE_DRAFT } from './sample-draft';

const [start, shops, riddle, bakery] = SAMPLE_DRAFT.nodes;

const LONG: DraftNode = {
  id: 'dlouhy_dopis_od_mlynare',
  summary: 'Tým najde ve mlýně dlouhý dopis od mlynáře, který vysvětluje, kde hledat poklad',
  note: 'Dopis je dlouhý schválně, ať si ho přečtou celý.',
  segments: [
    {
      theme: 'letter',
      text: 'Milý Matěji,\n\npíšu Ti, protože už nevím, komu jinému. Poklad, o kterém jsme spolu mluvili, jsem schoval tam, kde voda nepadá, ale stojí. Kdo ho najde, ať se o něj rozdělí s těmi, kdo ho potřebují.\n\nTvůj starý přítel',
    },
    { theme: 'red', text: 'Za dveřmi se ozvou kroky.' },
  ],
  choices: [{ label: 'Schovat dopis', to: 'x' }],
};

const MANY: DraftNode = {
  id: 'krizovatka',
  summary: 'Křižovatka u mlýna',
  segments: [{ text: 'Cesty vedou všemi směry.' }],
  choices: [
    { label: 'Na sever k lesu', to: 'a' },
    { label: 'Na jih k řece', to: 'b' },
    { label: 'Na východ do vesnice', to: 'c' },
    { label: 'Na západ k mlýnu', to: 'd' },
    { label: 'Zůstat stát', to: 'e' },
    { label: 'Vrátit se', to: 'f' },
  ],
};

const meta = {
  title: 'Editor/Karta uzlu',
  component: DraftNodeCard,
  decorators: [
    (Story) => (
      <TooltipProvider>
        <Story />
      </TooltipProvider>
    ),
  ],
} satisfies Meta<typeof DraftNodeCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Close: Story = {
  name: 'Zblízka',
  args: { node: bakery },
};

export const Far: Story = {
  name: 'Zdálky',
  args: { node: bakery, far: true },
};

export const Start: Story = {
  name: 'Začátek',
  args: { node: start, start: true },
};

export const End: Story = {
  name: 'Konec',
  args: { node: SAMPLE_DRAFT.nodes.at(-1)! },
};

export const NextArrow: Story = {
  name: 'Šipka Další',
  args: { node: riddle },
};

export const Selected: Story = {
  name: 'Vybraný',
  args: { node: shops, selected: true },
};

export const LongText: Story = {
  name: 'Dlouhý text',
  args: { node: LONG },
};

export const ManyChoices: Story = {
  name: 'Hodně voleb',
  args: { node: MANY },
};

export const NoSummary: Story = {
  name: 'Bez shrnutí',
  args: { node: { ...bakery, summary: '' }, far: true },
};

const CHURCH: DraftNode = {
  id: 'kostel',
  summary:
    'Běžím do kostela. Na ambitu mě chytne kamarád.\nKamarád: „Kde jsi byl? Tvůj mistr… je mrtvý.“\nJá: „Cože? To není možné.“',
  segments: [{ text: '' }],
  choices: [{ label: 'Jít dál', to: 'x' }],
};

/** The summary from afar at its largest, as the canvas makes it when zoomed far out. */
const largestSummary = (Story: React.ComponentType) => (
  <div className='[--zoom-out-soft:2]'>
    <Story />
  </div>
);

/**
 * From afar with the summary as large as it gets, which the canvas reaches when zoomed far out: the
 * card keeps room for the whole summary beside its warning sign, and no word is hyphenated.
 */
export const FarLargest: Story = {
  name: 'Zdálky, největší písmo',
  args: { node: CHURCH, far: true, problems: ['loose'] },
  decorators: [largestSummary],
};

const GARDEN: DraftNode = {
  id: 'zahrada',
  summary:
    'Stojím v bylinkové zahradě.\nCircator drží bratry na okraji.\nK tělu vede jediná řada stop. Jeho.\nLeží ve sněhu. Žádná rána, žádná krev, jako by usnul.\nOči má otevřené, skelné. Dívají se do nebe, ale už nic nevidí.\nV ruce svírá snítku šalvěje.',
  segments: [{ text: 'Sníh křupe pod nohama.\n\nNikdo nemluví.\n\nCircator se křižuje.' }],
  choices: [{ label: 'Jít blíž', to: 'x' }],
};

/**
 * A summary higher than the canvas lets the card's text grow (`maxHeight`): the card is as high
 * as the summary at its largest, so from afar none of it is cut.
 */
export const FarLongSummary: Story = {
  name: 'Zdálky, shrnutí vyšší než plátno',
  args: { node: GARDEN, far: true, maxHeight: 300 },
  decorators: [largestSummary],
};

/** The same card close up: its content fills the card the summary made higher. */
export const CloseLongSummary: Story = {
  name: 'Zblízka, shrnutí vyšší než plátno',
  args: { node: GARDEN, maxHeight: 300 },
};
