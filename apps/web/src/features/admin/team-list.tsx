import type { TeamStatus } from '@gamebook/api';
import { IconCheck, IconCopy, IconSortAscending, IconSortDescending } from '@tabler/icons-react';
import * as React from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { errorMessage } from '@/lib/api';

import { formatFetchedAt } from './format';
import { useTimeBreakdown } from './queries';
import {
  formatDuration,
  playTime,
  resultsCsv,
  resultsJson,
  resultTime,
  sinceMeasured,
  type Clock,
  teamResults,
} from './results';
import { isTeamSortKey, sortOptions, type TeamSort } from './team-sort';

/** The times by chapter are only for the copied results, so they are fetched less often. */
const BREAKDOWN_POLL_MS = 15_000;

/**
 * The team's total time and its result (without the chapters that do not count), to the second,
 * and the chapter it is in now, or that it is between chapters, for how long. A chapter that does
 * not count is marked, its time stands still in the result.
 */
export const TeamTimes = ({
  team,
  clock,
  chapters,
}: {
  readonly team: TeamStatus;
  readonly clock: Clock;
  readonly chapters: ReadonlyMap<string, string>;
}) => {
  const playtimeMs = playTime(team, clock);
  if (playtimeMs === undefined) {
    return null;
  }

  const phase = team.phase;
  return (
    <>
      {phase !== undefined && (
        <div className='text-xs'>
          <Badge
            variant={phase.chapter === undefined ? 'outline' : 'default'}
            className='tabular-nums'
            title={phase.counts ? undefined : 'Čas této kapitoly se do výsledku nepočítá.'}
          >
            {phase.chapter === undefined
              ? 'Mezi kapitolami'
              : (chapters.get(phase.chapter) ?? phase.chapter)}
            {phase.counts ? '' : ' (nepočítá se)'}{' '}
            {/* The server's duration plus the time since it arrived, unless the game is closed. */}
            {formatDuration(phase.ms + sinceMeasured(team, clock))}
          </Badge>
        </div>
      )}
      <div className='font-mono text-xs text-muted-foreground tabular-nums'>
        Hra {formatDuration(playtimeMs)} · výsledek {formatDuration(resultTime(team, clock) ?? 0)}
      </div>
    </>
  );
};

/** Copies the teams' results to the clipboard as a CSV table or as JSON, with the state. */
export const CopyResults = ({
  teams,
  clock,
}: {
  readonly teams: readonly TeamStatus[];
  readonly clock: Clock;
}) => {
  const [copied, setCopied] = React.useState<'csv' | 'json'>();
  // Fetched ahead: a clipboard write after a request would no longer count as the user's click.
  const breakdown = useTimeBreakdown(BREAKDOWN_POLL_MS);
  const copy = async (format: 'csv' | 'json') => {
    const results = teamResults(teams, clock, breakdown.data);
    try {
      await navigator.clipboard.writeText(
        format === 'csv' ? resultsCsv(results) : resultsJson(results),
      );
      setCopied(format);
      setTimeout(() => setCopied(undefined), 1500);
    } catch {
      toast.error('Schránka není dostupná.');
    }
  };

  return (
    <div className='flex items-center gap-1'>
      <span className='text-xs text-muted-foreground'>Kopírovat výsledky:</span>
      {(['csv', 'json'] as const).map((format) => (
        <Button
          key={format}
          variant='ghost'
          size='sm'
          className='h-6 px-1.5 font-mono text-xs uppercase'
          title={
            breakdown.isPending
              ? 'Načítají se časy po kapitolách…'
              : breakdown.data === undefined
                ? `Zkopírovat časy a stav všech týmů jako ${format.toUpperCase()}, bez časů po kapitolách (${errorMessage(breakdown.error)})`
                : breakdown.isError
                  ? `Zkopírovat časy a stav všech týmů jako ${format.toUpperCase()}, časy po kapitolách jsou z\u00a0${formatFetchedAt(breakdown.dataUpdatedAt)}, nepodařilo se je obnovit (${errorMessage(breakdown.error)})`
                  : `Zkopírovat časy a stav všech týmů jako ${format.toUpperCase()}`
          }
          // Waits for the breakdown, so the results do not lack the chapters and gaps
          // unnoticed; when it fails, the rest is still worth copying and the title says why.
          disabled={breakdown.isPending}
          onClick={() => void copy(format)}
        >
          {copied === format ? <IconCheck /> : <IconCopy />} {format}
        </Button>
      ))}
    </div>
  );
};

/** Picks what the teams are ordered by and in which direction. */
export const TeamSortControl = ({
  teams,
  sort,
  onChange,
}: {
  readonly teams: readonly TeamStatus[];
  readonly sort: TeamSort;
  readonly onChange: (next: TeamSort) => void;
}) => {
  const options = sortOptions(teams);
  const ascending = sort.direction === 'asc';
  return (
    <div className='flex items-center gap-1 px-2 pb-2'>
      <span id='team-sort-label' className='text-xs text-muted-foreground'>
        Řadit podle:
      </span>
      <Select
        value={sort.key}
        onValueChange={(key) => {
          if (isTeamSortKey(key)) {
            onChange({ ...sort, key });
          }
        }}
      >
        <SelectTrigger size='sm' className='h-7 flex-1 text-xs' aria-labelledby='team-sort-label'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {/* A remembered key of the state that no team has anymore is still shown as chosen. */}
          {(options.some((option) => option.key === sort.key)
            ? options
            : [...options, { key: sort.key, label: `Stav: ${sort.key.slice('state:'.length)}` }]
          ).map((option) => (
            <SelectItem key={option.key} value={option.key}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant='ghost'
        size='icon-sm'
        title={ascending ? 'Vzestupně; přepnout na sestupně' : 'Sestupně; přepnout na vzestupně'}
        aria-label={ascending ? 'Řadit sestupně' : 'Řadit vzestupně'}
        onClick={() => onChange({ ...sort, direction: ascending ? 'desc' : 'asc' })}
      >
        {ascending ? <IconSortAscending /> : <IconSortDescending />}
      </Button>
    </div>
  );
};
