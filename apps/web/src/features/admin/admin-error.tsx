import { IconAlertTriangle, IconMapOff, IconRefresh } from '@tabler/icons-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/**
 * A card in the middle of the admin's content area. It fills the area under the admin bar when a
 * page crashes inside it, and most of the screen when the admin itself cannot be shown.
 */
const AdminErrorCard = ({
  icon,
  title,
  description,
  children,
}: {
  readonly icon: React.ReactNode;
  readonly title: string;
  readonly description: string;
  readonly children: React.ReactNode;
}) => (
  <div className='flex h-full min-h-[60dvh] items-center justify-center p-4'>
    <Card className='w-full max-w-lg' role='alert'>
      <CardHeader>
        <CardTitle className='flex items-center gap-2'>
          {icon}
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-4'>{children}</CardContent>
    </Card>
  </div>
);

/** What the error says about itself, for the organizer to pass on to whoever fixes it. */
const errorText = (error: unknown) => {
  if (error instanceof Error) {
    return error.stack ?? `${error.name}: ${error.message}`;
  }

  return String(error);
};

/** A crash of an admin page, with what went wrong and the ways out. */
export const AdminCrashed = ({
  error,
  onReload,
  onHome,
}: {
  readonly error: unknown;
  readonly onReload: () => void;
  /** Leads to the dashboard; left out where the dashboard itself crashed, since it would lead back here. */
  readonly onHome?: (() => void) | undefined;
}) => (
  <AdminErrorCard
    icon={<IconAlertTriangle className='size-5 text-destructive' />}
    title='Stránka spadla'
    description='Něco se pokazilo a stránka se nemůže zobrazit. Zkuste ji načíst znovu. Když to nepomůže, pošlete vývojářům text chyby níže.'
  >
    <details className='rounded-md border bg-muted/50 text-xs'>
      <summary className='cursor-pointer px-3 py-2 font-medium'>Text chyby</summary>
      <pre className='max-h-60 overflow-auto px-3 pb-3 font-mono break-all whitespace-pre-wrap select-text'>
        {errorText(error)}
      </pre>
    </details>
    <div className='flex flex-wrap gap-2'>
      <Button onClick={onReload}>
        <IconRefresh /> Načíst znovu
      </Button>
      {onHome !== undefined && (
        <Button variant='outline' onClick={onHome}>
          Na přehled
        </Button>
      )}
    </div>
  </AdminErrorCard>
);

/** An admin address that leads nowhere, such as an old bookmark. */
export const AdminNotFound = ({
  pathname,
  onHome,
}: {
  readonly pathname: string;
  readonly onHome: () => void;
}) => (
  <AdminErrorCard
    icon={<IconMapOff className='size-5 text-muted-foreground' />}
    title='Stránka neexistuje'
    description='Na této adrese v části pro tvůrce nic není. Možná jde o starý odkaz nebo překlep.'
  >
    <code className='rounded-md border bg-muted/50 px-3 py-2 font-mono text-xs break-all'>
      {pathname}
    </code>
    <div>
      <Button onClick={onHome}>Na přehled</Button>
    </div>
  </AdminErrorCard>
);
