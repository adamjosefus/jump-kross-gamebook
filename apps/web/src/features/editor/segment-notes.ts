import { invertedEffects } from '@codemirror/commands';
import { EditorState, MapMode, StateEffect, StateField, Text } from '@codemirror/state';

import type { DraftSegment } from './draft';
import { docToSegments, isDivider } from './segment-doc';

/** A segment's note, kept by the start of its divider's line; the note is no part of the text. */
interface SegmentNote {
  readonly at: number;
  readonly text: string;
}

/** All the notes anew, as the segments given from outside have them. */
export const setNotes = StateEffect.define<readonly SegmentNote[]>();

/** The note of the segment whose divider starts `at`, written in its popover; empty removes it. */
export const writeNote = StateEffect.define<SegmentNote>();

/** The divider of the segment the line `number` is in. */
export const dividerAbove = (doc: Text, number: number) => {
  for (let current = number; current >= 1; current -= 1) {
    const line = doc.line(current);
    if (isDivider(line.text)) {
      return line;
    }
  }

  return undefined;
};

/** Notes at the same divider joined into one, as when two segments join. */
const joined = (notes: readonly SegmentNote[]): readonly SegmentNote[] => {
  const byDivider = new Map<number, string>();
  for (const note of notes) {
    const before = byDivider.get(note.at);
    byDivider.set(note.at, before === undefined ? note.text : `${before}\n${note.text}`);
  }

  return [...byDivider].map(([at, text]) => ({ at, text }));
};

/**
 * The segments' notes, which move with their dividers as the text around changes. A divider's line
 * changed into no divider keeps its note, to take it back when it divides again, as when a `=` is
 * typed over; only a divider's line taken away hands its note to the segment above, as its text
 * goes there too.
 */
export const segmentNotes = StateField.define<readonly SegmentNote[]>({
  create: () => [],
  update: (notes, transaction) => {
    let next = notes;
    if (transaction.docChanged) {
      const doc = transaction.newDoc;
      next = joined(
        notes.flatMap((note) => {
          // Gone with the divider's first character: the divider is taken away, not typed over.
          const kept = transaction.changes.mapPos(note.at, 1, MapMode.TrackAfter);
          if (kept !== null) {
            return [{ at: doc.lineAt(kept).from, text: note.text }];
          }

          const at = transaction.changes.mapPos(note.at, -1);
          const divider = dividerAbove(doc, doc.lineAt(at).number);
          return divider === undefined ? [] : [{ at: divider.from, text: note.text }];
        }),
      );
    }

    for (const effect of transaction.effects) {
      if (effect.is(setNotes)) {
        next = effect.value;
      }

      if (effect.is(writeNote)) {
        const others = next.filter((note) => {
          return note.at !== effect.value.at;
        });
        next = effect.value.text.trim() === '' ? others : [...others, effect.value];
      }
    }

    return next;
  },
});

/**
 * Undo and redo take the notes back as they were, as they do the text: the notes are no part of
 * the text, so the history keeps them as an effect.
 */
export const notesInHistory = invertedEffects.of((transaction) => {
  const before = transaction.startState.field(segmentNotes);
  return before === transaction.state.field(segmentNotes) ? [] : [setNotes.of(before)];
});

/** The note of the segment whose divider starts `at`. */
export const noteAt = (state: EditorState, at: number) =>
  state.field(segmentNotes).find((note) => {
    return note.at === at;
  })?.text;

/** The starts of the dividers' lines, in the order of the segments. */
const dividerStarts = (doc: Text): readonly number[] => {
  const starts: number[] = [];
  for (let number = 1; number <= doc.lines; number += 1) {
    const line = doc.line(number);
    if (isDivider(line.text)) {
      starts.push(line.from);
    }
  }

  return starts;
};

/** The notes of these segments, by the dividers of their text. */
export const notesOfSegments = (
  doc: Text,
  segments: readonly DraftSegment[],
): readonly SegmentNote[] =>
  dividerStarts(doc).flatMap((at, index) => {
    const text = segments[index]?.note;
    return text === undefined ? [] : [{ at, text }];
  });

/** The segments the editor holds: its text, and the notes by their dividers. */
export const segmentsOf = (state: EditorState): readonly DraftSegment[] =>
  docToSegments(
    state.doc.toString(),
    dividerStarts(state.doc).map((at) => {
      return noteAt(state, at);
    }),
  );
