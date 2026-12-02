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

  it('keeps a Mermaid word as an id apart from the same word with `_` after it', () => {
    const node = (id: string) => ({ id, summary: id, segments: [{ text: '' }], choices: [] });
    const draft: Draft = {
      version: 1,
      starts: ['a'],
      nodes: [
        {
          ...node('a'),
          choices: [
            { label: 'k', to: 'end' },
            { label: 'l', to: 'end_' },
            { label: 'm', to: 'end__' },
          ],
        },
        node('end'),
        node('end_'),
        node('end__'),
      ],
    };
    expect(linksOf(draftOf(toMermaid(draft)))).toEqual(linksOf(draft));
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
    expect(read.nodes.map((node) => node.note)).toEqual([
      undefined,
      undefined,
      undefined,
      'Kapitola: kapitola',
    ]);
  });

  it('keeps chapters, dotted arrows as choices and all lines of a label as the summary', () => {
    const read = draftOf(
      [
        'flowchart TB',
        '  subgraph S1["Matutinum → Prima"]',
        '    A["Probuzení: prázdný dormitář,<br/>dohořívající lampa"]:::fix',
        '    A --> B["Kostel"]:::fix',
        '  end',
        '  subgraph PR["Pravda"]',
        '    T1["Sebevražda"]',
        '  end',
        '  B -.-> PR',
        '  A -. "zaspal schválně" .-> B',
      ].join('\n'),
    );
    expect(read.nodes).toEqual([
      {
        id: 'probuzeni_prazdny',
        summary: 'Probuzení: prázdný dormitář,\ndohořívající lampa',
        note: 'Kapitola: Matutinum → Prima',
        segments: [{ text: '' }],
        choices: [
          { label: '', to: 'kostel' },
          { label: 'zaspal schválně', to: 'kostel' },
        ],
      },
      {
        id: 'kostel',
        summary: 'Kostel',
        note: 'Kapitola: Matutinum → Prima\nŠipka ke skupině „Pravda“',
        segments: [{ text: '' }],
        choices: [],
      },
      {
        id: 'sebevrazda',
        summary: 'Sebevražda',
        note: 'Kapitola: Pravda',
        segments: [{ text: '' }],
        choices: [],
      },
    ]);
  });

  it('keeps no-break spaces, indents and inline code through the full diagram', () => {
    const draft: Draft = {
      version: 1,
      starts: ['a'],
      nodes: [
        {
          id: 'a',
          summary: 'Jde k\u00A0lesu',
          note: 'Pozor v\u00A0noci',
          segments: [{ text: '- seznam\n  - vnořená\n\tse záložkou' }, { text: '`jen kód`' }],
          choices: [{ label: 'A\u00A0dál', to: 'a_end' }],
        },
        { id: 'a_end', summary: 'Konec', segments: [{ text: '' }], choices: [] },
      ],
    };
    expect(draftOf(toMermaid(draft, 'full'))).toEqual(draft);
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

  it('keeps a summary of several lines through both diagrams', () => {
    const draft: Draft = {
      version: 1,
      starts: ['pekarna'],
      nodes: [
        {
          id: 'pekarna',
          summary: 'Pekárna\nVoní to',
          segments: [{ text: 'Pekařka čeká.' }],
          choices: [],
        },
      ],
    };
    expect(draftOf(toMermaid(draft, 'full'))).toEqual(draft);
    expect(draftOf(toMermaid(draft)).nodes[0]!.summary).toBe('Pekárna\nVoní to');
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

  it('reads back a summary the same as the id', () => {
    const draft: Draft = {
      version: 1,
      starts: ['konec'],
      nodes: [
        { id: 'konec', summary: 'konec', segments: [{ text: '' }], choices: [] },
        { id: 'bez', summary: '', segments: [{ text: '' }], choices: [] },
      ],
    };
    expect(draftOf(toMermaid(draft))).toEqual(draft);
    expect(draftOf(toMermaid(draft, 'full'))).toEqual(draft);
  });

  it('reads the diagram out of an answer in Markdown', () => {
    const read = draftOf(
      ['Here is the diagram:', '```mermaid', 'flowchart TD', '  a --> b', '```', 'Hotovo'].join(
        '\n',
      ),
    );
    expect(read.nodes.map((node) => node.id)).toEqual(['a', 'b']);
  });

  it('keeps a semicolon in the text on an arrow', () => {
    expect(linksOf(draftOf('flowchart TD\n  a -->|Ano; jdu| b'))).toEqual([
      ['a', '', ['Ano; jdu→b']],
      ['b', '', []],
    ]);
  });

  it('reads an arrow ending in a circle or a cross as one with no text', () => {
    expect(linksOf(draftOf('flowchart TD\n  a --o b --> c\n  c --x a'))).toEqual([
      ['a', '', ['→b']],
      ['b', '', ['→c']],
      ['c', '', ['→a']],
    ]);
  });

  it('says which lines it could not read when it found no node', () => {
    const read = fromMermaid('flowchart TD\n  a@{ shape: rect } --> [x');
    expect(read.kind === 'error' && read.skipped).toEqual(['a@{ shape: rect } --> [x']);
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
    const read = draftOf('flowchart TD\n  a --> end_');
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
