import { IconCompass, IconNavigationNorth } from '@tabler/icons-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { compass } from './compass';
import type { Fix } from './location';
import { formatMbps, OUTCOME_LABEL, type Sample } from './model';
import {
  fit,
  POOR_ACCURACY_M,
  project,
  projectHere,
  scaleBar,
  SPEED_BANDS,
  speedColor,
} from './track';

// Room at the edges for the scale bar and the north arrow.
const VIEWPORT = { width: 360, height: 360, padding: 30 } as const;
const FAILED = '#dc2626';
const LINE_WIDTH = 5;
/** The blue of the position dot in map apps. */
const HERE = '#2563eb';
/** Two rings, half a period apart, so one is always on its way out. */
const PULSE_DELAYS = [0, 1.2] as const;
/** Dots along a stretch without signal: a round cap every `DOT_GAP` units. */
const DOT_GAP = 7;

/**
 * The walk drawn as a line, like a robot vacuum's map, with no map underneath. A stretch between
 * two downloaded samples fades from the color of one speed to the other; a stretch that reaches a
 * failed download has no color and is only dotted, the way a dead spot looks. Each sample is a
 * small hole in the line, a failed one a red dot. Where the phone is now is a blue dot with
 * pulsing rings, as in map apps, in a pale circle of the fix's accuracy; without it (the
 * measurement stopped), the newest sample is ringed.
 *
 * The whole walk always fills the width: as it grows, the drawing zooms out. With the phone's
 * compass, the drawing turns so that the way the phone faces is up, as the street in front of
 * the person; a button switches to north up.
 */
export const TrackView = ({
  samples,
  here,
  className,
}: {
  readonly samples: readonly Sample[];
  /** Where the phone is now, while measuring. */
  readonly here?: Fix | undefined;
  readonly className?: string | undefined;
}) => {
  // Safe in `url(#…)`, whatever characters React puts in its ids.
  const id = React.useId().replaceAll(/[^\w-]/g, '');
  const heading = React.useSyncExternalStore(compass.subscribe, compass.getHeading);
  const [followCompass, setFollowCompass] = React.useState(true);
  const rotation = followCompass ? (heading ?? 0) : 0;
  const projected = React.useMemo(() => project(samples), [samples]);
  const herePlaced = React.useMemo(
    () => (here === undefined ? undefined : projectHere(samples, here)),
    [samples, here],
  );
  const fitted = React.useMemo(
    () => fit(projected, VIEWPORT, rotation, herePlaced),
    [projected, rotation, herePlaced],
  );
  const bar = scaleBar(fitted.scale, 100);
  const last = fitted.points.at(-1);
  const segments = fitted.points.slice(1).flatMap((point, index) => {
    const previous = fitted.points[index];
    return previous === undefined
      ? []
      : [
          {
            from: previous,
            to: point,
            key: `${id}-${index}`,
            signal: previous.sample.outcome === 'ok' && point.sample.outcome === 'ok',
          },
        ];
  });
  const arrow = { x: VIEWPORT.width - 26, y: 30 };

  return (
    <figure className={cn('flex flex-col gap-2', className)}>
      <div className='relative'>
        <svg
          viewBox={`0 0 ${VIEWPORT.width} ${VIEWPORT.height}`}
          className='aspect-square w-full rounded-xl bg-muted/40 ring-1 ring-foreground/10'
          role='img'
          aria-label={`Stopa měření, ${samples.length} bodů`}
        >
          {fitted.points.length === 0 && fitted.here === undefined ? (
            <text
              x={VIEWPORT.width / 2}
              y={VIEWPORT.height / 2}
              textAnchor='middle'
              className='fill-muted-foreground text-sm'
            >
              Stopa se začne kreslit s prvním měřením.
            </text>
          ) : (
            <>
              <defs>
                {segments
                  .filter((segment) => segment.signal)
                  .map((segment) => (
                    <linearGradient
                      key={segment.key}
                      id={segment.key}
                      gradientUnits='userSpaceOnUse'
                      x1={segment.from.x}
                      y1={segment.from.y}
                      x2={segment.to.x}
                      y2={segment.to.y}
                    >
                      <stop offset='0' stopColor={speedColor(segment.from.sample.mbps ?? 0)} />
                      <stop offset='1' stopColor={speedColor(segment.to.sample.mbps ?? 0)} />
                    </linearGradient>
                  ))}
              </defs>
              {segments.map((segment) =>
                segment.signal ? (
                  <line
                    key={segment.key}
                    x1={segment.from.x}
                    y1={segment.from.y}
                    x2={segment.to.x}
                    y2={segment.to.y}
                    stroke={`url(#${segment.key})`}
                    strokeWidth={LINE_WIDTH}
                    strokeLinecap='round'
                  />
                ) : (
                  <line
                    key={segment.key}
                    x1={segment.from.x}
                    y1={segment.from.y}
                    x2={segment.to.x}
                    y2={segment.to.y}
                    stroke={FAILED}
                    strokeWidth={LINE_WIDTH - 2}
                    strokeLinecap='round'
                    strokeDasharray={`0 ${DOT_GAP}`}
                  />
                ),
              )}
              {fitted.points.map((point) => {
                const faint = (point.sample.position?.accuracyM ?? 0) > POOR_ACCURACY_M;
                const ok = point.sample.outcome === 'ok';
                return (
                  <circle
                    key={point.sample.id}
                    cx={point.x}
                    cy={point.y}
                    r={ok ? 1.6 : 2.6}
                    // A hole in the line where it was measured; a red dot where nothing came.
                    className={ok ? 'fill-background' : undefined}
                    fill={ok ? undefined : FAILED}
                    opacity={faint ? 0.4 : 1}
                  >
                    <title>
                      {`${new Date(point.sample.startedAt).toLocaleTimeString('cs-CZ')} – ${
                        ok ? formatMbps(point.sample.mbps) : OUTCOME_LABEL[point.sample.outcome]
                      }`}
                    </title>
                  </circle>
                );
              })}
              {fitted.here !== undefined && here !== undefined ? (
                <g transform={`translate(${fitted.here.x} ${fitted.here.y})`}>
                  <circle
                    r={Math.min(here.accuracyM * fitted.scale, VIEWPORT.width / 2)}
                    fill={HERE}
                    fillOpacity={0.12}
                    stroke={HERE}
                    strokeOpacity={0.3}
                    strokeWidth={1}
                  />
                  {PULSE_DELAYS.map((delay) => (
                    <circle
                      key={delay}
                      r={7}
                      fill={HERE}
                      className='here-pulse'
                      style={{ animationDelay: `${delay}s` }}
                    />
                  ))}
                  <circle r={6.5} fill={HERE} strokeWidth={2.5} className='stroke-background' />
                </g>
              ) : (
                last !== undefined && (
                  <circle
                    cx={last.x}
                    cy={last.y}
                    r={10}
                    fill='none'
                    strokeWidth={2}
                    className='stroke-foreground'
                  />
                )
              )}
              <g transform='translate(12 16)'>
                <line
                  x1={0}
                  y1={0}
                  x2={bar.px}
                  y2={0}
                  strokeWidth={2}
                  className='stroke-foreground'
                />
                <line x1={0} y1={-4} x2={0} y2={4} strokeWidth={2} className='stroke-foreground' />
                <line
                  x1={bar.px}
                  y1={-4}
                  x2={bar.px}
                  y2={4}
                  strokeWidth={2}
                  className='stroke-foreground'
                />
                <text x={bar.px + 6} y={4} className='fill-foreground text-xs'>
                  {bar.meters >= 1000 ? `${bar.meters / 1000} km` : `${bar.meters} m`}
                </text>
              </g>
            </>
          )}
          {/* North: an arrow turned with the drawing, with S (sever) beyond its tip. */}
          <path
            d='M0 -11 L5 5 L0 2 L-5 5 Z'
            transform={`translate(${arrow.x} ${arrow.y}) rotate(${-rotation})`}
            className='fill-foreground'
          />
          <text
            x={arrow.x + fitted.north.x * 19}
            y={arrow.y + fitted.north.y * 19 + 3.5}
            textAnchor='middle'
            className='fill-muted-foreground text-[10px] font-semibold'
          >
            S
          </text>
        </svg>
        {heading !== undefined && (
          <Button
            variant='secondary'
            size='sm'
            className='absolute right-2 bottom-2'
            onClick={() => setFollowCompass((follow) => !follow)}
          >
            {followCompass ? <IconNavigationNorth /> : <IconCompass />}
            {followCompass ? 'Sever nahoře' : 'Podle kompasu'}
          </Button>
        )}
      </div>
      <figcaption className='flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground'>
        {SPEED_BANDS.map((band) => (
          <span key={band.label} className='inline-flex items-center gap-1'>
            <span className='size-2.5 rounded-full' style={{ backgroundColor: band.color }} />
            {band.label}
          </span>
        ))}
        <span>Mb/s</span>
        <span className='inline-flex items-center gap-1'>
          <span className='font-bold tracking-widest' style={{ color: FAILED }}>
            ···
          </span>
          nestaženo
        </span>
      </figcaption>
    </figure>
  );
};
