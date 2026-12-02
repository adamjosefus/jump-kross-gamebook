import { HighlightStyle, syntaxTree } from '@codemirror/language';
import type { Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  WidgetType,
  type ViewUpdate,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';

import { focused } from './segment-widgets';

/** A list item's dash, star or plus as the bullet the players see. */
class BulletWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override toDOM(): HTMLElement {
    const bullet = document.createElement('span');
    bullet.className = 'cm-bullet';
    bullet.textContent = '•';
    return bullet;
  }
}

const BULLET = Decoration.replace({ widget: new BulletWidget() });
const HIDDEN = Decoration.replace({});
const QUOTE_LINE = Decoration.line({ class: 'cm-quote' });
const INLINE_CODE = Decoration.mark({ class: 'cm-inline-code' });
/** The three sizes of headings the players see; a deeper one is as the third. */
const HEADING_LINES = [
  Decoration.line({ class: 'cm-h1' }),
  Decoration.line({ class: 'cm-h2' }),
  Decoration.line({ class: 'cm-h3' }),
] as const;

/**
 * Markdown as the players see it, like Notion or Obsidian's live preview: headings large, quotes
 * with a line beside them, bullets for dashes, and the marks hidden. A mark shows again where it
 * can be written: a heading's or a quote's on the cursor's line, the asterisks and backticks
 * around the text the cursor is in. Only what the player renders is shown so; the text stays
 * markdown.
 */
const livePreview = (view: EditorView): DecorationSet => {
  const { state } = view;
  const decorations: Range<Decoration>[] = [];
  // Away from the editor, or only read, every mark is hidden.
  const heads =
    state.field(focused) && !state.readOnly
      ? state.selection.ranges.map((range) => {
          return range.head;
        })
      : [];
  const onLine = (at: number) => {
    const line = state.doc.lineAt(at);
    return heads.some((head) => {
      return head >= line.from && head <= line.to;
    });
  };

  const within = (from: number, to: number) =>
    heads.some((head) => {
      return head >= from && head <= to;
    });
  /** A mark hidden together with the space after it, which only parts it from the text. */
  const hide = (from: number, to: number) => {
    const end = state.sliceDoc(to, to + 1) === ' ' ? to + 1 : to;
    decorations.push(HIDDEN.range(from, end));
  };

  const quoted = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const heading = /^ATXHeading(\d)$/.exec(node.name);
        if (heading !== null) {
          const level = Math.min(Number(heading[1]), HEADING_LINES.length) - 1;
          decorations.push(HEADING_LINES[level]!.range(state.doc.lineAt(node.from).from));
          return;
        }

        switch (node.name) {
          case 'HeaderMark':
          case 'QuoteMark': {
            if (!onLine(node.from)) {
              hide(node.from, node.to);
            }

            return;
          }

          case 'Blockquote': {
            for (let at = node.from; at <= node.to;) {
              const line = state.doc.lineAt(at);
              if (!quoted.has(line.from)) {
                quoted.add(line.from);
                decorations.push(QUOTE_LINE.range(line.from));
              }

              at = line.to + 1;
            }

            return;
          }

          case 'EmphasisMark': {
            const around = node.node.parent;
            if (around !== null && !within(around.from, around.to)) {
              decorations.push(HIDDEN.range(node.from, node.to));
            }

            return;
          }

          case 'InlineCode': {
            decorations.push(INLINE_CODE.range(node.from, node.to));
            if (!within(node.from, node.to)) {
              // The backticks at both ends, the code kept.
              node.node.getChildren('CodeMark').forEach((mark) => {
                decorations.push(HIDDEN.range(mark.from, mark.to));
              });
            }

            return;
          }

          case 'ListMark': {
            if (/^[-*+]$/.test(state.sliceDoc(node.from, node.to)) && !onLine(node.from)) {
              decorations.push(BULLET.range(node.from, node.to));
            }

            return;
          }

          default:
            return;
        }
      },
    });
  }

  return Decoration.set(decorations, true);
};

export const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = livePreview(view);
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.selectionSet ||
        update.startState.field(focused) !== update.state.field(focused) ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = livePreview(update.view);
      }
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
  },
);

/** Markdown's look; a mark shown where it is written is dimmed: `**bold**` with grey asterisks. */
export const MARKDOWN_LOOK = HighlightStyle.define([
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.heading, fontWeight: '700' },
  { tag: tags.link, textDecoration: 'underline' },
  { tag: tags.processingInstruction, color: 'var(--muted-foreground)', fontWeight: '400' },
]);
