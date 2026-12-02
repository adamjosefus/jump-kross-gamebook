import {
  IconAlertTriangle,
  IconBulb,
  IconClockStop,
  IconCopy,
  IconDownload,
  IconMail,
  IconMapPin,
  IconPlayerPlay,
  IconPlayerStop,
  IconRefresh,
  IconShieldLock,
  IconWifiOff,
  IconX,
} from '@tabler/icons-react';
import * as React from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { saveBlob } from '@/features/admin/download';
import { czechPlural } from '@/lib/czech-plural';
import { cn } from '@/lib/utils';

import { MAX_RUN_HOURS, onWifi, type State } from './controller';
import type { Fix } from './location';
import {
  exportFileName,
  formatMbps,
  mailtoHref,
  MAILTO_TRUNCATED_NOTE,
  OUTCOME_LABEL,
  type Sample,
  type Session,
  summary,
  toCsv,
  toGeoJson,
  UTF8_BOM,
} from './model';
import { screenLock } from './screen-lock';
import { TrackView } from './track-view';
import { useSpeedtest } from './use-speedtest';

const PRIVACY =
  'Server žádná data neukládá a\u00a0vše je anonymní. Poloha i\u00a0výsledky zůstávají jen ve vašem telefonu.';

/**
 * A public page that measures the mobile internet where the phone is: every 10 seconds it downloads
 * a small file, times it and keeps the time with the position, all on the phone.
 */
export const SpeedtestPage = () => {
  const speedtest = useSpeedtest();
  const screenMode = React.useSyncExternalStore(screenLock.subscribe, screenLock.getMode);
  return (
    <SpeedtestView
      state={speedtest}
      actions={speedtest}
      wifi={onWifi()}
      screenKeptOn={screenMode !== 'none'}
    />
  );
};

export interface SpeedtestActions {
  readonly start: () => Promise<void> | void;
  readonly resume: () => void;
  readonly stop: () => Promise<void> | void;
  readonly reset: () => Promise<void> | void;
  /** Gives up waiting for the location; what the phone kept stays. */
  readonly cancel: () => Promise<void> | void;
}

/** The page without the controller: what it shows comes only from the props (and Storybook). */
export const SpeedtestView = ({
  state: speedtest,
  actions,
  wifi,
  screenKeptOn,
  headingDeg,
}: {
  readonly state: State;
  readonly actions: SpeedtestActions;
  /** The browser says the phone is on Wi-Fi. */
  readonly wifi: boolean;
  /** Something keeps the screen on (Wake Lock or the looping video). */
  readonly screenKeptOn: boolean;
  /** Overrides the phone's compass (Storybook). */
  readonly headingDeg?: number | undefined;
}) => {
  const [confirm, setConfirm] = React.useState<'stop' | 'reset' | undefined>();

  return (
    <div className='safe-area-padding mx-auto flex w-full max-w-xl flex-1 flex-col gap-3'>
      <h1
        className={cn(
          'text-2xl font-semibold text-balance',
          speedtest.phase !== 'intro' && speedtest.phase !== 'resume' && 'sr-only',
        )}
      >
        Měření mobilního internetu
      </h1>

      {speedtest.phase === 'loading' && <Waiting label='Načítám uložená měření…' />}

      {(speedtest.phase === 'intro' || speedtest.phase === 'resume') && (
        <Intro
          resume={speedtest.phase === 'resume'}
          session={speedtest.session}
          samples={speedtest.samples}
          locationError={speedtest.locationError}
          wifi={wifi}
          onStart={() => void actions.start()}
          onResume={actions.resume}
          onReset={() => setConfirm('reset')}
        />
      )}

      {speedtest.phase === 'starting' && (
        <>
          <Waiting label='Čekám na polohu. Pokud se telefon ptá, povolte ji.' />
          {/* iOS may leave the location prompt hanging; this is the way out without a reload. */}
          <Button variant='outline' size='lg' onClick={() => void actions.cancel()}>
            <IconX />
            Zrušit
          </Button>
        </>
      )}

      {speedtest.phase === 'running' && (
        <div className='fixed inset-0 z-10 bg-background'>
          <TrackView
            fill
            samples={speedtest.samples}
            here={speedtest.fix}
            headingDeg={headingDeg}
            top={
              <Live
                samples={speedtest.samples}
                measuring={speedtest.measuring}
                fix={speedtest.fix}
                screenKeptOn={screenKeptOn}
                storageFailed={speedtest.storageFailed}
              />
            }
            bottom={
              <Button
                variant='destructive'
                className='h-11 rounded-full px-4'
                onClick={() => setConfirm('stop')}
              >
                <IconPlayerStop />
                Ukončit
              </Button>
            }
          />
        </div>
      )}

      {speedtest.phase === 'stopped' && (
        <>
          <Totals samples={speedtest.samples} />
          {speedtest.locationError !== undefined && (
            <LocationAlert reason={speedtest.locationError} />
          )}
          {speedtest.session?.stoppedBy === 'time-limit' && <TimedOut onResume={actions.resume} />}
          {speedtest.storageFailed && <StorageWarning />}
          <TrackView samples={speedtest.samples} />
          <Exports session={speedtest.session} samples={speedtest.samples} />
          <Button variant='outline' size='lg' onClick={() => setConfirm('reset')}>
            <IconRefresh />
            Nové měření
          </Button>
        </>
      )}

      <Confirm
        // The run may stop by itself (the time limit) while the question is open; „Ukončit“ would
        // then overwrite why it stopped.
        open={confirm === 'stop' && speedtest.phase === 'running'}
        onOpenChange={(open) => setConfirm(open ? 'stop' : undefined)}
        title='Ukončit měření?'
        description={'Naměřená data zůstanou v telefonu a půjdou stáhnout.'}
        confirmLabel='Ukončit'
        cancelLabel='Měřit dál'
        onConfirm={() => void actions.stop()}
      />
      <Confirm
        open={confirm === 'reset'}
        onOpenChange={(open) => setConfirm(open ? 'reset' : undefined)}
        title='Smazat naměřená data?'
        description={`${czechPlural(speedtest.samples.length, 'Smaže', 'Smažou', 'Smaže')} se ${speedtest.samples.length} měření a nejde to vrátit. Pokud je chcete mít, nejdřív si je stáhněte.`}
        confirmLabel='Smazat a začít znovu'
        cancelLabel='Ponechat'
        onConfirm={() => void actions.reset()}
      />
    </div>
  );
};

const Confirm = ({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly onConfirm: () => void;
}) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
        <AlertDialogAction variant='destructive' onClick={onConfirm}>
          {confirmLabel}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

const Waiting = ({ label }: { readonly label: string }) => (
  <p className='flex items-center gap-3 text-muted-foreground'>
    <Spinner className='size-5' />
    {label}
  </p>
);

const NBSP = ' ';

/** „1. 12. 2026“, with the spaces that keep it on one line. */
const formatDate = (date: Date) =>
  `${date.getDate()}.${NBSP}${date.getMonth() + 1}.${NBSP}${date.getFullYear()}`;

const formatTime = (date: Date) =>
  date.toLocaleTimeString('cs-CZ', { hour: 'numeric', minute: '2-digit' });

/** When the kept measurement ran: „1. 12. 2026, 10:00–10:42“, or across days with both dates. */
export const measuredWhen = (
  session: Session | undefined,
  samples: readonly Sample[],
): string | undefined => {
  const first = session?.startedAt ?? samples[0]?.startedAt;
  const last = samples.at(-1)?.startedAt ?? first;
  if (first === undefined || last === undefined) {
    return undefined;
  }

  const from = new Date(first);
  const to = new Date(last);
  return formatDate(from) === formatDate(to)
    ? `${formatDate(from)}, ${formatTime(from)}–${formatTime(to)}`
    : `${formatDate(from)} ${formatTime(from)} – ${formatDate(to)} ${formatTime(to)}`;
};

/** One line of what to know before starting: an icon, a bold lead and a short sentence. */
const Note = ({
  icon,
  title,
  children,
  warn = false,
}: {
  readonly icon: React.ReactNode;
  readonly title: string;
  readonly children: React.ReactNode;
  readonly warn?: boolean;
}) => (
  <li
    className={cn(
      'flex gap-2.5 text-sm leading-snug text-pretty [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0',
      warn ? 'text-destructive' : 'text-muted-foreground',
    )}
  >
    {icon}
    <span>
      <strong className={cn('font-medium', !warn && 'text-foreground')}>{title}</strong> {children}
    </span>
  </li>
);

const Intro = ({
  resume,
  session,
  samples,
  locationError,
  wifi,
  onStart,
  onResume,
  onReset,
}: {
  readonly resume: boolean;
  readonly session: Session | undefined;
  readonly samples: readonly Sample[];
  readonly locationError: 'denied' | 'unsupported' | undefined;
  readonly wifi: boolean;
  readonly onStart: () => void;
  readonly onResume: () => void;
  readonly onReset: () => void;
}) => {
  const when = measuredWhen(session, samples);
  return (
    <>
      <p className='text-base leading-relaxed text-pretty'>
        Každých 5&nbsp;sekund stáhnu malý soubor, změřím, jak dlouho to trvalo, a&nbsp;uložím to
        s&nbsp;vaší polohou. I&nbsp;místo bez signálu je výsledek.
      </p>

      <ul className='flex flex-col gap-2.5'>
        <Note icon={<IconWifiOff />} title='Vypněte Wi-Fi.' warn={wifi}>
          {wifi ? 'Telefon je teď na Wi-Fi. Měřit se mají' : 'Měří se'} mobilní data, asi
          180&nbsp;MB za hodinu.
        </Note>
        <Note icon={<IconBulb />} title='Displej zůstane zapnutý.'>
          Nechte stránku otevřenou.
        </Note>
        <Note
          icon={<IconClockStop />}
          title={`Po ${MAX_RUN_HOURS}\u00a0hodinách se měření samo zastaví.`}
        >
          Pak můžete jedním ťuknutím měřit dál.
        </Note>
        <Note icon={<IconMapPin />} title='Použije se vaše poloha.'>
          Telefon se zeptá na povolení.
        </Note>
        <Note icon={<IconShieldLock />} title='Server nic neukládá.'>
          Výsledky zůstávají jen ve vašem telefonu.
        </Note>
      </ul>

      {locationError !== undefined && <LocationAlert reason={locationError} />}

      <div className='sticky bottom-0 mt-auto flex flex-col gap-2 bg-background pt-2 pb-[calc(var(--safe-area-inset-bottom)+0.5rem)]'>
        {resume ? (
          <Card size='sm'>
            <CardHeader>
              <CardTitle>Rozpracované měření</CardTitle>
              <CardDescription>
                {when === undefined ? '' : `${when} · `}
                {samples.length}&nbsp;měření
              </CardDescription>
            </CardHeader>
            <CardContent className='grid grid-cols-2 gap-2'>
              <Button variant='outline' size='lg' onClick={onReset}>
                <IconRefresh />
                Začít znovu
              </Button>
              <Button size='lg' onClick={onResume}>
                <IconPlayerPlay />
                Pokračovat
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Button size='lg' className='h-11' onClick={onStart}>
            <IconPlayerPlay />
            Spustit měření
          </Button>
        )}
      </div>
    </>
  );
};

const Stat = ({ label, value }: { readonly label: string; readonly value: React.ReactNode }) => (
  <div className='flex flex-col'>
    <span className='text-xs text-muted-foreground'>{label}</span>
    <span className='text-base font-semibold tabular-nums'>{value}</span>
  </div>
);

const Totals = ({ samples }: { readonly samples: readonly Sample[] }) => {
  const result = summary(samples);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Měření ukončeno</CardTitle>
      </CardHeader>
      <CardContent className='grid grid-cols-3 gap-3'>
        <Stat label='Měření' value={result.count} />
        <Stat label='Nestaženo' value={result.failed} />
        <Stat label='Medián' value={formatMbps(result.medianMbps)} />
      </CardContent>
    </Card>
  );
};

const SmallStat = ({
  label,
  value,
}: {
  readonly label: string;
  readonly value: React.ReactNode;
}) => (
  <div className='flex flex-col items-end leading-tight'>
    <span className='text-[11px] text-muted-foreground'>{label}</span>
    <span className='text-sm font-semibold tabular-nums'>{value}</span>
  </div>
);

/** The top panel while measuring: the newest speed, the totals, and what needs attention. */
const Live = ({
  samples,
  measuring,
  fix,
  screenKeptOn,
  storageFailed,
}: {
  readonly samples: readonly Sample[];
  readonly measuring: boolean;
  /** Only a fresh fix (`MAX_FIX_AGE_MS`); without one the GPS has no signal. */
  readonly fix: Fix | undefined;
  readonly screenKeptOn: boolean;
  readonly storageFailed: boolean;
}) => {
  const last = samples.at(-1);
  return (
    <>
      {/* With a long speed or „bez signálu“, the stats wrap below the number instead of covering it. */}
      <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1'>
        {/* A steady number; the spinner beside it only fades, so nothing jumps or blinks. */}
        <div className='flex items-center gap-2'>
          <span
            className={cn(
              'text-2xl leading-tight font-semibold tabular-nums',
              last !== undefined && last.outcome !== 'ok' && 'text-muted-foreground',
            )}
          >
            {last === undefined
              ? '–'
              : last.outcome === 'ok'
                ? formatMbps(last.mbps)
                : OUTCOME_LABEL[last.outcome]}
          </span>
          <Spinner
            aria-label='Měřím'
            // Faded out, it must not go on announcing „Měřím“ to a screen reader.
            aria-hidden={measuring || last === undefined ? undefined : true}
            className={cn(
              'size-3.5 text-muted-foreground transition-opacity duration-500',
              measuring || last === undefined ? 'opacity-100' : 'opacity-0',
            )}
          />
        </div>
        <div className='ml-auto flex gap-3'>
          <SmallStat label='Měření' value={samples.length} />
          <SmallStat label='Medián' value={formatMbps(summary(samples).medianMbps)} />
          <SmallStat
            label='Odezva'
            value={last?.ttfbMs === undefined ? '–' : `${Math.round(last.ttfbMs)}${NBSP}ms`}
          />
          <SmallStat
            label='GPS'
            value={
              fix === undefined
                ? `bez${NBSP}signálu`
                : `±${NBSP}${Math.round(fix.accuracyM)}${NBSP}m`
            }
          />
        </div>
      </div>
      {!screenKeptOn && (
        <p className='flex items-start gap-1.5 text-xs text-destructive [&>svg]:mt-px [&>svg]:size-3.5 [&>svg]:shrink-0'>
          <IconAlertTriangle />
          Displej se může vypnout. Občas na něj ťukněte, jinak se měření zastaví.
        </p>
      )}
      {storageFailed && (
        <p className='flex items-start gap-1.5 text-xs text-destructive [&>svg]:mt-px [&>svg]:size-3.5 [&>svg]:shrink-0'>
          <IconAlertTriangle />
          Telefon přestal ukládat výsledky. Nezavírejte stránku a&nbsp;po ukončení si je stáhněte.
        </p>
      )}
    </>
  );
};

const TimedOut = ({ onResume }: { readonly onResume: () => void }) => (
  <Alert>
    <IconClockStop />
    <AlertTitle>Měření se po {MAX_RUN_HOURS}&nbsp;hodinách samo zastavilo</AlertTitle>
    <AlertDescription>
      <p>Aby telefon nestahoval data, i&nbsp;když na něj nikdo nekouká.</p>
      <Button size='sm' className='mt-2' onClick={onResume}>
        <IconPlayerPlay />
        Měřit dál
      </Button>
    </AlertDescription>
  </Alert>
);

const LocationAlert = ({ reason }: { readonly reason: 'denied' | 'unsupported' }) => (
  <Alert variant='destructive'>
    <IconAlertTriangle />
    <AlertTitle>
      {reason === 'denied' ? 'Poloha není povolená' : 'Prohlížeč polohu nezjistí'}
    </AlertTitle>
    <AlertDescription>
      {reason === 'denied'
        ? 'Bez polohy měření nemá smysl. Povolte ji pro tuto stránku v\u00a0nastavení prohlížeče a\u00a0zkuste to znovu.'
        : 'Zkuste jiný prohlížeč.'}
    </AlertDescription>
  </Alert>
);

const StorageWarning = () => (
  <Alert variant='destructive'>
    <IconAlertTriangle />
    <AlertTitle>Telefon přestal ukládat data</AlertTitle>
    <AlertDescription>
      Úložiště je nejspíš plné nebo zakázané. Po zavření stránky by se nová data ztratila. Stáhněte
      si je.
    </AlertDescription>
  </Alert>
);

const ExportButtons = ({
  session,
  samples,
}: {
  readonly session: Session | undefined;
  readonly samples: readonly Sample[];
}) => {
  const empty = samples.length === 0;
  const download = (extension: 'csv' | 'geojson') => {
    const text = extension === 'csv' ? UTF8_BOM + toCsv(samples) : toGeoJson(session, samples);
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
    // One column on a phone: „Stáhnout GeoJSON“ does not fit half of a 375 px screen.
    <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
      <Button variant='outline' disabled={empty} onClick={() => download('csv')}>
        <IconDownload />
        Stáhnout CSV
      </Button>
      <Button variant='outline' disabled={empty} onClick={() => download('geojson')}>
        <IconDownload />
        Stáhnout GeoJSON
      </Button>
      <Button variant='outline' disabled={empty} onClick={copy}>
        <IconCopy />
        Kopírovat CSV
      </Button>
      <Button variant='outline' disabled={empty} onClick={mail}>
        <IconMail />
        Odeslat e-mailem
      </Button>
    </div>
  );
};

const Exports = ({
  session,
  samples,
}: {
  readonly session: Session | undefined;
  readonly samples: readonly Sample[];
}) => (
  <Card>
    <CardHeader>
      <CardTitle>Data</CardTitle>
      <CardDescription>{PRIVACY}</CardDescription>
    </CardHeader>
    <CardContent>
      <ExportButtons session={session} samples={samples} />
    </CardContent>
  </Card>
);
