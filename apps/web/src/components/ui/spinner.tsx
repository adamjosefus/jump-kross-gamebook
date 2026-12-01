import { IconLoader2, type IconProps } from '@tabler/icons-react';
import { cn } from 'cn';

function Spinner({ className, ...props }: IconProps) {
  return (
    <IconLoader2
      role='status'
      aria-label='Načítání'
      className={cn('size-4 animate-spin', className)}
      {...props}
    />
  );
}

export { Spinner };
