import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';

import { playerToast } from './player-toast';

const SAMPLES = [
  () => playerToast.success('Jste tým Lišky'),
  () => playerToast.info('Už hrajete za tým Lišky.'),
  () => playerToast.warning('Tenhle kód sem nepatří, hledejte dál.'),
  () => playerToast.error('Nepodařilo se spojit se serverem. Zkuste to prosím znovu.'),
] as const;

/**
 * The player's toasts beside the admin's small ones. `lasting` keeps them open to look at them;
 * without it they go away after the app's default time.
 */
const Demo = ({ lasting }: { readonly lasting: boolean }) => {
  React.useEffect(() => {
    // All of them at once on opening the story.
    for (const show of SAMPLES) {
      show();
    }

    return () => {
      toast.dismiss();
    };
  }, []);
  return (
    <div className='flex flex-wrap gap-2 font-sans'>
      <Button variant='outline' onClick={() => SAMPLES[0]()}>
        Úspěch
      </Button>
      <Button variant='outline' onClick={() => SAMPLES[1]()}>
        Info
      </Button>
      <Button variant='outline' onClick={() => SAMPLES[2]()}>
        Varování
      </Button>
      <Button variant='outline' onClick={() => SAMPLES[3]()}>
        Chyba
      </Button>
      <Button variant='ghost' onClick={() => toast.success('Uloženo (administrace)')}>
        Malá z administrace
      </Button>
      <Toaster
        position='top-center'
        expand={lasting}
        {...(lasting ? { duration: Number.POSITIVE_INFINITY } : {})}
      />
    </div>
  );
};

const meta = {
  title: 'Player/Notifikace',
  component: Demo,
  args: { lasting: true },
  parameters: { viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta<typeof Demo>;

export default meta;

type Story = StoryObj<typeof meta>;

/** All of them kept open, to look at them side by side. */
export const Prehled: Story = { name: 'Přehled' };

/** As in the app: they go away by themselves; the buttons show them again. */
export const Chovani: Story = { name: 'Chování', args: { lasting: false } };
