/**
 * The data of the speed test: one sample per download, tied to where the phone was. A failed
 * download is a sample too; a place without a usable connection is exactly what the test looks for.
 */

export type Outcome = 'ok' | 'timeout' | 'network-error' | 'http-error' | 'offline';

export interface Position {
  readonly lat: number;
  readonly lon: number;
  /** Radius of the fix's uncertainty, in meters. */
  readonly accuracyM: number;
  /** How old the fix was when the download started. */
  readonly ageMs: number;
}

export interface Sample {
  readonly id: string;
  readonly sessionId: string;
  /** ISO time the download started. */
  readonly startedAt: string;
  /** Where the phone was; null when no fix was known yet. */
  readonly position: Position | null;
  readonly outcome: Outcome;
  readonly httpStatus?: number;
  readonly bytes?: number;
  /** Time to the response headers. */
  readonly ttfbMs?: number;
  /** Time to the last byte of the body. */
  readonly durationMs?: number;
  readonly mbps?: number;
  /** `navigator.connection`, where the browser has it (Chromium on Android). */
  readonly connectionType?: string;
  readonly effectiveType?: string;
}

export interface Session {
  readonly id: string;
  readonly startedAt: string;
  readonly endedAt?: string;
  readonly status: 'running' | 'stopped';
  /**
   * Why a stopped run ended: a tap on „Ukončit“, or the time limit (`MAX_RUN_HOURS`). Kept with the
   * session, so the page still says so after a reload. Missing in sessions kept before it existed.
   */
  readonly stoppedBy?: 'user' | 'time-limit';
}

/** Megabits per second of `bytes` received in `durationMs`. */
export const megabitsPerSecond = (bytes: number, durationMs: number): number =>
  durationMs <= 0 ? 0 : (bytes * 8) / durationMs / 1000;

/**
 * The shortest body transfer counted. A body that arrives together with the headers would take
 * no measurable time and give an endless speed; one millisecond keeps the number finite.
 */
export const MIN_TRANSFER_MS = 1;

/**
 * The speed of the body alone, from `transferMs`: the time from the response headers to the last
 * byte. The wait for the headers and the connection set-up before it (DNS, TCP, TLS) are round
 * trips, not bandwidth; on a small file they would outweigh the transfer and cap every fast
 * connection at a few megabits.
 */
export const transferMbps = (bytes: number, transferMs: number): number =>
  megabitsPerSecond(bytes, Math.max(MIN_TRANSFER_MS, transferMs));

const median = (values: readonly number[]): number | undefined => {
  if (values.length === 0) {
    return undefined;
  }

  const sorted = values.toSorted((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

export interface Summary {
  readonly count: number;
  readonly failed: number;
  readonly medianMbps: number | undefined;
  readonly minMbps: number | undefined;
  readonly maxMbps: number | undefined;
}

export const summary = (samples: readonly Sample[]): Summary => {
  const speeds = samples.flatMap((sample) => (sample.mbps === undefined ? [] : [sample.mbps]));
  return {
    count: samples.length,
    failed: samples.filter((sample) => sample.outcome !== 'ok').length,
    medianMbps: median(speeds),
    minMbps: speeds.length === 0 ? undefined : Math.min(...speeds),
    maxMbps: speeds.length === 0 ? undefined : Math.max(...speeds),
  };
};

export const CSV_COLUMNS = [
  'timestamp',
  'lat',
  'lon',
  'accuracy_m',
  'outcome',
  'http_status',
  'bytes',
  'ttfb_ms',
  'duration_ms',
  'mbps',
  'connection_type',
  'effective_type',
] as const;

const round = (value: number | undefined, digits: number) =>
  value === undefined ? '' : String(Number(value.toFixed(digits)));

/** A field quoted only when it has to be (RFC 4180). */
const csvField = (value: string) =>
  /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

export const csvRow = (sample: Sample): string =>
  [
    sample.startedAt,
    round(sample.position?.lat, 7),
    round(sample.position?.lon, 7),
    round(sample.position?.accuracyM, 1),
    sample.outcome,
    sample.httpStatus === undefined ? '' : String(sample.httpStatus),
    sample.bytes === undefined ? '' : String(sample.bytes),
    round(sample.ttfbMs, 0),
    round(sample.durationMs, 0),
    round(sample.mbps, 3),
    sample.connectionType ?? '',
    sample.effectiveType ?? '',
  ]
    .map(csvField)
    .join(',');

export const CSV_HEADER = CSV_COLUMNS.join(',');

export const toCsv = (samples: readonly Sample[]): string =>
  [CSV_HEADER, ...samples.map(csvRow)].join('\n') + '\n';

/**
 * The samples as GeoJSON: a point per sample that has a position (GeoJSON puts longitude first),
 * the measurement in its properties. Samples without a position are kept apart, not lost.
 */
export const toGeoJson = (session: Session | undefined, samples: readonly Sample[]): string => {
  const properties = (sample: Sample) => {
    const { position, sessionId: _sessionId, ...rest } = sample;
    return { ...rest, accuracyM: position?.accuracyM, positionAgeMs: position?.ageMs };
  };

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      session,
      features: samples.flatMap((sample) =>
        sample.position === null
          ? []
          : [
              {
                type: 'Feature',
                geometry: {
                  type: 'Point',
                  coordinates: [sample.position.lon, sample.position.lat],
                },
                properties: properties(sample),
              },
            ],
      ),
      withoutPosition: samples
        .filter((sample) => sample.position === null)
        .map((sample) => properties(sample)),
    },
    null,
    2,
  );
};

/** `speedtest-2026-12-01-1430.csv`, in the phone's local time. */
export const exportFileName = (at: Date, extension: string): string => {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `speedtest-${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}.${extension}`;
};

export const formatMbps = (mbps: number | undefined): string => {
  if (mbps === undefined) {
    return '–';
  }

  const digits = mbps < 10 ? 1 : 0;
  return `${mbps.toLocaleString('cs-CZ', { minimumFractionDigits: digits, maximumFractionDigits: digits })} Mb/s`;
};

/** The Czech form for `count`: 1 bod, 2–4 body, 0 or 5 and more bodů. */
export const czechPlural = (count: number, one: string, few: string, many: string): string =>
  count === 1 ? one : count >= 2 && count <= 4 ? few : many;

export const OUTCOME_LABEL: Readonly<Record<Outcome, string>> = {
  ok: 'staženo',
  timeout: 'vypršel čas',
  'network-error': 'bez spojení',
  'http-error': 'chyba serveru',
  offline: 'offline',
};

/**
 * How long a `mailto:` link may be. Mail apps cut or refuse long links at different lengths; this
 * one opens in the common ones on phones.
 */
export const MAILTO_LIMIT = 30_000;

export const MAILTO_TRUNCATED_NOTE = 'Úplná data stáhněte tlačítkem „Stáhnout CSV“.';

const summaryText = (samples: readonly Sample[]) => {
  const result = summary(samples);
  return [
    `Měření: ${result.count}, neúspěšných: ${result.failed}`,
    `Medián: ${formatMbps(result.medianMbps)}, min.: ${formatMbps(result.minMbps)}, max.: ${formatMbps(result.maxMbps)}`,
  ].join('\n');
};

/**
 * A `mailto:` link with a summary and the samples as CSV in the body, since a link carries no
 * attachment. When all of them do not fit in `limit`, it keeps the newest that do and says so.
 */
export const mailtoHref = (
  samples: readonly Sample[],
  limit = MAILTO_LIMIT,
): { readonly href: string; readonly truncated: boolean; readonly included: number } => {
  const subject = 'Měření rychlosti internetu';
  const build = (rows: readonly Sample[], truncated: boolean) => {
    const body = [
      summaryText(samples),
      ...(truncated
        ? ['', `Obsahuje posledních ${rows.length} měření. ${MAILTO_TRUNCATED_NOTE}`]
        : []),
      '',
      CSV_HEADER,
      ...rows.map(csvRow),
    ].join('\n');
    return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const full = build(samples, false);
  if (full.length <= limit) {
    return { href: full, truncated: false, included: samples.length };
  }

  // The longest tail that fits: the link grows with every row, so a binary search finds it.
  let low = 0;
  let high = samples.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (build(samples.slice(samples.length - middle), true).length <= limit) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return { href: build(samples.slice(samples.length - low), true), truncated: true, included: low };
};
