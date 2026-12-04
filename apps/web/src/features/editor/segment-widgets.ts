import { EditorState, Facet, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { THEMES, type Theme } from '@gamebook/core';

import { dividerLine, dividerTheme, isDivider } from './segment-doc';
import { noteAt, segmentNotes, writeNote } from './segment-notes';

/**
 * Whether the segments' themes are shown and set here. Without them a divider is a plain rule, the
 * first one is not drawn at all, and `/` offers no themes; the themes stay as they were.
 */
export const withThemes = Facet.define<boolean, boolean>({
  combine: (values) => values.at(0) ?? true,
});

/**
 * Whether the first divider is left out: the first segment's theme is set outside the editor, on
 * a line of the page around it, and the text begins right at the top.
 */
export const firstDividerOutside = Facet.define<boolean, boolean>({
  combine: (values) => values.at(0) ?? false,
});

/** Marks the editor focused or not; the divider under the cursor shows its text only while it is. */
export const setFocused = StateEffect.define<boolean>();

export const focused = StateField.define<boolean>({
  create: () => false,
  update: (value, transaction) => {
    for (const effect of transaction.effects) {
      if (effect.is(setFocused)) {
        return effect.value;
      }
    }

    return value;
  },
});

/** The line where a divider sits, found from its widget's element at the time of the event. */
const lineOfWidget = (view: EditorView, dom: HTMLElement) =>
  view.state.doc.lineAt(view.posAtDOM(dom));

/** The note icon, Tabler's „note“, drawn into the divider's button. */
const NOTE_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 20l7 -7"/><path d="M13 20v-6a1 1 0 0 1 1 -1h6v-7a2 2 0 0 0 -2 -2h-12a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7"/></svg>';

/**
 * The line between two segments: a rule, then on the right a button with the note of the segment
 * under it, in a popover, and a picker of its theme. The default theme's picker and a segment's
 * missing note show only while the pointer is over the line, or they have the keyboard's focus:
 * a plain segment needs no word about them.
 */
class DividerWidget extends WidgetType {
  readonly theme: Theme | undefined;
  readonly note: string | undefined;

  constructor(theme: Theme | undefined, note: string | undefined) {
    super();
    this.theme = theme;
    this.note = note;
  }

  override eq(other: DividerWidget): boolean {
    return other.theme === this.theme && other.note === this.note;
  }

  /** A note written keeps the same element, so its popover stays open while it is written in. */
  override updateDOM(dom: HTMLElement): boolean {
    if (!dom.classList.contains('cm-divider-themed')) {
      return false;
    }

    dom.classList.toggle(
      'cm-divider-default',
      this.theme === undefined || this.theme === 'default',
    );
    dom.classList.toggle('cm-divider-noted', this.note !== undefined);
    const select = dom.querySelector('select');
    if (select !== null) {
      select.value = this.theme ?? 'default';
    }

    const button = dom.querySelector<HTMLButtonElement>('.cm-divider-note');
    if (button !== null) {
      button.title = this.note ?? 'Přidat poznámku k segmentu';
    }

    return true;
  }

  override toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('div');
    dom.className = 'cm-divider';
    if (!view.state.facet(withThemes)) {
      const rule = document.createElement('span');
      rule.className = 'cm-divider-rule';
      dom.append(rule);
      return dom;
    }

    dom.classList.add('cm-divider-themed');
    // The default theme's picker hidden till wanted, a tiny ring in its place.
    if (this.theme === undefined || this.theme === 'default') {
      dom.classList.add('cm-divider-default');
    }

    if (this.note !== undefined) {
      dom.classList.add('cm-divider-noted');
    }

    const select = document.createElement('select');
    select.className = 'cm-divider-theme';
    select.title = 'Téma segmentu';
    for (const theme of THEMES) {
      const option = document.createElement('option');
      option.value = theme;
      option.textContent = theme;
      select.append(option);
    }

    select.value = this.theme ?? 'default';
    select.addEventListener('change', () => {
      const line = lineOfWidget(view, dom);
      const theme = THEMES.find((name) => {
        return name === select.value;
      });
      view.dispatch({ changes: { from: line.from, to: line.to, insert: dividerLine(theme) } });
    });
    const rule = document.createElement('span');
    rule.className = 'cm-divider-rule';
    // The picker in a frame of its own, which draws the chevron after the theme's name.
    const picker = document.createElement('span');
    picker.className = 'cm-divider-picker';
    picker.append(select);
    const tools = document.createElement('span');
    tools.className = 'cm-divider-tools';
    tools.append(this.noteButton(view, dom), picker);
    dom.append(rule, tools);
    return dom;
  }

  /**
   * The button of the segment's note and its popover, a field written straight into the note; the
   * popover opens under the button, and Esc or a click away closes it.
   */
  private noteButton(view: EditorView, dom: HTMLElement): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'cm-divider-note-wrap';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-divider-note';
    button.title = this.note ?? 'Přidat poznámku k segmentu';
    button.setAttribute('aria-label', 'Poznámka k segmentu');
    button.innerHTML = NOTE_ICON;
    const popover = document.createElement('div');
    popover.className = 'cm-divider-note-popover';
    popover.popover = 'auto';
    const label = document.createElement('label');
    label.textContent = 'Poznámka k segmentu';
    const field = document.createElement('textarea');
    field.placeholder = 'Pro autora a převod, hráči ji neuvidí';
    field.value = this.note ?? '';
    field.rows = 3;
    label.append(field);
    popover.append(label);
    button.addEventListener('click', () => {
      popover.togglePopover();
    });
    popover.addEventListener('toggle', (event) => {
      if (event.newState !== 'open') {
        return;
      }

      // Under the button, its right edge with the button's.
      const box = button.getBoundingClientRect();
      popover.style.top = `${box.bottom + 6}px`;
      popover.style.left = `${Math.max(8, box.right - popover.offsetWidth)}px`;
      field.value = noteAt(view.state, lineOfWidget(view, dom).from) ?? '';
      field.focus();
    });
    field.addEventListener('input', () => {
      const at = lineOfWidget(view, dom).from;
      view.dispatch({ effects: writeNote.of({ at, text: field.value }) });
    });
    field.addEventListener('keydown', (event) => {
      // Esc closes the popover, not the dialog around the editor.
      if (event.key === 'Escape') {
        event.stopPropagation();
        popover.hidePopover();
        button.focus();
      }
    });
    wrap.append(button, popover);
    return wrap;
  }

  /** The chip takes its own clicks; the editor does not move the cursor for them. */
  override ignoreEvent(): boolean {
    return true;
  }
}

/** Nothing in place of the first divider, when the themes are not shown: no segment is above it. */
class HiddenDividerWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override toDOM(): HTMLElement {
    return document.createElement('div');
  }
}

/** A hint in an empty segment, where its text goes; it is no part of the text. */
class PlaceholderWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override toDOM(): HTMLElement {
    const hint = document.createElement('span');
    hint.className = 'cm-segment-placeholder';
    hint.textContent = '…';
    return hint;
  }
}

/** A divider under the cursor, its text shown: a line as high as the rule it stands for. */
const EDITING = Decoration.line({ class: 'cm-divider-editing' });

const PLACEHOLDER = Decoration.widget({ widget: new PlaceholderWidget(), side: 1 });

/**
 * Dividers drawn as widgets, except the one under the cursor, which shows its text to edit. Block
 * widgets have to come from a state field.
 */
const decorate = (state: EditorState): DecorationSet => {
  const builder = new RangeSetBuilder<Decoration>();
  const themes = state.facet(withThemes);
  // Without the themes, or outside, the first divider is no rule: no segment is above it.
  const hideFirst = !themes || state.facet(firstDividerOutside);
  // Without the themes a divider has nothing to edit: it stays a rule even under the cursor.
  const editing = new Set(
    themes && state.field(focused)
      ? state.selection.ranges.flatMap((range) => {
          const number = state.doc.lineAt(range.head).number;
          return hideFirst && number === 1 ? [] : [number];
        })
      : [],
  );
  for (let number = 1; number <= state.doc.lines; number += 1) {
    const line = state.doc.line(number);
    if (isDivider(line.text)) {
      if (!editing.has(number)) {
        const widget =
          hideFirst && number === 1
            ? new HiddenDividerWidget()
            : new DividerWidget(dividerTheme(line.text), noteAt(state, line.from));
        builder.add(line.from, line.to, Decoration.replace({ widget, block: true }));
      } else {
        builder.add(line.from, line.from, EDITING);
      }

      continue;
    }

    // An empty segment, a lone empty line between dividers, shows where its text goes.
    const above = number > 1 ? state.doc.line(number - 1).text : undefined;
    const below = number < state.doc.lines ? state.doc.line(number + 1).text : undefined;
    if (
      !state.readOnly &&
      line.text === '' &&
      above !== undefined &&
      isDivider(above) &&
      (below === undefined || isDivider(below))
    ) {
      builder.add(line.from, line.from, PLACEHOLDER);
    }
  }

  return builder.finish();
};

export const segmentLines = StateField.define<DecorationSet>({
  create: decorate,
  update: (value, transaction) => {
    const refocused = transaction.effects.some((effect) => {
      return effect.is(setFocused);
    });
    const noted =
      transaction.startState.field(segmentNotes) !== transaction.state.field(segmentNotes);
    if (transaction.docChanged || transaction.selection !== undefined || refocused || noted) {
      return decorate(transaction.state);
    }

    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});
