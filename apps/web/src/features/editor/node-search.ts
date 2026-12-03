import type { Draft, DraftNode } from './draft';

/** Where in a node a search found its words, from the most telling place to the least. */
export type MatchField = 'id' | 'summary' | 'segment' | 'choice' | 'note';

/** A node found by a search. */
export interface NodeMatch {
  readonly node: DraftNode;
  /** The node's place among the draft's nodes, which gives its color. */
  readonly index: number;
  /** The most telling place the words were found in. */
  readonly field: MatchField;
  /**
   * A piece of the text the words were found in, around the first of them, when it is not the id
   * or the summary, which the result shows anyway.
   */
  readonly excerpt?: string;
}

/** How many nodes a search returns at most. */
export const MAX_MATCHES = 50;

/** How many characters of text an excerpt shows before the word found. */
const EXCERPT_BEFORE = 30;

/** How many characters an excerpt has at most. */
const EXCERPT_LENGTH = 120;

/**
 * The text as a search compares it: lower case, without diacritics, so „pekarna“ finds „Pekárna“.
 * Each character stays one, so a place in it is the same place in the text.
 */
export const searchable = (text: string): string =>
  text
    .split('')
    // The letter without its marks comes first in the decomposed form: „á“ is „a“ and a mark.
    .map((character) => character.normalize('NFD').charAt(0).toLowerCase().charAt(0))
    .join('');

/** The words of a query, as a search compares them; empty for a query of only spaces. */
const wordsOf = (query: string): readonly string[] =>
  searchable(query)
    .split(/\s+/)
    .filter((word) => word !== '');

/** The texts of a node a search looks in, by where they are. */
const textsOf = (node: DraftNode): readonly (readonly [MatchField, string])[] => [
  ['id', node.id],
  ['summary', node.summary],
  ...node.segments.map((segment) => ['segment', segment.text] as const),
  ...node.choices.map((choice) => ['choice', choice.label] as const),
  ...(node.note === undefined ? [] : [['note', node.note] as const]),
  ...node.segments.flatMap((segment) =>
    segment.note === undefined ? [] : [['note', segment.note] as const],
  ),
];

/** The text around `at` on one line, with an ellipsis where it is cut. */
const excerptOf = (text: string, at: number): string => {
  const line = text.replace(/\s+/g, ' ');
  // Spaces folded before `at` move it back by as many characters.
  const folded = text.slice(0, at).replace(/\s+/g, ' ').length;
  const from = Math.max(0, folded - EXCERPT_BEFORE);
  const to = Math.min(line.length, from + EXCERPT_LENGTH);
  return `${from > 0 ? '…' : ''}${line.slice(from, to).trim()}${to < line.length ? '…' : ''}`;
};

/** How telling a find is: the lower, the higher in the results. */
const rankOf = (field: MatchField, whole: boolean, prefix: boolean): number => {
  if (field === 'id') {
    return whole ? 0 : prefix ? 1 : 3;
  }

  if (field === 'summary') {
    return prefix ? 2 : 4;
  }

  return { segment: 5, choice: 6, note: 7 }[field];
};

/**
 * The nodes of `draft` with every word of `query` in their id, summary, text, choices or notes,
 * the most telling first: an id that is the query, then ids and summaries starting with it, then
 * the rest, and in the order of the draft among equals. Without diacritics and letter case, so
 * „pekarna“ finds „Pekárna“. At most `most`, `MAX_MATCHES` unless told; none for an empty query.
 */
export const searchNodes = (
  draft: Draft,
  query: string,
  most: number = MAX_MATCHES,
): readonly NodeMatch[] => {
  const words = wordsOf(query);
  if (words.length === 0) {
    return [];
  }

  const phrase = words.join(' ');
  const found = draft.nodes.flatMap((node, index) => {
    const texts = textsOf(node).map(([field, text]) => [field, text, searchable(text)] as const);
    const everyWord = words.every((word) =>
      texts.some(([, , compared]) => compared.includes(word)),
    );
    if (!everyWord) {
      return [];
    }

    // Where the first word is, in the most telling text it is in.
    const ranked = texts
      .filter(([, , compared]) => compared.includes(words[0]!))
      .map(([field, text, compared]) => ({
        field,
        text,
        at: compared.indexOf(words[0]!),
        rank: rankOf(field, compared === phrase, compared.startsWith(phrase)),
      }))
      .toSorted((first, second) => first.rank - second.rank)[0];
    // Every word is in some text, the first one too.
    const best = ranked!;
    const shown = best.field === 'id' || best.field === 'summary';
    return [
      {
        rank: best.rank,
        match: {
          node,
          index,
          field: best.field,
          ...(shown ? {} : { excerpt: excerptOf(best.text, best.at) }),
        },
      },
    ];
  });

  return found
    .toSorted((first, second) => first.rank - second.rank || first.match.index - second.match.index)
    .slice(0, most)
    .map((result) => result.match);
};
