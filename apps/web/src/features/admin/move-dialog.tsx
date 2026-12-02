import type { TeamStatus } from '@gamebook/api';
import type { GameGraph, Value } from '@gamebook/core';
import { IconAlertTriangle, IconClockOff, IconLoader2, IconRotate } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage } from '@/lib/api';

import { invalidateGame } from './queries';
import { ResetDialog } from './reset-dialog';

const isState = (value: unknown): value is Readonly<Record<string, Value>> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((entry) => ['string', 'number', 'boolean'].includes(typeof entry));

/**
 * Changes the node and state of a team in the running game. It reaches the team's phones at once
 * and can break their game, so the dialog warns loudly and the admin has to type the team's name.
 * `current` is the team as the last poll saw it: the move writes over whatever the team does
 * meanwhile, so a team that moved since the dialog opened is pointed out.
 */
export const MoveDialog = ({
  team,
  current,
  graph,
  onClose,
}: {
  readonly team: TeamStatus;
  readonly current: TeamStatus | undefined;
  readonly graph: GameGraph;
  readonly onClose: () => void;
}) => {
  const queryClient = useQueryClient();
  const [node, setNode] = React.useState(team.node ?? graph.start ?? graph.order[0] ?? '');
  const [resetting, setResetting] = React.useState(false);
  const [clearingTime, setClearingTime] = React.useState(false);
  const [typed, setTyped] = React.useState('');
  const [stateText, setStateText] = React.useState(JSON.stringify(team.state, null, 2));
  // The revision the form was filled from; the team may have moved on since.
  const [filledFrom, setFilledFrom] = React.useState(team.revision);
  const movedSince = current !== undefined && current.revision !== filledFrom;
  const refill = () => {
    if (current === undefined) {
      return;
    }

    setNode(current.node ?? graph.start ?? graph.order[0] ?? '');
    setStateText(JSON.stringify(current.state, null, 2));
    setFilledFrom(current.revision);
  };

  const parsedState = (() => {
    try {
      const value: unknown = JSON.parse(stateText);
      return isState(value) ? value : undefined;
    } catch {
      return undefined;
    }
  })();

  const confirmed = parsedState !== undefined && typed === team.name;

  const done = () => {
    void invalidateGame(queryClient);
    onClose();
  };

  const move = useMutation({
    mutationFn: () =>
      api((client) =>
        client.admin.moveTeam({
          params: { id: team.id },
          payload: { node, state: parsedState ?? {} },
        }),
      ),
    onSuccess: done,
    onError: (error) => toast.error(errorMessage(error)),
  });

  const resetTime = useMutation({
    mutationFn: () => api((client) => client.admin.resetTeamTime({ params: { id: team.id } })),
    onSuccess: () => {
      toast.success(`Čas týmu ${team.name} je vynulovaný.`);
      done();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  // The time of a team that never logged in is empty already; one at the end can only restart.
  const latest = current ?? team;
  // Said under the buttons: a disabled button shows no tooltip.
  const timeLocked = latest.finished
    ? 'Tým už je v cíli; čas jde vynulovat jen restartem hry.'
    : latest.startedAt === undefined
      ? 'Týmu teď čas neběží, není co vynulovat.'
      : undefined;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className='flex max-h-[85dvh] flex-col ring-2 ring-destructive'>
        <DialogHeader>
          <DialogTitle className='flex items-center gap-2 pr-6 text-destructive'>
            <IconAlertTriangle className='size-5 shrink-0' /> Zásah do živé hry: {team.name}
          </DialogTitle>
          <DialogDescription>Přesun týmu na jiný uzel a úprava jeho stavu.</DialogDescription>
        </DialogHeader>
        <form
          className='flex min-h-0 flex-col gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            if (confirmed) {
              move.mutate();
            }
          }}
        >
          <div className='-mx-4 flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-1'>
            <div role='alert' className='rounded-lg bg-red-700 p-3 text-white'>
              <p className='font-semibold'>Pozor, měníte živou hru!</p>
              <ul className='mt-1 list-disc pl-4'>
                <li>
                  Hrající telefon týmu změnu ukáže při svém dalším dotazu na server (asi do
                  40&nbsp;sekund), i&nbsp;uprostřed hraní.
                </li>
                <li>Špatný uzel nebo stav může tým zaseknout nebo mu pokazit postup.</li>
                <li>Automaticky ji vrátit nejde.</li>
              </ul>
            </div>
            {movedSince && (
              <div
                role='alert'
                className='flex items-center gap-2 rounded-lg border border-destructive p-3 text-sm'
              >
                <IconAlertTriangle className='size-4 shrink-0 text-destructive' />
                <span className='flex-1'>
                  Tým se mezitím posunul (tah {filledFrom} → {current.revision}); zásah by přepsal
                  jeho nový stav.
                </span>
                <Button type='button' variant='outline' size='sm' onClick={refill}>
                  Načíst aktuální
                </Button>
              </div>
            )}
            <Select value={node} onValueChange={setNode}>
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {graph.order.map((id) => (
                  <SelectItem key={id} value={id}>
                    {id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Textarea
              value={stateText}
              onChange={(event) => setStateText(event.target.value)}
              className='min-h-32 font-mono text-xs'
              aria-invalid={parsedState === undefined}
            />
            <div className='flex flex-col gap-2'>
              <label htmlFor='move-confirm' className='text-sm'>
                Pro potvrzení napište <strong className='font-mono'>{team.name}</strong>
              </label>
              <Input
                id='move-confirm'
                autoComplete='off'
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
              />
            </div>
          </div>
          {/* Four buttons do not fit in one row of the dialog: the resets above, the move below. */}
          <DialogFooter className='sm:flex-col'>
            <div className='flex flex-col-reverse gap-2 sm:flex-row'>
              <Button
                type='button'
                className='bg-red-700 text-white hover:bg-red-800'
                onClick={() => setResetting(true)}
              >
                <IconRotate /> Restartovat hru
              </Button>
              <Button
                type='button'
                variant='outline'
                disabled={timeLocked !== undefined}
                title='Vynulovat čas týmu a nechat mu postup'
                aria-describedby={timeLocked === undefined ? undefined : 'time-locked'}
                onClick={() => setClearingTime(true)}
              >
                <IconClockOff /> Vynulovat čas
              </Button>
            </div>
            {timeLocked !== undefined && (
              <p id='time-locked' className='text-xs text-muted-foreground'>
                {timeLocked}
              </p>
            )}
            <div className='flex flex-col-reverse gap-2 sm:flex-row sm:justify-end'>
              <Button type='button' variant='outline' onClick={onClose}>
                Zrušit
              </Button>
              <Button
                type='submit'
                className='bg-red-700 text-white hover:bg-red-800'
                disabled={!confirmed || move.isPending}
              >
                {move.isPending && <IconLoader2 className='animate-spin' />}
                Provést zásah
              </Button>
            </div>
          </DialogFooter>
        </form>
        <ResetDialog team={team} open={resetting} onOpenChange={setResetting} onDone={onClose} />
        <AlertDialog open={clearingTime} onOpenChange={setClearingTime}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Vynulovat čas týmu {team.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                Čas hry se vynuluje a telefony týmu se odhlásí. Postup a stav týmu zůstanou. Čas se
                rozběhne znovu, až tým naskenuje svůj kód. Nejde to vrátit.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Zrušit</AlertDialogCancel>
              {/* A plain button, so the dialog stays open until the server confirms. */}
              <Button
                variant='destructive'
                disabled={resetTime.isPending}
                onClick={() => resetTime.mutate()}
              >
                {resetTime.isPending && <IconLoader2 className='animate-spin' />}
                Vynulovat čas
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
};
