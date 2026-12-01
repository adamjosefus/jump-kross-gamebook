import {
  IconAlertTriangle,
  IconCopy,
  IconDownload,
  IconLoader2,
  IconMail,
  IconPlayerPlay,
  IconPlayerStop,
  IconRefresh,
  IconShieldLock,
  IconWifiOff,
} from '@tabler/icons-react';
import * as React from 'react';
import { toast } from 'sonner';

import { ActionButton } from '@/components/action-button';
import { Button } from '@/components/ui/button';
import { saveBlob } from '@/features/admin/download';
import { ConfirmDialog } from '@/features/player/confirm-dialog';
import { cn } from '@/lib/utils';

import { onWifi } from './controller';
import {
  exportFileName,
  formatMbps,
  mailtoHref,
  MAILTO_TRUNCATED_NOTE,
  OUTCOME_LABEL,
  type Sample,
  summary,
  toCsv,
  toJson,
  type Session,
} from './model';
import { TrackView } from './track-view';
import { useSpeedtest } from './use-speedtest';

// ActionButton has the look of the main button; these give it the look of the other variants.
const DESTRUCTIVE = 'bg-destructive text-white hover:bg-destructive/90';
const OUTLINE = 'border-border bg-background text-foreground hover:bg-muted';

const PRIVACY =
  'Server žádná data neukládá a vše je anonymní. Poloha i výsledky zůstávají jen ve vašem telefonu, dokud je sami nestáhnete nebo neodešlete.';

/**
 * A public page that measures the mobile internet where the phone is: every 5 seconds it downloads
 * a small file, times it and keeps the time with the position, all on the phone.
 */
export const SpeedtestPage = () => {
  const speedtest = useSpeedtest();
  const [confirm, setConfirm] = React.useState<'stop' | 'reset' | undefined>();

  return (
    <div className='safe-area-padding mx-auto flex w-full max-w-xl flex-1 flex-col gap-6'>
      <h1 className='text-2xl font-semibold text-balance'>Měření mobilního internetu</h1>

      {speedtest.phase === 'loading' && <Spinner label='Načítám uložená měření…' />}

      {(speedtest.phase === 'intro' || speedtest.phase === 'resume') && (
        <Intro
          resume={speedtest.phase === 'resume'}
          count={speedtest.samples.length}
          locationError={speedtest.locationError}
          onStart={() => void speedtest.start()}
          onResume={speedtest.resume}
          onReset={() => setConfirm('reset')}
        />
      )}

      {speedtest.phase === 'starting' && (
        <Spinner label='Čekám na polohu. Pokud se telefon ptá, povolte ji.' />
      )}

      {speedtest.phase === 'running' && (
        <>
          <Live
            samples={speedtest.samples}
            measuring={speedtest.measuring}
            accuracyM={speedtest.fix?.accuracyM}
          />
          {speedtest.storageFailed && <StorageWarning />}
          <TrackView samples={speedtest.samples} />
          <ActionButton
            className={DESTRUCTIVE}
            icon={<IconPlayerStop className='size-6' />}
            onClick={() => setConfirm('stop')}
          >
            Ukončit měření
          </ActionButton>
          <Exports session={speedtest.session} samples={speedtest.samples} />
        </>
      )}

      {speedtest.phase === 'stopped' && (
        <>
          <Totals samples={speedtest.samples} />
          {speedtest.storageFailed && <StorageWarning />}
          <TrackView samples={speedtest.samples} />
          <Exports session={speedtest.session} samples={speedtest.samples} />
          <ActionButton
            className={OUTLINE}
            icon={<IconRefresh className='size-6' />}
            onClick={() => setConfirm('reset')}
          >
            Nové měření
          </ActionButton>
        </>
      )}

      <ConfirmDialog
        open={confirm === 'stop'}
        onOpenChange={(open) => setConfirm(open ? 'stop' : undefined)}
        title='Ukončit měření?'
        confirmLabel='Ukončit'
        cancelLabel='Měřit dál'
        onConfirm={() => void speedtest.stop()}
      >
        Naměřená data zůstanou v&nbsp;telefonu a&nbsp;půjdou stáhnout.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'reset'}
        onOpenChange={(open) => setConfirm(open ? 'reset' : undefined)}
        title='Smazat naměřená data?'
        confirmLabel='Smazat a začít znovu'
        cancelLabel='Ponechat'
        onConfirm={() => void speedtest.reset()}
      >
        {speedtest.samples.length} měření se nevratně smaže. Pokud je chcete mít, nejdřív si je
        stáhněte.
      </ConfirmDialog>
    </div>
  );
};

const Spinner = ({ label }: { readonly label: string }) => (
  <p className='flex items-center gap-3 text-lg text-muted-foreground'>
    <IconLoader2 className='size-6 shrink-0 animate-spin' />
    {label}
  </p>
);

const Notice = ({
  icon,
  tone = 'muted',
  children,
}: {
  readonly icon: React.ReactNode;
  readonly tone?: 'muted' | 'warning';
  readonly children: React.ReactNode;
}) => (
  <div
    className={cn(
      'flex gap-3 rounded-2xl border p-4 text-base leading-relaxed text-pretty',
      tone === 'warning' && 'border-amber-500/60 bg-amber-500/10',
    )}
  >
    <span className='mt-0.5 shrink-0'>{icon}</span>
    <div>{children}</div>
  </div>
);

const Intro = ({
  resume,
  count,
  locationError,
  onStart,
  onResume,
  onReset,
}: {
  readonly resume: boolean;
  readonly count: number;
  readonly locationError: 'denied' | 'unsupported' | undefined;
  readonly onStart: () => void;
  readonly onResume: () => void;
  readonly onReset: () => void;
}) => (
  <>
    <p className='text-lg leading-relaxed text-pretty'>
      Stránka zjišťuje, jak rychlý je mobilní internet v&nbsp;různých místech. Každých 5&nbsp;sekund
      stáhne malý soubor, změří, jak dlouho to trvalo, a&nbsp;uloží to spolu s&nbsp;vaší polohou.
      Když se soubor stáhnout nepodaří, uloží i&nbsp;to: místo bez signálu je také výsledek.
    </p>

    <Notice tone='warning' icon={<IconWifiOff className='size-6' />}>
      <strong>Vypněte Wi-Fi.</strong> Měří se mobilní data; přes Wi-Fi by výsledky neříkaly nic.
      {onWifi() && (
        <span className='mt-2 block font-semibold'>
          Telefon je teď připojený přes Wi-Fi. Před spuštěním ji vypněte.
        </span>
      )}
    </Notice>

    <Notice icon={<IconAlertTriangle className='size-6' />}>
      Měření spotřebuje asi 180&nbsp;MB dat za hodinu. Nechte displej zapnutý a&nbsp;stránku
      otevřenou, jinak telefon měření pozastaví.
    </Notice>

    <Notice icon={<IconShieldLock className='size-6' />}>{PRIVACY}</Notice>

    {locationError !== undefined && (
      <Notice tone='warning' icon={<IconAlertTriangle className='size-6' />}>
        {locationError === 'denied' ? (
          <>
            <strong>Poloha není povolená.</strong> Bez ní měření nemá smysl. Povolte ji pro tuto
            stránku v&nbsp;nastavení prohlížeče a&nbsp;zkuste to znovu.
          </>
        ) : (
          <>Tento prohlížeč polohu nezjistí. Zkuste jiný prohlížeč.</>
        )}
      </Notice>
    )}

    {resume ? (
      <div className='flex flex-col gap-3'>
        <p className='text-lg text-pretty'>
          V&nbsp;telefonu je rozpracované měření ({count} bodů). Chcete na něj navázat?
        </p>
        <ActionButton icon={<IconPlayerPlay className='size-6' />} onClick={onResume}>
          Pokračovat v&nbsp;měření
        </ActionButton>
        <ActionButton
          className={OUTLINE}
          icon={<IconRefresh className='size-6' />}
          onClick={onReset}
        >
          Začít znovu
        </ActionButton>
      </div>
    ) : (
      <ActionButton icon={<IconPlayerPlay className='size-6' />} onClick={onStart}>
        Spustit měření
      </ActionButton>
    )}
  </>
);

const Stat = ({ label, value }: { readonly label: string; readonly value: React.ReactNode }) => (
  <div className='flex flex-col'>
    <span className='text-sm text-muted-foreground'>{label}</span>
    <span className='text-lg font-semibold tabular-nums'>{value}</span>
  </div>
);

const Totals = ({ samples }: { readonly samples: readonly Sample[] }) => {
  const result = summary(samples);
  return (
    <div className='grid grid-cols-3 gap-3'>
      <Stat label='Měření' value={result.count} />
      <Stat label='Nestaženo' value={result.failed} />
      <Stat label='Medián' value={formatMbps(result.medianMbps)} />
    </div>
  );
};

const Live = ({
  samples,
  measuring,
  accuracyM,
}: {
  readonly samples: readonly Sample[];
  readonly measuring: boolean;
  readonly accuracyM: number | undefined;
}) => {
  const last = samples.at(-1);
  return (
    <div className='flex flex-col gap-4'>
      <div className='flex flex-col items-center gap-1 rounded-2xl border p-4'>
        <span
          className={cn(
            'text-5xl font-semibold tabular-nums',
            last !== undefined && last.outcome !== 'ok' && 'text-destructive',
          )}
        >
          {last === undefined
            ? '–'
            : last.outcome === 'ok'
              ? formatMbps(last.mbps)
              : OUTCOME_LABEL[last.outcome]}
        </span>
        <span className='flex items-center gap-2 text-sm text-muted-foreground'>
          {measuring ? (
            <>
              <IconLoader2 className='size-4 animate-spin' />
              Měřím…
            </>
          ) : last === undefined ? (
            'Za chvíli začnu měřit.'
          ) : (
            `Naposledy v ${new Date(last.startedAt).toLocaleTimeString('cs-CZ')}`
          )}
        </span>
      </div>
      <div className='grid grid-cols-3 gap-3'>
        <Stat label='Měření' value={samples.length} />
        <Stat label='Medián' value={formatMbps(summary(samples).medianMbps)} />
        <Stat
          label='Přesnost GPS'
          value={accuracyM === undefined ? '–' : `± ${Math.round(accuracyM)} m`}
        />
      </div>
    </div>
  );
};

const StorageWarning = () => (
  <Notice tone='warning' icon={<IconAlertTriangle className='size-6' />}>
    <strong>Telefon přestal ukládat data.</strong> Úložiště je nejspíš plné nebo zakázané. Měření
    běží dál, ale po zavření stránky by se nová data ztratila. Stáhněte si je.
  </Notice>
);

const Exports = ({
  session,
  samples,
}: {
  readonly session: Session | undefined;
  readonly samples: readonly Sample[];
}) => {
  const empty = samples.length === 0;
  const download = (extension: 'csv' | 'json') => {
    const text = extension === 'csv' ? toCsv(samples) : toJson(session, samples);
    const type = extension === 'csv' ? 'text/csv' : 'application/geo+json';
    saveBlob(
      new Blob([text], { type: `${type};charset=utf-8` }),
      exportFileName(new Date(), extension),
    );
  };

  const copy = () => {
    navigator.clipboard.writeText(toCsv(samples)).then(
      () => toast.success('CSV je ve schránce.'),
      () => toast.error('Kopírování se nepodařilo. Stáhněte si CSV jako soubor.'),
    );
  };

  const mail = () => {
    const link = mailtoHref(samples);
    if (link.truncated) {
      toast.info(
        `E-mail obsahuje jen posledních ${link.included} měření. ${MAILTO_TRUNCATED_NOTE}`,
      );
    }

    window.location.href = link.href;
  };

  return (
    <section className='flex flex-col gap-3'>
      <h2 className='text-lg font-semibold'>Data</h2>
      <div className='grid grid-cols-2 gap-3'>
        <Button variant='outline' size='lg' disabled={empty} onClick={() => download('csv')}>
          <IconDownload />
          Stáhnout CSV
        </Button>
        <Button variant='outline' size='lg' disabled={empty} onClick={() => download('json')}>
          <IconDownload />
          Stáhnout JSON
        </Button>
        <Button variant='outline' size='lg' disabled={empty} onClick={copy}>
          <IconCopy />
          Kopírovat CSV
        </Button>
        <Button variant='outline' size='lg' disabled={empty} onClick={mail}>
          <IconMail />
          Odeslat e-mailem
        </Button>
      </div>
      <p className='text-sm text-pretty text-muted-foreground'>{PRIVACY}</p>
    </section>
  );
};
