import { IconRefresh } from '@tabler/icons-react';
import * as React from 'react';

import { ActionButton } from '@/components/action-button';

/** Centers a spinner or a problem on the player's screen. */
export const Centered = ({ children }: { readonly children: React.ReactNode }) => (
  <div className='flex min-h-[60dvh] flex-1 items-center justify-center'>{children}</div>
);

/** A request that did not go through, with the button to send it again. */
export const Problem = ({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) => (
  <div className='flex w-full flex-col items-center gap-6'>
    <p className='text-center text-balance' role='alert'>
      {message}
    </p>
    <ActionButton icon={<IconRefresh className='size-5' />} onClick={onRetry}>
      Zkusit znovu
    </ActionButton>
  </div>
);
