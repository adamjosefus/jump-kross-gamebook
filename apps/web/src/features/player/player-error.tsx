import { IconArrowRight, IconRefresh } from '@tabler/icons-react';
import * as React from 'react';

import { ActionButton } from '@/components/action-button';

import { PlayerFrame } from './player-frame';

/** The same page and column as the player's own screens, the message in the middle. */
const PlayerErrorScreen = ({
  message,
  action,
}: {
  readonly message: string;
  readonly action: React.ReactNode;
}) => (
  <main className='player-page flex min-h-dvh flex-col font-story'>
    <PlayerFrame>
      <div className='flex min-h-[60dvh] flex-1 items-center justify-center'>
        <div className='flex w-full flex-col items-center gap-6'>
          <p className='text-center text-balance' role='alert'>
            {message}
          </p>
          {action}
        </div>
      </div>
    </PlayerFrame>
  </main>
);

/** A crash of the page, with the one way out that always works. */
export const PlayerCrashed = ({ onReload }: { readonly onReload: () => void }) => (
  <PlayerErrorScreen
    message='Něco se pokazilo a stránka se nemůže zobrazit. Načtěte ji znovu; když to nepomůže, dejte vědět organizátorům.'
    action={
      <ActionButton icon={<IconRefresh className='size-5' />} onClick={onReload}>
        Načíst znovu
      </ActionButton>
    }
  />
);

/** An address the app does not know, such as a mistyped link; the way out leads to the game. */
export const PlayerNotFound = ({ onHome }: { readonly onHome: () => void }) => (
  <PlayerErrorScreen
    message='Tahle stránka neexistuje. Zkontrolujte adresu, nebo pokračujte do hry.'
    action={
      <ActionButton icon={<IconArrowRight className='size-5' />} onClick={onHome}>
        Do hry
      </ActionButton>
    }
  />
);
