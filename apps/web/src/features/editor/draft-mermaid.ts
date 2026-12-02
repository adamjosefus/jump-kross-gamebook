import {
  draftNodeId,
  FALLBACK_ID,
  MERMAID_START,
  isMermaidWord,
  NEXT_LABEL,
  type Draft,
  type DraftChoice,
  type DraftNode,
  type DraftSegment,
} from './draft';

/**
 * A Mermaid flowchart read back into a draft: the counterpart of `toMermaid`, which also takes
 * flowcharts written by hand or by an LLM. Nodes become nodes, arrows choices, and the texts on
 * the arrows the choices' texts, dotted arrows too, so that no node is left on its own. What a
 * draft has no place for goes into the nodes' notes, for the author: the subgraph a node is in, as
 * its chapter, and the arrows into a subgraph, which lead to no node. Styles and classes are left
 * out.
 */

/** What reading a diagram gave: a draft with the lines it could not read, or why there is none. */
export type MermaidImport =
  | {
      readonly kind: 'draft';
      readonly draft: Draft;
      /** Lines that are neither a node nor an arrow nor a part of a diagram left out, as written. */
      readonly skipped: readonly string[];
    }
  | {
      readonly kind: 'error';
      readonly message: string;
      /** The lines it could not read, when they may be why. */
      readonly skipped?: readonly string[];
    };

/** A node as a statement names it, with its label when the statement gives one. */
interface NodeRef {
  readonly id: string;
  readonly label?: string;
}

/** An arrow of a statement, with the text on it as written. */
interface Link {
  readonly from: string;
  readonly to: string;
  readonly label: string;
}

/** What one line of a diagram says. */
interface Statement {
  readonly nodes: readonly NodeRef[];
  readonly links: readonly Link[];
}

/** The openings of a node's shape, the longest first, each with the ways it may close. */
const SHAPES: readonly (readonly [string, readonly string[]])[] = [
  ['(((', [')))']],
  ['([', ['])']],
  ['[[', [']]']],
  ['[(', [')]']],
  ['((', ['))']],
  ['{{', ['}}']],
  ['[/', ['/]', '\\]']],
  ['[\\', ['\\]', '/]']],
  ['[', [']']],
  ['(', [')']],
  ['{', ['}']],
  ['>', [']']],
];

/** A node's id: letters, digits and `_`; a `-` would be the start of an arrow. */
const NODE_ID = /^[\p{L}\p{N}_]+/u;

/**
 * An arrow with its text in the middle, as `-- text -->`, `== text ==>` or `-. text .->`, with
 * spaces around the text or without, as `--text-->`; `--o B` and `--x B` are arrows with a circle
 * or a cross at their end, with no text.
 */
const TEXT_LINK = /^<?(--|==|-\.)(?![->.=]|[ox]\s)\s*(.+?)\s*(?:-{2,}|={2,}|\.+-+)[>ox]?/;

/**
 * An arrow, with its text in `|…|` after it when it has one: `-->`, `---`, `==>`, `-.->`, or `~~~`,
 * which only places nodes and is no arrow to follow.
 */
const PLAIN_LINK = /^<?(-{2,}[>ox]?|={2,}[>ox]?|-\.+-[>ox]?|~~~)(?:\s*\|([^|]*)\|)?/;

/** Lines of a diagram a draft has no place for. */
const LEFT_OUT =
  /^(?:subgraph\b|end$|direction\s|style\s|classDef\s|class\s|click\s|linkStyle\s|accTitle\s*:|accDescr\b)/;

/** The first line of a flowchart, with the way it goes. */
const HEADER = /^(?:flowchart|graph)\b/;

/** Reads one statement: nodes, each group joined by `&`, between arrows. Undefined when unread. */
const parseStatement = (text: string): Statement | undefined => {
  let at = 0;
  const skipSpaces = () => {
    while (at < text.length && /\s/.test(text[at]!)) {
      at += 1;
    }
  };

  /** The label in a shape's brackets, in quotes or not, up to one of `closes`. */
  const shapeLabel = (closes: readonly string[]): string | undefined => {
    skipSpaces();
    if (text[at] === '"') {
      const end = text.indexOf('"', at + 1);
      if (end < 0) {
        return undefined;
      }

      const label = text.slice(at + 1, end);
      at = end + 1;
      skipSpaces();
      const close = closes.find((candidate) => {
        return text.startsWith(candidate, at);
      });
      if (close === undefined) {
        return undefined;
      }

      at += close.length;
      return label;
    }

    const ends = closes
      .map((close) => {
        return [text.indexOf(close, at), close] as const;
      })
      .filter(([index]) => {
        return index >= 0;
      })
      .toSorted((first, second) => first[0] - second[0]);
    const first = ends[0];
    if (first === undefined) {
      return undefined;
    }

    const label = text.slice(at, first[0]).trim();
    at = first[0] + first[1].length;
    return label;
  };

  const nodeRef = (): NodeRef | undefined => {
    skipSpaces();
    const id = NODE_ID.exec(text.slice(at))?.[0];
    if (id === undefined) {
      return undefined;
    }

    at += id.length;
    const shape = SHAPES.find(([open]) => {
      return text.startsWith(open, at);
    });
    let label: string | undefined;
    if (shape !== undefined) {
      at += shape[0].length;
      label = shapeLabel(shape[1]);
      if (label === undefined) {
        return undefined;
      }
    }

    // A class given in the statement, as `a:::warning`.
    const style = /^:::[\w-]+/.exec(text.slice(at))?.[0];
    if (style !== undefined) {
      at += style.length;
    }

    return label === undefined ? { id } : { id, label };
  };

  const group = (): readonly NodeRef[] | undefined => {
    const refs: NodeRef[] = [];
    for (;;) {
      const ref = nodeRef();
      if (ref === undefined) {
        return undefined;
      }

      refs.push(ref);
      skipSpaces();
      if (text[at] !== '&') {
        return refs;
      }

      at += 1;
    }
  };

  /** The text on the next arrow; `hidden` for `~~~`. */
  const link = (): { readonly label: string; readonly hidden: boolean } | undefined => {
    skipSpaces();
    const rest = text.slice(at);
    const withText = TEXT_LINK.exec(rest);
    if (withText !== null) {
      at += withText[0].length;
      return { label: withText[2]!, hidden: false };
    }

    const plain = PLAIN_LINK.exec(rest);
    if (plain === null) {
      return undefined;
    }

    at += plain[0].length;
    return { label: plain[2] ?? '', hidden: plain[1] === '~~~' };
  };

  const first = group();
  if (first === undefined) {
    return undefined;
  }

  const nodes = [...first];
  const links: Link[] = [];
  let from = first;
  for (;;) {
    skipSpaces();
    if (at >= text.length) {
      return { nodes, links };
    }

    const arrow = link();
    if (arrow === undefined) {
      return undefined;
    }

    const to = group();
    if (to === undefined) {
      return undefined;
    }

    nodes.push(...to);
    // An arrow that only places nodes gives their nodes, but no choice.
    for (const source of arrow.hidden ? [] : from) {
      for (const target of to) {
        links.push({ from: source.id, to: target.id, label: arrow.label });
      }
    }

    from = to;
  }
};

/** Mermaid's entities, as `#quot;` or `#35;`, back as their characters. */
const ENTITIES: Readonly<Record<string, string>> = {
  quot: '"',
  lt: '<',
  gt: '>',
  amp: '&',
  nbsp: '\u00A0',
};

/** The highest code point there is; a larger number is no character and stays as written. */
const MAX_CODE_POINT = 0x10ffff;

const decode = (text: string) =>
  text.replaceAll(/#(\w+);/g, (whole, name: string) => {
    if (!/^[0-9]+$/.test(name)) {
      return ENTITIES[name] ?? whole;
    }

    const code = Number(name);
    return code <= MAX_CODE_POINT ? String.fromCodePoint(code) : whole;
  });

const LINE_BREAK = /<br\s*\/?>/gi;
const PARAGRAPH_BREAK = /(?:<br\s*\/?>\s*){2}/i;
const TAG = /<\/?[a-z][^>]*>/gi;

/**
 * A label's text as written: line breaks as new lines, without its tags and entities. Each line
 * is trimmed before its entities are read, so an indent written as `#32;` and a no-break space
 * stay; a line of nothing but spaces is empty.
 */
const plain = (label: string) =>
  label
    .replaceAll(LINE_BREAK, '\n')
    .replaceAll(TAG, '')
    .split('\n')
    .map((line) => {
      const text = decode(line.replaceAll(/^[ \t\r]+|[ \t\r]+$/g, ''));
      return text.trim() === '' ? '' : text;
    })
    .join('\n')
    .replaceAll(/^\n+|\n+$/g, '');

/** A label in Mermaid's markdown, in backticks inside its quotes, without them. */
const unmarked = (label: string) => /^`([^]*)`$/.exec(label.trim())?.[1] ?? label;

/** A text on one line, for a choice; a no-break space stays. */
const oneLine = (text: string) => text.replaceAll(/[ \t\r\n]+/g, ' ').replaceAll(/^ | $/g, '');

/** A summary: its lines, each on one line, without the empty ones. */
const summaryOf = (text: string) =>
  text
    .split('\n')
    .map(oneLine)
    .filter((line) => {
      return line !== '';
    })
    .join('\n');

/**
 * A node's fields from its label. The label `toMermaid` writes with the full detail is read back
 * whole: the summary in bold, the note in italics, then the segments, each a paragraph. Any other
 * label is the summary, with all its lines; a node with no label, as `toMermaid` writes one without a
 * summary, has none.
 */
const fieldsOf = (label: string | undefined): Pick<DraftNode, 'summary' | 'note' | 'segments'> => {
  const empty: readonly DraftSegment[] = [{ text: '' }];
  if (label === undefined) {
    return { summary: '', segments: empty };
  }

  // Any other label, on several lines too, as a hand-written diagram has, is the summary whole,
  // with its lines; the node's text is left for the author.
  const full = /^\s*<b>([^]*?)<\/b>([^]*)$/i.exec(label);
  if (full === null) {
    return { summary: summaryOf(plain(unmarked(label))), segments: empty };
  }

  const summary = summaryOf(plain(full[1]!));
  // The note in italics first, taken whole: a paragraph break inside it is no segment's.
  const italic = /^(?:\s*<br\s*\/?>)*\s*<i>([^]*?)<\/i>([^]*)$/i.exec(full[2]!);
  const note = italic === null ? undefined : plain(italic[1]!);
  const texts = (italic === null ? full[2]! : italic[2]!)
    .split(PARAGRAPH_BREAK)
    .map((part) => part.trim())
    .filter((part) => {
      return part !== '';
    })
    .map((part) => plain(part));
  return {
    summary,
    ...(note === undefined || note === '' ? {} : { note }),
    segments: texts.length === 0 ? empty : texts.map((text) => ({ text })),
  };
};

/**
 * A node's id as the draft had it: a word Mermaid keeps for itself, with or without `_` after it,
 * without the one `_` `toMermaid` added.
 */
const unescapeId = (id: string) => (id.endsWith('_') && isMermaidWord(id) ? id.slice(0, -1) : id);

/** An id in the draft's own form: lowercase letters without diacritics, digits and `_`. */
const DRAFT_ID = /^[a-z0-9_]+$/;

/**
 * The draft's id for each node of the diagram. An id in the draft's form stays, as from
 * `toMermaid`; a bare number gets `uzel_` (`FALLBACK_ID`) before it, as `draftNodeId` does; any
 * other id, as `A` or `Pekárna` written by hand, is derived from the node's summary as the editor
 * derives it. An id taken by another node gets a number after it.
 */
const draftIds = (
  nodes: readonly { readonly id: string; readonly summary: string }[],
): ReadonlyMap<string, string> => {
  const taken = new Set<string>();
  const result = new Map<string, string>();
  for (const { id, summary } of nodes) {
    const unescaped = unescapeId(id);
    const base = /^[0-9]+$/.test(unescaped)
      ? `${FALLBACK_ID}_${unescaped}`
      : DRAFT_ID.test(unescaped)
        ? unescaped
        : draftNodeId(summary === '' ? unescaped : summary);
    let named = base;
    for (let number = 2; taken.has(named); number += 1) {
      named = `${base}_${number}`;
    }

    taken.add(named);
    result.set(id, named);
  }

  return result;
};

/**
 * A line split into its statements at `;`, without its `%%` comment; neither counts inside quotes,
 * a node's brackets or an arrow's `|…|`.
 */
const statementsOf = (line: string): readonly string[] => {
  const statements: string[] = [];
  let quoted = false;
  /** Inside an arrow's text, as `-->|Ano; jdu|`. */
  let piped = false;
  let depth = 0;
  let from = 0;
  for (let at = 0; at < line.length; at += 1) {
    const char = line[at]!;
    if (char === '"') {
      quoted = !quoted;
    } else if (quoted) {
      continue;
    } else if (depth === 0 && char === '|') {
      piped = !piped;
    } else if (piped) {
      continue;
    } else if (char === '[' || char === '(' || char === '{') {
      depth += 1;
    } else if (char === ']' || char === ')' || char === '}') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && char === '%' && line[at + 1] === '%') {
      statements.push(line.slice(from, at));
      from = line.length;
      break;
    } else if (depth === 0 && char === ';') {
      statements.push(line.slice(from, at));
      from = at + 1;
    }
  }

  statements.push(line.slice(from));
  return statements
    .map((statement) => statement.trim())
    .filter((statement) => {
      return statement !== '';
    });
};

/**
 * The lines of the diagram in a text from Markdown, as an LLM answers: those inside the first
 * ```mermaid block, or the first block of any kind; the words around it are no diagram. A text
 * with no block is the diagram whole.
 */
const fenced = (lines: readonly string[]): readonly string[] => {
  const mermaid = lines.findIndex((line) => {
    return /^```\s*mermaid\b/i.test(line);
  });
  const start =
    mermaid >= 0
      ? mermaid
      : lines.findIndex((line) => {
          return line.startsWith('```');
        });
  if (start < 0) {
    return lines;
  }

  const end = lines.findIndex((line, index) => {
    return index > start && line.startsWith('```');
  });
  return lines.slice(start + 1, end < 0 ? undefined : end);
};

/**
 * The statements of a diagram's text, without its comments, front matter, Markdown fence and the
 * `;` between them.
 */
const linesOf = (text: string): readonly string[] => {
  const lines = fenced(text.split(/\r?\n/).map((line) => line.trim()));
  // Front matter, as `---` / `title: …` / `---`, before the diagram.
  const start = lines.findIndex((line) => {
    return line !== '' && !line.startsWith('```');
  });
  let from = 0;
  if (start >= 0 && lines[start] === '---') {
    const end = lines.indexOf('---', start + 1);
    from = end < 0 ? lines.length : end + 1;
  }

  return lines.slice(from).flatMap((line) => {
    // The fence of a diagram pasted from Markdown, as an LLM writes it.
    if (line.startsWith('```')) {
      return [];
    }

    // A directive, as `%%{init: …}%%`, is a comment too.
    return line.startsWith('%%') ? [] : statementsOf(line);
  });
};

/** A subgraph: its id and its title, as `subgraph les ["Les"]` or `subgraph Les u řeky`. */
const subgraphOf = (line: string): { readonly id: string; readonly title: string } | undefined => {
  const rest = /^subgraph\s+(.+)$/.exec(line)?.[1]?.trim();
  if (rest === undefined) {
    return undefined;
  }

  const titled = /^([\p{L}\p{N}_]+)\s*\[\s*"?([^]*?)"?\s*\]$/u.exec(rest);
  if (titled !== null) {
    return { id: titled[1]!, title: plain(titled[2]!) };
  }

  // Without brackets the text is both its id and its title.
  return { id: rest, title: plain(rest.replace(/^"([^]*)"$/, '$1')) };
};

/** Reads a Mermaid flowchart into a draft; any text gives a draft or a reason, never a throw. */
export const fromMermaid = (text: string): MermaidImport => {
  try {
    return readMermaid(text);
  } catch {
    // Kept from tearing the page down while the author types into the dialog.
    return { kind: 'error', message: 'Diagram se nepodařilo přečíst.' };
  }
};

const readMermaid = (text: string): MermaidImport => {
  const lines = linesOf(text);
  const header = lines[0];
  if (header === undefined) {
    return { kind: 'error', message: 'Text je prázdný.' };
  }

  if (!HEADER.test(header)) {
    return {
      kind: 'error',
      message: 'Editor umí jen vývojový diagram: první řádek má začínat „flowchart“ nebo „graph“.',
    };
  }

  /** The nodes in the order they first appear, with the label each was given last. */
  const labels = new Map<string, string | undefined>();
  const links: Link[] = [];
  const skipped: string[] = [];
  /** The subgraphs by their ids, with their titles; they are no nodes, the arrows to them no choices. */
  const subgraphs = new Map(
    lines.flatMap((line) => {
      const found = subgraphOf(line);
      return found === undefined ? [] : [[found.id, found.title] as const];
    }),
  );
  /** The title of the subgraph each node is in: where it got its label, or was first named. */
  const chapters = new Map<string, string>();
  /** The subgraphs the line is in, the innermost last. */
  const open: string[] = [];
  for (const line of lines.slice(1)) {
    const opened = subgraphOf(line);
    if (opened !== undefined) {
      open.push(opened.title);
      continue;
    }

    if (line === 'end') {
      open.pop();
      continue;
    }

    if (LEFT_OUT.test(line)) {
      continue;
    }

    const statement = parseStatement(line);
    if (statement === undefined) {
      skipped.push(line);
      continue;
    }

    for (const ref of statement.nodes) {
      if (subgraphs.has(ref.id)) {
        continue;
      }

      const chapter = open.at(-1);
      if (chapter !== undefined && (ref.label !== undefined || !chapters.has(ref.id))) {
        chapters.set(ref.id, chapter);
      }

      if (ref.label !== undefined || !labels.has(ref.id)) {
        labels.set(ref.id, ref.label ?? labels.get(ref.id));
      }
    }

    // Arrows from a subgraph are left out; one into it is kept for the note.
    links.push(
      ...statement.links.filter((link) => {
        return !subgraphs.has(link.from);
      }),
    );
  }

  labels.delete(MERMAID_START);
  if (labels.size === 0) {
    return { kind: 'error', message: 'V diagramu není žádný uzel.', skipped };
  }

  const fields = new Map(
    [...labels].map(([id, label]) => {
      return [id, fieldsOf(label)] as const;
    }),
  );
  const ids = draftIds(
    [...fields].map(([id, { summary }]) => {
      return { id, summary };
    }),
  );
  const idOf = (id: string) => ids.get(id) ?? id;
  const textOf = (link: Link) => oneLine(plain(unmarked(link.label.replace(/^"([^]*)"$/, '$1'))));
  const choicesOf = (id: string): readonly DraftChoice[] =>
    links.flatMap((link) => {
      // The draft has no arrow back into its own node, nor into the start; one into a subgraph
      // is for the note.
      if (
        link.from !== id ||
        link.to === id ||
        link.to === MERMAID_START ||
        subgraphs.has(link.to)
      ) {
        return [];
      }

      const label = textOf(link);
      return [{ label: label === NEXT_LABEL ? '' : label, to: idOf(link.to) }];
    });
  /** What the node's note says of the diagram: its chapter, its own note and its arrows into a subgraph. */
  const noteOf = (id: string, note: string | undefined): string | undefined => {
    const chapter = chapters.get(id);
    const hints = links.flatMap((link) => {
      const group = subgraphs.get(link.to);
      if (link.from !== id || group === undefined) {
        return [];
      }

      const label = textOf(link);
      return [`Šipka ke skupině „${group}“${label === '' ? '' : `: ${label}`}`];
    });
    const parts = [
      ...(chapter === undefined ? [] : [`Kapitola: ${chapter}`]),
      ...(note === undefined ? [] : [note]),
      ...hints,
    ];
    return parts.length === 0 ? undefined : parts.join('\n');
  };

  const nodes: readonly DraftNode[] = [...fields].map(([id, { note, ...nodeFields }]) => {
    const written = noteOf(id, note);
    return {
      id: idOf(id),
      ...nodeFields,
      ...(written === undefined ? {} : { note: written }),
      choices: choicesOf(id),
    };
  });

  // The start as `toMermaid` draws it, or else the first node no arrow leads into.
  const marked = links.flatMap((link) => {
    return link.from === MERMAID_START && labels.has(link.to) ? [idOf(link.to)] : [];
  });
  const entered = new Set(
    nodes.flatMap((node) => {
      return node.choices.map((choice) => choice.to);
    }),
  );
  const root = nodes.find((node) => {
    return !entered.has(node.id);
  });
  const starts = marked.length > 0 ? [...new Set(marked)] : [root?.id ?? nodes[0]!.id];
  return { kind: 'draft', draft: { version: 1, starts, nodes }, skipped };
};
