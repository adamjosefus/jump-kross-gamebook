import * as React from 'react';

import { cn } from '@/lib/utils';

import { formatMbps, OUTCOME_LABEL, type Sample } from './model';
import { fit, POOR_ACCURACY_M, project, scaleBar, SPEED_BANDS, speedColor } from './track';

// Room at the top for the scale bar and the north arrow.
const VIEWPORT = { width: 360, height: 360, padding: 32 } as const;
const FAILED = '#dc2626';

/**
 * The walk drawn as a line, like a robot vacuum's map: no map underneath, north up, every sample a
 * dot colored by its speed and every failed download a cross. The newest sample is ringed.
 */
export const TrackView = ({
  samples,
  className,
}: {
  readonly samples: readonly Sample[];
  readonly className?: string | undefined;
}) => {
  const fitted = React.useMemo(() => fit(project(samples), VIEWPORT), [samples]);
  const bar = scaleBar(fitted.scale, 100);
  const last = fitted.points.at(-1);
  const line = fitted.points
    .map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(' ');

  return (
    <figure className={cn('flex flex-col gap-2', className)}>
      <svg
        viewBox={`0 0 ${VIEWPORT.width} ${VIEWPORT.height}`}
        className='aspect-square w-full rounded-2xl border bg-muted/40'
        role='img'
        aria-label={`Stopa měření, ${samples.length} bodů`}
      >
        {fitted.points.length === 0 ? (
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
            <polyline
              points={line}
              fill='none'
              strokeWidth={2}
              strokeLinejoin='round'
              strokeLinecap='round'
              className='stroke-foreground/30'
            />
            {fitted.points
              // Crosses last, so a failure is never hidden under a dot at the same place.
              .toSorted(
                (first, second) =>
                  Number(first.sample.outcome !== 'ok') - Number(second.sample.outcome !== 'ok'),
              )
              .map((point) => {
                const faint = (point.sample.position?.accuracyM ?? 0) > POOR_ACCURACY_M;
                const title = `${new Date(point.sample.startedAt).toLocaleTimeString('cs-CZ')} – ${
                  point.sample.outcome === 'ok'
                    ? formatMbps(point.sample.mbps)
                    : OUTCOME_LABEL[point.sample.outcome]
                }`;
                return point.sample.outcome === 'ok' ? (
                  <circle
                    key={point.sample.id}
                    cx={point.x}
                    cy={point.y}
                    r={5}
                    fill={speedColor(point.sample.mbps ?? 0)}
                    opacity={faint ? 0.35 : 1}
                  >
                    <title>{title}</title>
                  </circle>
                ) : (
                  <g
                    key={point.sample.id}
                    transform={`translate(${point.x} ${point.y})`}
                    stroke={FAILED}
                    strokeWidth={2.5}
                    strokeLinecap='round'
                    opacity={faint ? 0.35 : 1}
                  >
                    <title>{title}</title>
                    <line x1={-5} y1={-5} x2={5} y2={5} />
                    <line x1={-5} y1={5} x2={5} y2={-5} />
                  </g>
                );
              })}
            {last !== undefined && (
              <circle
                cx={last.x}
                cy={last.y}
                r={10}
                fill='none'
                strokeWidth={2}
                className='stroke-foreground'
              />
            )}
            <g transform={`translate(12 14)`}>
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
            <text
              x={VIEWPORT.width - 18}
              y={18}
              textAnchor='middle'
              className='fill-muted-foreground text-xs font-semibold'
            >
              ↑ S
            </text>
          </>
        )}
      </svg>
      <figcaption className='flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground'>
        {SPEED_BANDS.map((band) => (
          <span key={band.label} className='inline-flex items-center gap-1'>
            <span className='size-2.5 rounded-full' style={{ backgroundColor: band.color }} />
            {band.label}
          </span>
        ))}
        <span>Mb/s</span>
        <span className='inline-flex items-center gap-1'>
          <span className='font-bold' style={{ color: FAILED }}>
            ×
          </span>
          nestaženo
        </span>
      </figcaption>
    </figure>
  );
};
