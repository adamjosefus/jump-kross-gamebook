import { describe, expect, it } from 'vitest';

import type { Draft, DraftNode } from '@/features/editor/draft';
import { MAX_MATCHES, searchable, searchNodes } from '@/features/editor/node-search';

const node = (id: string, summary: string, more: Partial<DraftNode> = {}): DraftNode => ({
  id,
  summary,
  segments: [{ text: '' }],
  choices: [],
  ...more,
});

const draft: Draft = {
  version: 1,
  starts: ['pekarna'],
  nodes: [
    node('pekarna', 'Nákup v pekárně', {
      segments: [{ text: 'Za pultem čeká pekařka.\n\nCo si koupíte?' }],
      choices: [{ label: 'Chleba za 3 mince', to: 'cesta_domu' }],
    }),
    node('cesta_domu', 'Cesta domů s chlebem', { note: 'Kapitola: Návrat' }),
    node('uzel_3', 'Les', { segments: [{ text: 'Tma.', note: 'Zmínit pekárnu.' }] }),
  ],
};

const ids = (query: string) => searchNodes(draft, query).map((match) => match.node.id);

describe('searching the nodes', () => {
  it('compares without diacritics and letter case, keeping every place', () => {
    expect(searchable('Pekárně Ů')).toBe('pekarne u');
    expect(searchable('Pekárně Ů')).toHaveLength('Pekárně Ů'.length);
  });

  it('finds nothing for an empty query', () => {
    expect(ids('  ')).toEqual([]);
  });

  it('finds the ids and summaries first, then the texts and notes', () => {
    expect(ids('pekar')).toEqual(['pekarna', 'uzel_3']);
    expect(ids('chleb')).toEqual(['cesta_domu', 'pekarna']);
  });

  it('puts an id that is the query first', () => {
    expect(ids('uzel_3')).toEqual(['uzel_3']);
    expect(ids('ces')[0]).toBe('cesta_domu');
  });

  it('needs every word, anywhere in the node', () => {
    expect(ids('pekarka koupite')).toEqual(['pekarna']);
    expect(ids('pekarka les')).toEqual([]);
  });

  it('shows a piece of the text where the words were found', () => {
    const [match] = searchNodes(draft, 'koupíte');
    expect(match?.field).toBe('segment');
    expect(match?.excerpt).toBe('Za pultem čeká pekařka. Co si koupíte?');
    expect(searchNodes(draft, 'navrat')[0]).toMatchObject({
      field: 'note',
      excerpt: 'Kapitola: Návrat',
    });
    expect(searchNodes(draft, 'les')[0]?.excerpt).toBeUndefined();
  });

  it('cuts a long text around the word', () => {
    const long: Draft = {
      ...draft,
      nodes: [
        node('dlouhy', 'Dlouhý', {
          segments: [{ text: `${'a '.repeat(100)}hledane ${'b '.repeat(100)}` }],
        }),
      ],
    };
    const excerpt = searchNodes(long, 'hledane')[0]?.excerpt ?? '';
    expect(excerpt.startsWith('…')).toBe(true);
    expect(excerpt.endsWith('…')).toBe(true);
    expect(excerpt).toContain('hledane');
  });

  it('returns a limited number of nodes', () => {
    const many: Draft = {
      ...draft,
      nodes: Array.from({ length: MAX_MATCHES + 5 }, (_slot, index) =>
        node(`uzel_${index + 1}`, 'Les'),
      ),
    };
    expect(searchNodes(many, 'les')).toHaveLength(MAX_MATCHES);
    expect(searchNodes(many, 'les', MAX_MATCHES + 1)).toHaveLength(MAX_MATCHES + 1);
  });
});
