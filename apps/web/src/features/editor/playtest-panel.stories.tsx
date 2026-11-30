import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';

import { TooltipProvider } from '@/components/ui/tooltip';

import { startsOf, type Draft } from './draft';
import { DraftCanvas, type DraftCanvasHandle } from './draft-canvas';
import { startPlay, walkEdges, walkPlay } from './playtest';
import { PlaytestPanel, PlayWayBar } from './playtest-panel';
import { SAMPLE_DRAFT } from './sample-draft';

/** A play through a draft, as in the editor: the canvas with its way, the phone beside it. */
const Playing = ({ draft }: { readonly draft: Draft }) => {
  const first = startPlay(draft, startsOf(draft)[0]?.id ?? '');
  const [play, setPlay] = React.useState(first);
  const canvas = React.useRef<DraftCanvasHandle>(null);
  const walk = play === undefined ? undefined : walkPlay(draft, play);
  const playing = walk?.nodes.at(-1)?.id;
  React.useEffect(() => {
    if (playing !== undefined) {
      canvas.current?.reveal(playing);
    }
  }, [playing, canvas]);

  return (
    <div className='relative size-full'>
      <DraftCanvas
        ref={canvas}
        draft={draft}
        played={
          walk === undefined
            ? undefined
            : { nodes: new Set(walk.nodes.map((node) => node.id)), choices: walkEdges(walk) }
        }
        rightInset={play === undefined ? 0 : 400}
      />
      {play !== undefined && walk !== undefined && (
        <>
          <div className='pointer-events-none absolute right-[25rem] bottom-4 left-4 flex justify-center'>
            <PlayWayBar play={play} walk={walk} onPlay={setPlay} />
          </div>
          <PlaytestPanel
            className='absolute top-4 right-4 bottom-4'
            play={play}
            walk={walk}
            onPlay={setPlay}
            onRestart={() => {
              setPlay(first);
            }}
            onEdit={() => undefined}
            onClose={() => {
              setPlay(undefined);
            }}
          />
        </>
      )}
    </div>
  );
};

const meta = {
  title: 'Editor/Zkušební hraní',
  component: Playing,
  decorators: [
    (Story) => (
      <TooltipProvider>
        <div className='h-[calc(100vh-4rem)] overflow-hidden rounded-lg border'>
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'Hraní konceptu jako hráč: telefon vedle plátna, prošlá cesta v grafu zvýrazněná, ostatní uzly a šipky zešednou.',
      },
    },
  },
} satisfies Meta<typeof Playing>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sample: Story = {
  name: 'Ukázkový koncept',
  args: { draft: SAMPLE_DRAFT },
};
