import {
  IconAlertTriangle,
  IconBulb,
  IconCompass,
  IconCopy,
  IconDownload,
  IconMail,
  IconPlayerPlay,
  IconPlayerStop,
  IconRefresh,
  IconShieldLock,
  IconWifiOff,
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { saveBlob } from '@/features/admin/download';
import { cn } from '@/lib/utils';

import { onWifi } from './controller';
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
  toJson,
} from './model';
import { screenLock } from './screen-lock';
import { TrackView } from './track-view';
import { useSpeedtest } from './use-speedtest';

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
    <div className='safe-area-padding mx-auto flex w-full max-w-xl flex-1 flex-col gap-4'>
      <h1 className='text-2xl font-semibold text-balance'>Měření mobilního internetu</h1>

      {speedtest.phase === 'loading' && <Waiting label='Načítám uložená měření…' />}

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
        <Waiting label='Čekám na polohu. Pokud se telefon ptá, povolte ji.' />
      )}

      {speedtest.phase === 'running' && (
        <>
          <Live
            samples={speedtest.samples}
            measuring={speedtest.measuring}
            accuracyM={speedtest.fix?.accuracyM}
          />
          <ScreenStatus />
          {speedtest.storageFailed && <StorageWarning />}
          <TrackView samples={speedtest.samples} here={speedtest.fix} />
          <Button variant='destructive' size='lg' onClick={() => setConfirm('stop')}>
            <IconPlayerStop />
            Ukončit měření
          </Button>
          <Exports session={speedtest.session} samples={speedtest.samples} />
        </>
      )}

      {speedtest.phase === 'stopped' && (
        <>
          <Totals samples={speedtest.samples} />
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
        open={confirm === 'stop'}
        onOpenChange={(open) => setConfirm(open ? 'stop' : undefined)}
        title='Ukončit měření?'
        description={'Naměřená data zůstanou v\u00a0telefonu a\u00a0půjdou stáhnout.'}
        confirmLabel='Ukončit'
        cancelLabel='Měřit dál'
        onConfirm={() => void speedtest.stop()}
      />
      <Confirm
        open={confirm === 'reset'}
        onOpenChange={(open) => setConfirm(open ? 'reset' : undefined)}
        title='Smazat naměřená data?'
        description={`Smaže se ${speedtest.samples.length} měření a\u00a0nejde to vrátit. Pokud je chcete mít, nejdřív si je stáhněte.`}
        confirmLabel='Smazat a začít znovu'
        cancelLabel='Ponechat'
        onConfirm={() => void speedtest.reset()}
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
    <p className='text-base leading-relaxed text-pretty'>
      Stránka zjišťuje, jak rychlý je mobilní internet v&nbsp;různých místech. Každých 5&nbsp;sekund
      stáhne malý soubor, změří, jak dlouho to trvalo, a&nbsp;uloží to spolu s&nbsp;vaší polohou.
      Když se soubor stáhnout nepodaří, uloží i&nbsp;to: místo bez signálu je také výsledek.
    </p>

    <Alert variant={onWifi() ? 'destructive' : 'default'}>
      <IconWifiOff />
      <AlertTitle>Vypněte Wi-Fi</AlertTitle>
      <AlertDescription>
        {onWifi()
          ? 'Telefon je teď připojený přes Wi-Fi. Před spuštěním ji vypněte, měří se mobilní data.'
          : 'Měří se mobilní data; přes Wi-Fi by výsledky neříkaly nic.'}
      </AlertDescription>
    </Alert>

    <Alert>
      <IconBulb />
      <AlertTitle>Displej zůstane zapnutý</AlertTitle>
      <AlertDescription>
        Po spuštění stránka nedovolí telefonu displej vypnout. Nechte ji otevřenou, jinak telefon
        měření pozastaví. Měření spotřebuje asi 180&nbsp;MB dat za hodinu.
      </AlertDescription>
    </Alert>

    <Alert>
      <IconCompass />
      <AlertTitle>Stopa podle kompasu</AlertTitle>
      <AlertDescription>
        Nakreslená trasa se otáčí podle toho, kam telefon míří. iPhone se po spuštění zeptá na
        přístup k&nbsp;pohybu a&nbsp;orientaci; bez něj zůstane sever nahoře.
      </AlertDescription>
    </Alert>

    <Alert>
      <IconShieldLock />
      <AlertTitle>Soukromí</AlertTitle>
      <AlertDescription>{PRIVACY}</AlertDescription>
    </Alert>

    {locationError !== undefined && (
      <Alert variant='destructive'>
        <IconAlertTriangle />
        <AlertTitle>
          {locationError === 'denied' ? 'Poloha není povolená' : 'Prohlížeč polohu nezjistí'}
        </AlertTitle>
        <AlertDescription>
          {locationError === 'denied'
            ? 'Bez polohy měření nemá smysl. Povolte ji pro tuto stránku v nastavení prohlížeče a zkuste to znovu.'
            : 'Zkuste jiný prohlížeč.'}
        </AlertDescription>
      </Alert>
    )}

    {resume ? (
      <Card>
        <CardHeader>
          <CardTitle>Rozpracované měření</CardTitle>
          <CardDescription>
            V&nbsp;telefonu je uloženo {count} měření. Chcete na ně navázat?
          </CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-2'>
          <Button size='lg' onClick={onResume}>
            <IconPlayerPlay />
            Pokračovat v&nbsp;měření
          </Button>
          <Button variant='outline' size='lg' onClick={onReset}>
            <IconRefresh />
            Začít znovu
          </Button>
        </CardContent>
      </Card>
    ) : (
      <Button size='lg' onClick={onStart}>
        <IconPlayerPlay />
        Spustit měření
      </Button>
    )}
  </>
);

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
    <Card>
      <CardContent className='flex flex-col gap-4'>
        <div className='flex flex-col items-center gap-1'>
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
                <Spinner />
                Měřím…
              </>
            ) : last === undefined ? (
              'Za chvíli začnu měřit.'
            ) : (
              `Naposledy v ${new Date(last.startedAt).toLocaleTimeString('cs-CZ')}`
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
      </CardContent>
    </Card>
  );
};

/** Whether the screen is kept on; when nothing works, the person has to keep it on by hand. */
const ScreenStatus = () => {
  const mode = React.useSyncExternalStore(screenLock.subscribe, screenLock.getMode);
  return mode === 'none' ? (
    <Alert variant='destructive'>
      <IconAlertTriangle />
      <AlertTitle>Displej se může vypnout</AlertTitle>
      <AlertDescription>
        Telefon nedovolil nechat displej zapnutý. Občas na něj ťukněte nebo v&nbsp;nastavení
        prodlužte automatické zamykání, jinak se měření zastaví.
      </AlertDescription>
    </Alert>
  ) : (
    <Badge variant='secondary' className='self-center'>
      <IconBulb />
      Displej zůstane zapnutý
    </Badge>
  );
};

const StorageWarning = () => (
  <Alert variant='destructive'>
    <IconAlertTriangle />
    <AlertTitle>Telefon přestal ukládat data</AlertTitle>
    <AlertDescription>
      Úložiště je nejspíš plné nebo zakázané. Měření běží dál, ale po zavření stránky by se nová
      data ztratila. Stáhněte si je.
    </AlertDescription>
  </Alert>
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
    <Card>
      <CardHeader>
        <CardTitle>Data</CardTitle>
        <CardDescription>{PRIVACY}</CardDescription>
      </CardHeader>
      <CardContent className='grid grid-cols-2 gap-2'>
        <Button variant='outline' disabled={empty} onClick={() => download('csv')}>
          <IconDownload />
          Stáhnout CSV
        </Button>
        <Button variant='outline' disabled={empty} onClick={() => download('json')}>
          <IconDownload />
          Stáhnout JSON
        </Button>
        <Button variant='outline' disabled={empty} onClick={copy}>
          <IconCopy />
          Kopírovat CSV
        </Button>
        <Button variant='outline' disabled={empty} onClick={mail}>
          <IconMail />
          Odeslat e-mailem
        </Button>
      </CardContent>
    </Card>
  );
};
