import { autocompletion, closeCompletion, completionStatus } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { syntaxHighlighting } from '@codemirror/language';
import { EditorState, Prec, type Extension, Text, Transaction } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import * as React from 'react';

import { cn } from '@/lib/utils';

import type { DraftSegment } from './draft';
import {
  joinWithNext,
  joinWithPrevious,
  keepFirstDivider,
  leaveDivider,
  slashCommands,
  toggling,
} from './segment-commands';
import { segmentsToDoc } from './segment-doc';
import { LOOK } from './segment-look';
import {
  notesInHistory,
  notesOfSegments,
  segmentNotes,
  segmentsOf,
  setNotes,
} from './segment-notes';
import { MARKDOWN_LOOK, livePreviewPlugin } from './segment-preview';
import {
  firstDividerOutside,
  focused,
  segmentLines,
  setFocused,
  withThemes,
} from './segment-widgets';

const extensions = (
  onSegments: (segments: readonly DraftSegment[]) => void,
  initial: readonly DraftSegment[],
  themes: boolean,
  firstOutside: boolean,
): Extension => [
  withThemes.of(themes),
  firstDividerOutside.of(firstOutside),
  focused,
  // The notes of the segments the editor starts with, by their dividers.
  segmentNotes.init((state) => notesOfSegments(state.doc, initial)),
  notesInHistory,
  segmentLines,
  keepFirstDivider,
  EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing)),
  history(),
  Prec.high(
    keymap.of([
      { key: 'Backspace', run: joinWithPrevious },
      { key: 'Delete', run: joinWithNext },
      { key: 'Enter', run: leaveDivider },
      { key: 'Mod-b', run: toggling('**') },
      // Over CodeMirror's own ⌘I, which selects the syntax around the cursor.
      { key: 'Mod-i', run: toggling('*') },
    ]),
  ),
  keymap.of([
    // ⌘[ and ⌘] go back and forth along the nodes opened, not indent the line.
    ...defaultKeymap.filter((binding) => {
      return binding.key !== 'Mod-[' && binding.key !== 'Mod-]';
    }),
    ...historyKeymap,
  ]),
  // A `---` line under text would read as a heading underline, and alone as a rule; here it
  // divides segments.
  markdown({ extensions: [{ remove: ['SetextHeading', 'HorizontalRule'] }] }),
  syntaxHighlighting(MARKDOWN_LOOK),
  livePreviewPlugin,
  autocompletion({ override: [slashCommands], icons: false }),
  EditorView.lineWrapping,
  LOOK,
  EditorView.updateListener.of((update) => {
    if (
      update.docChanged ||
      update.startState.field(segmentNotes) !== update.state.field(segmentNotes)
    ) {
      onSegments(segmentsOf(update.state));
    }
  }),
];

/** Room between the letters of small text, as `text-2xs` and `text-xs` have it; none above. */
const trackingOf = (fontSize: number) => {
  if (fontSize <= 11) {
    return '0.04em';
  }

  return fontSize <= 12 ? '0.025em' : undefined;
};

export interface SegmentEditorProps {
  readonly value: readonly DraftSegment[];
  readonly onChange?: (segments: readonly DraftSegment[]) => void;
  readonly autoFocus?: boolean;
  /** Only shown, not written in. */
  readonly readOnly?: boolean;
  /** Of the text, in pixels. */
  readonly fontSize?: number;
  /** Off, the dividers are plain rules without the themes, which cannot be set here then. */
  readonly themes?: boolean;
  /**
   * The first segment's theme is set outside, on a line of the page above the editor; the first
   * divider is not drawn, and the text begins at the top.
   */
  readonly firstThemeOutside?: boolean;
  /** Replaces the default minimum height. */
  readonly className?: string;
}

/**
 * The segments of a node written as one text in a monospace font, like blocks in Notion: a `---`
 * line divides two segments and turns into a divider with the theme, `/` at the start of a line
 * offers commands. A segment's note is written in a popover of its divider. Markdown shows as the
 * players see it, its marks only where the cursor is.
 */
export const SegmentEditor = ({
  value,
  onChange,
  autoFocus,
  readOnly = false,
  fontSize = 14,
  themes = true,
  firstThemeOutside = false,
  className,
}: SegmentEditorProps) => {
  const host = React.useRef<HTMLDivElement>(null);
  /**
   * The segments the editor is built from: the ones it starts with, then the latest, so an editor
   * built anew, as its themes are turned off, does not bring back the text it was opened with.
   */
  const initial = React.useRef(value);
  /** Whether the editor takes the focus as it is built: asked for at first, kept when built anew. */
  const focusFirst = React.useRef(autoFocus === true);
  const view = React.useRef<EditorView | null>(null);
  /** The segments the editor holds, so an echo of its own change does not reset it. */
  const known = React.useRef(JSON.stringify(value));
  const change = React.useRef(onChange);

  React.useEffect(() => {
    change.current = onChange;
  }, [onChange]);

  React.useEffect(() => {
    initial.current = value;
  }, [value]);

  React.useEffect(() => {
    const text = segmentsToDoc(initial.current);
    known.current = JSON.stringify(initial.current);
    const created = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: text,
        // The cursor starts in the text, under the first divider.
        selection: { anchor: text.indexOf('\n') + 1 },
        extensions: [
          extensions(
            (segments) => {
              const json = JSON.stringify(segments);
              if (json === known.current) {
                return;
              }

              known.current = json;
              change.current?.(segments);
            },
            initial.current,
            themes,
            firstThemeOutside,
          ),
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ],
      }),
    });
    view.current = created;
    if (focusFirst.current) {
      focusFirst.current = false;
      created.focus();
    }

    // Esc in the open commands closes them, and goes no further: a dialog around would take it at
    // the document first and close as well.
    const closeCommands = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && completionStatus(created.state) !== null) {
        event.stopPropagation();
        event.preventDefault();
        closeCompletion(created);
      }
    };

    window.addEventListener('keydown', closeCommands, { capture: true });
    return () => {
      window.removeEventListener('keydown', closeCommands, { capture: true });
      // An editor built anew, as React does twice in development, has the focus this one had.
      focusFirst.current = created.hasFocus;
      created.destroy();
      view.current = null;
    };
  }, [readOnly, themes, firstThemeOutside]);

  React.useEffect(() => {
    const current = view.current;
    const json = JSON.stringify(value);
    if (current === null || json === known.current) {
      return;
    }

    // Changed from outside, as by an undo of the page: the text where it differs, the notes anew.
    known.current = json;
    const next = segmentsToDoc(value);
    if (next === current.state.doc.toString()) {
      current.dispatch({
        effects: setNotes.of(notesOfSegments(current.state.doc, value)),
        annotations: Transaction.addToHistory.of(false),
      });
      return;
    }

    // Only what differs, and out of the editor's own history: an undo here takes back what was
    // written here, not what came from outside.
    const before = current.state.doc.toString();
    let start = 0;
    while (start < before.length && start < next.length && before[start] === next[start]) {
      start += 1;
    }

    let end = 0;
    while (
      end < before.length - start &&
      end < next.length - start &&
      before[before.length - 1 - end] === next[next.length - 1 - end]
    ) {
      end += 1;
    }

    current.dispatch({
      changes: {
        from: start,
        to: before.length - end,
        insert: next.slice(start, next.length - end),
      },
      effects: setNotes.of(notesOfSegments(Text.of(next.split('\n')), value)),
      annotations: Transaction.addToHistory.of(false),
    });
  }, [value]);

  return (
    <div
      ref={host}
      className={cn('flex flex-col', className ?? 'min-h-24')}
      style={{ fontSize, letterSpacing: trackingOf(fontSize) }}
    />
  );
};
