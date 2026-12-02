import { IconAlertTriangle } from '@tabler/icons-react';

import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

import { formatFetchedAt } from './format';

/**
 * The last poll of a page failed: what it shows is from `at`, and why it could not be refreshed.
 * The page places it, as a bar over a graph or a line above a table.
 */
export const StaleNotice = ({
  at,
  error,
  className,
}: {
  /** When the data shown were fetched, in epoch milliseconds. */
  readonly at: number;
  readonly error: unknown;
  readonly className?: string;
}) => (
  <div role='alert' className={cn('flex items-center gap-2 text-sm', className)}>
    <IconAlertTriangle className='size-4 shrink-0' />
    <span>
      Nepodařilo se obnovit ({errorMessage(error)}). Zobrazená data jsou z&nbsp;
      {formatFetchedAt(at)}.
    </span>
  </div>
);
