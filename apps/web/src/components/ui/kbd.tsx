import * as React from 'react';

import { cn } from '@/lib/utils';

/** A key or shortcut, the same in a tooltip, which has the page's colours. */
export const Kbd = ({ className, ...props }: React.ComponentProps<'kbd'>) => (
  <kbd
    data-slot='kbd'
    className={cn(
      'pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm bg-muted px-1 align-middle font-sans text-xs font-medium text-muted-foreground select-none',
      className,
    )}
    {...props}
  />
);
