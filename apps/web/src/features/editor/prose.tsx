import * as React from 'react';

import { paragraphsOf, type Paragraph, type Run } from '@/features/player/story-text/markdown';
import { cn } from '@/lib/utils';

const RunText = ({ run }: { readonly run: Run }) => {
  let content: React.ReactNode = run.text;
  if (run.marks.includes('code')) {
    content = <code className='rounded bg-muted px-1 font-mono text-[0.85em]'>{content}</code>;
  }

  if (run.marks.includes('em')) {
    content = <em>{content}</em>;
  }

  if (run.marks.includes('strong')) {
    content = <strong className='font-semibold'>{content}</strong>;
  }

  return content;
};

const PARAGRAPH_LOOK: Readonly<Record<Paragraph['kind'], string>> = {
  h1: 'text-lg font-semibold',
  h2: 'text-base font-semibold',
  h3: 'font-semibold',
  p: '',
  quote: 'border-l-2 border-muted-foreground/30 pl-3 italic',
};

/** Where the text has one size, as on a card: a heading is only bolder. */
const EVEN_LOOK: Readonly<Record<Paragraph['kind'], string>> = {
  ...PARAGRAPH_LOOK,
  h1: 'font-semibold',
  h2: 'font-semibold',
};

/**
 * Markdown as compact prose: headings, paragraphs, quotes and lists with their marks, as the player
 * shows them, only smaller. Plain blocks, not flex, so the text flows around what floats beside it.
 * Nothing for a text with no paragraph in it.
 */
export const Prose = ({
  text,
  lines = false,
  even = false,
  gap = 'mt-2',
}: {
  readonly text: string;
  /** Keeps each line of a paragraph on a line of its own, as it was written. */
  readonly lines?: boolean;
  /** Headings at the size of the text around them. */
  readonly even?: boolean;
  /** The room between two paragraphs, as a class. */
  readonly gap?: string;
}) => {
  const paragraphs = React.useMemo(() => paragraphsOf(text), [text]);
  const look = even ? EVEN_LOOK : PARAGRAPH_LOOK;
  return paragraphs.map((paragraph, place) => (
    <p
      // Paragraphs have no id; their order is all there is.
      // oxlint-disable-next-line react/no-array-index-key
      key={place}
      className={cn(
        look[paragraph.kind],
        lines && 'whitespace-pre-line',
        place > 0 && paragraph.continued !== true && gap,
      )}
      style={paragraph.depth > 0 ? { paddingLeft: `${paragraph.depth * 1.25}rem` } : undefined}
    >
      {paragraph.marker !== undefined && (
        <span className='mr-1.5 text-muted-foreground'>{paragraph.marker}</span>
      )}
      {paragraph.runs.map((run, index) => (
        // oxlint-disable-next-line react/no-array-index-key
        <RunText key={index} run={run} />
      ))}
    </p>
  ));
};

/**
 * A node's summary as it is written in the detail: its lines kept, an empty line between them a
 * new paragraph, and its Markdown shown as a segment's is. A summary Markdown makes no paragraph
 * of, as a lone `---`, shows as it is written.
 */
export const SummaryProse = ({
  summary,
  even,
  gap,
}: {
  readonly summary: string;
  readonly even?: boolean;
  readonly gap?: string;
}) =>
  paragraphsOf(summary).length === 0 ? (
    <p className='whitespace-pre-line'>{summary}</p>
  ) : (
    <Prose
      text={summary}
      lines
      {...(even === undefined ? {} : { even })}
      {...(gap === undefined ? {} : { gap })}
    />
  );
