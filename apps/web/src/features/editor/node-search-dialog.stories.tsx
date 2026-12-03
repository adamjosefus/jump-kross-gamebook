import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';

import { Button } from '@/components/ui/button';

import { NodeSearchDialog } from './node-search-dialog';
import { SAMPLE_DRAFT } from './sample-draft';

/** The search through the sample draft, open from the start; the node picked is written below. */
const Searching = () => {
  const [open, setOpen] = React.useState(true);
  const [picked, setPicked] = React.useState<string>();
  return (
    <div className='flex flex-col items-start gap-2 p-4'>
      <Button
        variant='outline'
        onClick={() => {
          setOpen(true);
        }}
      >
        Hledat uzel
      </Button>
      <p className='text-sm'>Vybraný uzel: {picked ?? '—'}</p>
      <NodeSearchDialog
        draft={SAMPLE_DRAFT}
        open={open}
        onOpenChange={setOpen}
        onPick={setPicked}
      />
    </div>
  );
};

const meta = {
  title: 'Editor/Hledání uzlu',
  component: Searching,
} satisfies Meta<typeof Searching>;

export default meta;

export const Default: StoryObj<typeof meta> = {};
