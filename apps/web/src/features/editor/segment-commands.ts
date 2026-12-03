import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { EditorView, type Command } from '@codemirror/view';
import { THEMES } from '@gamebook/core';

import { toggleMark, type InlineMark } from './markdown-marks';
import { dividerLine, isDivider } from './segment-doc';
import { dividerAbove } from './segment-notes';
import { withThemes } from './segment-widgets';

/** The first segment keeps its divider, so its theme can be set like any other's. */
export const keepFirstDivider = EditorState.transactionFilter.of((transaction) => {
  if (!transaction.docChanged || isDivider(transaction.newDoc.line(1).text)) {
    return transaction;
  }

  return [
    transaction,
    { changes: { from: 0, insert: `${dividerLine(undefined)}\n` }, sequential: true },
  ];
});

/**
 * Backspace at the start of a segment, or on a divider's line, removes the divider: the segment
 * joins the one above. The first segment has no segment above to join.
 */
export const joinWithPrevious: Command = (view) => {
  const { state } = view;
  const selection = state.selection.main;
  if (!selection.empty) {
    return false;
  }

  const line = state.doc.lineAt(selection.head);
  if (selection.head !== line.from || line.number === 1) {
    return false;
  }

  if (isDivider(line.text)) {
    view.dispatch({ changes: { from: line.from - 1, to: line.to } });
    return true;
  }

  const previous = state.doc.line(line.number - 1);
  if (!isDivider(previous.text)) {
    return false;
  }

  if (previous.number > 1) {
    view.dispatch({ changes: { from: previous.from, to: line.from } });
  }

  return true;
};

/** Delete at the end of a segment removes the next divider: the segment under joins this one. */
export const joinWithNext: Command = (view) => {
  const { state } = view;
  const selection = state.selection.main;
  if (!selection.empty) {
    return false;
  }

  const line = state.doc.lineAt(selection.head);
  if (selection.head !== line.to || line.number === state.doc.lines) {
    return false;
  }

  const next = state.doc.line(line.number + 1);
  if (!isDivider(next.text)) {
    return false;
  }

  view.dispatch({ changes: { from: line.to, to: next.to } });
  return true;
};

/** Enter on a divider's line opens a line under it instead of cutting the divider in two. */
export const leaveDivider: Command = (view) => {
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  if (!isDivider(line.text)) {
    return false;
  }

  view.dispatch({
    changes: { from: line.to, insert: '\n' },
    selection: { anchor: line.to + 1 },
    scrollIntoView: true,
  });
  return true;
};

/** ⌘B and ⌘I: bold or italic around the selection, or taken away where it is already. */
export const toggling =
  (mark: InlineMark): Command =>
  (view) => {
    if (view.state.readOnly) {
      return false;
    }

    view.dispatch(
      view.state.update(toggleMark(view.state, mark), {
        scrollIntoView: true,
        userEvent: 'input',
      }),
    );
    return true;
  };

/** A slash command: `/` and its name at the start of a line. */
const SLASH = /^\/[\p{L}\p{N} ]*$/u;

/** Replaces the typed command, from the start of its line to the cursor. */
const command = (
  label: string,
  detail: string,
  run: (view: EditorView, from: number, to: number) => void,
): Completion => ({
  label,
  detail,
  apply: (view, _completion, from, to) => {
    run(view, from - 1, to);
  },
});

const SLASH_COMMANDS: readonly Completion[] = [
  command('segment', 'Nový segment', (view, from, to) => {
    const divider = `${dividerLine(undefined)}\n`;
    view.dispatch({
      changes: { from, to, insert: divider },
      selection: { anchor: from + divider.length },
    });
  }),
  ...THEMES.map((theme) => {
    return command(`téma ${theme}`, 'Téma segmentu', (view, from, to) => {
      const divider = dividerAbove(view.state.doc, view.state.doc.lineAt(from).number);
      view.dispatch({
        changes: [
          ...(divider === undefined
            ? []
            : [{ from: divider.from, to: divider.to, insert: dividerLine(theme) }]),
          { from, to },
        ],
      });
    });
  }),
];

/** The commands without the themes, for an editor that does not show them. */
const PLAIN_SLASH_COMMANDS = SLASH_COMMANDS.filter((completion) => {
  return completion.detail !== 'Téma segmentu';
});

/** Offers the slash commands while a line holds only `/` and what follows it. */
export const slashCommands = (context: CompletionContext): CompletionResult | null => {
  const line = context.state.doc.lineAt(context.pos);
  const typed = context.state.sliceDoc(line.from, context.pos);
  if (!SLASH.test(typed)) {
    return null;
  }

  const options = context.state.facet(withThemes) ? SLASH_COMMANDS : PLAIN_SLASH_COMMANDS;
  return { from: line.from + 1, options: [...options], validFor: /^[\p{L}\p{N} ]*$/u };
};
