import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';

import type { Draft } from './draft';
import type { FocusLayout } from './editor-view';
import { FocusDetail } from './focus-detail';
import { startTrail, type FocusTrail } from './focus-trail';
import { SAMPLE_DRAFT } from './sample-draft';

/** The detail over the sample draft; the way walked, the layout and the edits are kept here. */
const Walking = ({ start, layout }: { readonly start: string; readonly layout: FocusLayout }) => {
  const [draft, setDraft] = React.useState<Draft>(SAMPLE_DRAFT);
  const [trail, setTrail] = React.useState<FocusTrail | undefined>(startTrail(start));
  const [shown, setShown] = React.useState<FocusLayout>(layout);
  return (
    // As over the editor's canvas: the panel floats under where its tools are.
    <div className='relative h-[90vh] border bg-muted/40'>
      <div className='p-4'>
        <button
          type='button'
          className='rounded-md border px-3 py-1.5 text-sm'
          onClick={() => {
            setTrail(startTrail(start));
          }}
        >
          Otevřít detail
        </button>
      </div>
      <FocusDetail
        className='absolute top-[4.25rem] right-4 bottom-4 z-10'
        draft={draft}
        trail={trail}
        onTrail={setTrail}
        onChange={setDraft}
        layout={shown}
        onLayout={setShown}
      />
    </div>
  );
};

const meta = {
  title: 'Editor/Detail uzlu',
  component: Walking,
} satisfies Meta<typeof Walking>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Opened from the canvas: no way back yet, so „Zpět“ is off; opening a choice's node turns it on. */
export const Opened: Story = {
  name: 'V okně nad grafem',
  args: { start: 'cesta_domu', layout: 'dialog' },
};

/** Over the whole screen. */
export const Fullscreen: Story = {
  name: 'Na celou obrazovku',
  args: { start: 'cesta_domu', layout: 'fullscreen' },
};

/** In a panel beside the graph, which stays at hand. */
export const Side: Story = {
  name: 'V panelu vedle grafu',
  args: { start: 'cesta_domu', layout: 'side' },
};
