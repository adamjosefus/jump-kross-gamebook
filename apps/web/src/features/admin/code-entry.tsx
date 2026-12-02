import type { PrintableCode } from '@gamebook/api';
import { IconLoader2, IconQrcode } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverArrow, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { api, errorMessage } from '@/lib/api';

import { adminKeys } from './queries';
import { Hint } from './tool-hint';

/** A QR code picked from the story's codes or typed in, for a test run without a printed one. */
export const CodeEntry = ({
  kind,
  disabled,
  busy,
  onCode,
}: {
  /** The codes that make sense here: teams at the login, the story's codes after it. */
  readonly kind: PrintableCode['kind'];
  readonly disabled: boolean;
  readonly busy: boolean;
  /** `done` is called once the code worked; one that did not stays in the field to be fixed. */
  readonly onCode: (code: string, done: () => void) => void;
}) => {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState('');
  const codes = useQuery({
    queryKey: adminKeys.codes,
    queryFn: ({ signal }) => api((client) => client.admin.codes(), { signal }),
    enabled: open,
  });
  const offered = codes.data?.filter((entry) => entry.kind === kind);
  const code = text.trim();
  const send = (value: string) =>
    onCode(value, () => {
      setText('');
      setOpen(false);
    });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (code !== '' && !busy) {
      send(code);
    }
  };

  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <Hint text='Kód'>
        <PopoverTrigger asChild>
          <Button variant='ghost' size='icon-sm' disabled={disabled} aria-label='Kód'>
            <IconQrcode />
          </Button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent side='top' sideOffset={6} className='flex flex-col'>
        <PopoverArrow />
        <section className='flex flex-col'>
          <h3 className='-mx-3 border-b px-3 pb-2 text-sm font-medium'>
            {kind === 'T' ? 'Kódy týmů' : 'Ostatní kódy'}
          </h3>
          {codes.isError ? (
            <p className='my-3 text-xs text-destructive'>{errorMessage(codes.error)}</p>
          ) : offered === undefined ? (
            <IconLoader2 className='my-3 size-4 animate-spin' />
          ) : offered.length === 0 ? (
            <p className='my-3 text-xs text-muted-foreground'>Příběh žádné nemá.</p>
          ) : (
            <ul className='-mx-3 flex max-h-56 flex-col overflow-y-auto p-2'>
              {offered.map((entry) => (
                <li key={entry.code}>
                  <button
                    type='button'
                    disabled={busy}
                    onClick={() => send(entry.code)}
                    className='flex w-full items-baseline justify-between gap-3 rounded-md px-1 py-1 text-left text-sm hover:bg-accent disabled:opacity-50'
                  >
                    <span className='truncate'>{entry.label}</span>
                    <span className='shrink-0 font-mono text-xs text-muted-foreground'>
                      {entry.code}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <form onSubmit={submit} className='-mx-3 flex flex-col gap-2 border-t px-3 pt-3'>
          <h3 className='text-sm font-medium'>Zadat ručně</h3>
          <div className='flex gap-2'>
            <Input
              value={text}
              onChange={(event) => setText(event.target.value.toUpperCase())}
              placeholder='L-12-ABCDEF'
              aria-label='Kód z QR'
              autoCapitalize='characters'
              autoComplete='off'
              className='min-w-0 flex-1 font-mono'
            />
            <Button type='submit' disabled={code === '' || busy}>
              {busy ? <IconLoader2 className='animate-spin' /> : 'Potvrdit'}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
};
