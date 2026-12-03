import * as React from 'react';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/** A tooltip over a tool; the wrapper lets it show on a disabled button too. */
export const Hint = ({
  text,
  children,
}: {
  readonly text: React.ReactNode;
  readonly children: React.ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <span className='inline-flex'>{children}</span>
    </TooltipTrigger>
    <TooltipContent sideOffset={6}>{text}</TooltipContent>
  </Tooltip>
);
