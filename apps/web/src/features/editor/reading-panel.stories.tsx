import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';

import { TooltipProvider } from '@/components/ui/tooltip';

import type { Draft } from './draft';
import { DraftCanvas, type DraftCanvasHandle } from './draft-canvas';
import {
  backTo,
  choiceOfKey,
  choose,
  placeKept,
  playTo,
  walkEdges,
  walkPlay,
  type Play,
} from './playtest';
import { clearRead, toggleRead, type ReadingMode } from './reading';
import { ReadingPanel } from './reading-panel';
import { SAMPLE_DRAFT } from './sample-draft';

const NOON = '2026-12-02T12:00:00.000Z';
const EVENING = '2026-12-02T18:00:00.000Z';

/**
 * The sample draft as it is read through: one node on the way not written yet, two read, and one
 * changed since it was read.
 */
const READ_DRAFT: Draft = {
  ...SAMPLE_DRAFT,
  nodes: SAMPLE_DRAFT.nodes.map((node) => {
    switch (node.id) {
      case 'pekarka_chce_hadanku':
        return { ...node, segments: [{ text: '' }] };
      case 'patek_odpoledne_doma':
      case 'cestou_na_nakup':
        return { ...node, readAt: NOON };
      case 'nakup_v_pekarne':
        return { ...node, readAt: NOON, updatedAt: EVENING };
      default:
        return node;
    }
  }),
};

/** Five choices into the story: home, the shops, the bakery's riddle, the bakery and the way home. */
const FIVE_STEPS: Play = { start: 'patek_odpoledne_doma', startIndex: 0, choices: [0, 0, 0, 0, 0] };

/**
 * A reading beside the canvas, as in the editor: the way stands out on the graph, the read marks
 * show on the cards, and the keys work as in the editor.
 */
const Reading = ({
  draft: initial,
  play: initialPlay,
  left: initialLeft,
  mode: initialMode,
}: {
  readonly draft: Draft;
  readonly play: Play;
  /** Where the reading was before it went back. */
  readonly left?: Play | undefined;
  readonly mode: ReadingMode;
}) => {
  const [draft, setDraft] = React.useState(initial);
  const [play, setPlay] = React.useState<Play | undefined>(initialPlay);
  const [left, setLeft] = React.useState<Play | undefined>(initialLeft);
  const [width, setWidth] = React.useState<number>();
  /** The reading moved, keeping the place it left as the editor does. */
  const move = (next: Play | undefined, how: 'read' | 'jump') => {
    setLeft(
      play === undefined || next === undefined ? undefined : placeKept(play, next, left, how),
    );
    setPlay(next);
  };

  const [mode, setMode] = React.useState(initialMode);
  const canvas = React.useRef<DraftCanvasHandle>(null);
  const walk = play === undefined ? undefined : walkPlay(draft, play);
  const reached = walk?.nodes.at(-1)?.id;
  React.useEffect(() => {
    if (reached !== undefined) {
      canvas.current?.reveal(reached);
    }
  }, [reached]);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (play === undefined || walk === undefined || event.metaKey || event.ctrlKey) {
        return;
      }

      const chosen = choiceOfKey(draft, walk, event.code);
      const step = (next: Play) => {
        setLeft(placeKept(play, next, left, 'read'));
        setPlay(next);
      };

      if (chosen !== undefined) {
        step(choose(play, walk, chosen));
      } else if (event.key === 'Backspace' && walk.nodes.length > 1) {
        step(backTo(play, walk, walk.nodes.length - 2));
      } else if (event.key.toLowerCase() === 'r' && reached !== undefined) {
        setDraft((now) => toggleRead(now, reached, new Date().toISOString()));
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [draft, play, left, walk, reached]);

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
        rightInset={play === undefined ? 0 : 480}
        onPick={(id) => {
          if (play !== undefined && walk !== undefined && id !== reached) {
            move(playTo(draft, play, walk, id) ?? play, 'jump');
          }
        }}
      />
      {play !== undefined && walk !== undefined && (
        <ReadingPanel
          className='absolute top-4 right-4 bottom-4'
          draft={draft}
          play={play}
          walk={walk}
          left={left}
          mode={mode}
          onMode={setMode}
          onPlay={(next) => {
            move(next, 'read');
          }}
          onToggleRead={(id) => {
            setDraft((now) => toggleRead(now, id, new Date().toISOString()));
          }}
          onClearRead={() => {
            setDraft(clearRead);
          }}
          onRestart={() => {
            move({ ...play, choices: [] }, 'read');
          }}
          onEdit={() => undefined}
          onClose={() => {
            move(undefined, 'read');
          }}
          width={width}
          onWidth={setWidth}
        />
      )}
    </div>
  );
};

const meta = {
  title: 'Editor/Čtení',
  component: Reading,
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
          'Čtení dějové linky: cesta od začátku jako souvislý text, shrnutí nebo obsah uzlů, volby dole, ruční značky přečtení v konceptu.',
      },
    },
  },
} satisfies Meta<typeof Reading>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Content: Story = {
  name: 'Obsah',
  args: { draft: READ_DRAFT, play: FIVE_STEPS, mode: 'content' },
};

export const Summary: Story = {
  name: 'Shrnutí',
  args: { draft: READ_DRAFT, play: FIVE_STEPS, mode: 'summary' },
};

/** A summary written on several lines, with an empty line and Markdown: shown as it was written. */
export const SummaryLines: Story = {
  name: 'Shrnutí na víc řádků',
  args: {
    draft: {
      ...READ_DRAFT,
      nodes: READ_DRAFT.nodes.map((node) =>
        node.id === FIVE_STEPS.start
          ? {
              ...node,
              summary:
                'Matutinum. Probouzím se. Lůžka kolem mě\njsou **prázdná** a studená, lampa dohořívá.\n\nZ kostela slyším zpěv žalmů.\nProč mě *nikdo* nevzbudil?',
            }
          : node,
      ),
    },
    play: { ...FIVE_STEPS, choices: [] },
    mode: 'summary',
  },
};

export const FromStart: Story = {
  name: 'Od začátku',
  args: { draft: SAMPLE_DRAFT, play: { ...FIVE_STEPS, choices: [] }, mode: 'content' },
};

/** Gone back to the second node: the rest of the way read before shows faded, to go on to again. */
export const WentBack: Story = {
  name: 'Návrat zpět',
  args: {
    draft: READ_DRAFT,
    play: { ...FIVE_STEPS, choices: [0] },
    left: FIVE_STEPS,
    mode: 'summary',
  },
};

/** Choices of any length: each button is as wide as its text, and a long one goes on to more lines. */
export const LongChoices: Story = {
  name: 'Dlouhé volby',
  args: {
    draft: {
      ...SAMPLE_DRAFT,
      nodes: SAMPLE_DRAFT.nodes.map((node) =>
        node.id === FIVE_STEPS.start
          ? {
              ...node,
              choices: [
                { ...node.choices[0]!, label: 'zatlačím mu oči a pomodlím se za něj' },
                { ...node.choices[0]!, label: 'nedotknu se ho' },
                {
                  ...node.choices[0]!,
                  label:
                    'kleknu si do sněhu vedle něj a dlouho se dívám, jestli se přece jen nepohne',
                },
                { ...node.choices[0]!, label: '' },
              ],
            }
          : node,
      ),
    },
    play: { ...FIVE_STEPS, choices: [] },
    mode: 'content',
  },
};
