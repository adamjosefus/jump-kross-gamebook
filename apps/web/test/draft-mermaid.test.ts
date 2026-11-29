import { describe, expect, it } from 'vitest';

import { startsOf, toMermaid, type Draft } from '@/features/editor/draft';
import { fromMermaid } from '@/features/editor/draft-mermaid';
import { SAMPLE_DRAFT } from '@/features/editor/sample-draft';

/** The draft read from `text`, failing the test when there is none. */
const draftOf = (text: string): Draft => {
  const read = fromMermaid(text);
  if (read.kind !== 'draft') {
    throw new Error(read.message);
  }

  return read.draft;
};

/** Each node as its id, summary and choices written as `text→target`. */
const linksOf = (draft: Draft) =>
  draft.nodes.map((node) => [
    node.id,
    node.summary,
    node.choices.map((choice) => `${choice.label}→${choice.to}`),
  ]);

/** What a summary diagram keeps of a draft's nodes: ids, summaries and choices. */
const shape = (draft: Draft) => ({
  nodes: draft.nodes.map((node) => ({
    id: node.id,
    summary: node.summary,
    choices: node.choices,
  })),
});

describe('fromMermaid', () => {
  it('reads back the shape of a draft from its summary diagram', () => {
    const read = draftOf(toMermaid(SAMPLE_DRAFT));
    expect(shape(read)).toEqual(shape(SAMPLE_DRAFT));
    expect(read.starts).toEqual(startsOf(SAMPLE_DRAFT).map((node) => node.id));
  });

  it('reads back the note and the segments from the full diagram', () => {
    const draft: Draft = {
      version: 1,
      starts: ['a'],
      nodes: [
        {
          id: 'a',
          summary: 'Pekárna',
          note: 'QR: 6',
          segments: [{ text: 'Voní to.\nPekařka čeká.' }, { text: 'Co si koupíte?' }],
          choices: [
            { label: '', to: 'end' },
            { label: 'Pak "dál"', to: 'end' },
          ],
        },
        { id: 'end', summary: '', segments: [{ text: 'Konec.' }], choices: [] },
      ],
    };
    expect(draftOf(toMermaid(draft, 'full'))).toEqual(draft);
  });

  it('reads a flowchart written by hand', () => {
    const read = draftOf(
      [
        '---',
        'title: Příběh',
        '---',
        'graph LR',
        '  %% a comment',
        '  A[Start] --> B(Les) & C{Řeka};',
        '  B -- Dál --> D((Konec))',
        '  C -->|"Přeplavat"| D',
        '  C -.-> B',
        '  subgraph kapitola',
        '    D',
        '  end',
        '  style D fill:#f9f',
        '  classDef red fill:#f00',
      ].join('\n'),
    );
    expect(read.starts).toEqual(['start']);
    expect(linksOf(read)).toEqual([
      ['start', 'Start', ['→les', '→reka']],
      ['les', 'Les', ['Dál→konec']],
      ['reka', 'Řeka', ['Přeplavat→konec', '→les']],
      ['konec', 'Konec', []],
    ]);
  });

  it('keeps a note and a segment with an empty line in them whole', () => {
    const draft: Draft = {
      version: 1,
      starts: ['a'],
      nodes: [
        {
          id: 'a',
          summary: 'Pekárna',
          note: 'Podmínka\n\nQR: 6',
          segments: [{ text: 'První odstavec.\n\nDruhý odstavec.' }, { text: 'Dál.' }],
          choices: [],
        },
      ],
    };
    expect(draftOf(toMermaid(draft, 'full'))).toEqual(draft);
  });

  it('reads an arrow with its text written without spaces', () => {
    expect(linksOf(draftOf('flowchart TD\n  a --text--> b\n  b ==dál==> c'))).toEqual([
      ['a', '', ['text→b']],
      ['b', '', ['dál→c']],
      ['c', '', []],
    ]);
  });

  it('splits statements at semicolons and comments outside of labels only', () => {
    expect(linksOf(draftOf('flowchart TD;a-->b;b-->c["x %% y; z"] %% comment'))).toEqual([
      ['a', '', ['→b']],
      ['b', '', ['→c']],
      ['c', 'x %% y; z', []],
    ]);
  });

  it('takes an arrow that only places nodes for no choice', () => {
    expect(linksOf(draftOf('flowchart TD\n  a --> b\n  a ~~~ c'))).toEqual([
      ['a', '', ['→b']],
      ['b', '', []],
      ['c', '', []],
    ]);
  });

  it('reads back texts with `#` and `|` in them', () => {
    const draft: Draft = {
      version: 1,
      starts: ['a'],
      nodes: [
        {
          id: 'a',
          summary: 'Cena #1; ok',
          segments: [{ text: '' }],
          choices: [{ label: 'Ano | ne', to: 'b' }],
        },
        { id: 'b', summary: 'Konec', segments: [{ text: '' }], choices: [] },
      ],
    };
    expect(draftOf(toMermaid(draft))).toEqual(draft);
  });

  it('keeps a number too large for a character as written', () => {
    expect(draftOf('flowchart TD\n  a[Kód #1234567;] --> b').nodes[0]!.summary).toBe(
      'Kód #1234567;',
    );
  });

  it('leaves out subgraphs and the arrows from and into them', () => {
    const read = draftOf(
      [
        'flowchart TD',
        '  subgraph les [Les]',
        '    a[Mýtina] --> b[Potok]',
        '  end',
        '  les --> c[Konec]',
        '  b --> c',
      ].join('\n'),
    );
    expect(linksOf(read)).toEqual([
      ['a', 'Mýtina', ['→b']],
      ['b', 'Potok', ['→c']],
      ['c', 'Konec', []],
    ]);
  });

  it('names numbered nodes as the editor does and keeps their ids apart', () => {
    const read = draftOf('flowchart TD\n  1 --> uzel_1\n  uzel_1 --> 2');
    expect(read.nodes.map((node) => node.id)).toEqual(['uzel_1', 'uzel_1_2', 'uzel_2']);
    expect(read.nodes[0]!.choices).toEqual([{ label: '', to: 'uzel_1_2' }]);
  });

  it('gives back the words Mermaid keeps for itself', () => {
    const read = draftOf('flowchart TD\n  a --> end_["end"]');
    expect(read.nodes.map((node) => [node.id, node.summary])).toEqual([
      ['a', ''],
      ['end', ''],
    ]);
  });

  it('says which lines it could not read', () => {
    const read = fromMermaid('flowchart TD\n  a --> b\n  a --> [oops');
    expect(read.kind === 'draft' && read.skipped).toEqual(['a --> [oops']);
  });

  it('refuses another kind of diagram and an empty one', () => {
    expect(fromMermaid('sequenceDiagram\n  A->>B: hi').kind).toBe('error');
    expect(fromMermaid('').kind).toBe('error');
    expect(fromMermaid('flowchart TD\n  %% nothing').kind).toBe('error');
  });
});
