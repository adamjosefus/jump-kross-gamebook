import { EditorView } from '@codemirror/view';

/**
 * How a divider's tools come under the pointer or the keyboard's focus, and how they go: in at
 * once and fast, out a moment after the pointer left, so a pointer passing over the line, or
 * slipping off it for a moment, does not make them flicker. Only the opacity and a small shift
 * change, so the line keeps its height and the text around it stays where it is.
 */
const TOOLS_IN_CURVE = '150ms cubic-bezier(0.23, 1, 0.32, 1)';
const TOOLS_OUT_CURVE = '200ms ease 80ms';
const TOOLS_IN = `opacity ${TOOLS_IN_CURVE}, translate ${TOOLS_IN_CURVE}`;
const TOOLS_OUT = `opacity ${TOOLS_OUT_CURVE}, translate ${TOOLS_OUT_CURVE}`;

/** The divider with the pointer over any of its line, or with the keyboard's focus in it. */
const wanted = (rest: string) => `.cm-divider:hover ${rest}, .cm-divider:focus-within ${rest}`;

/**
 * The look of the segment editor: its text, the dividers between the segments with their notes and
 * themes, the live preview of the markdown and the menu of the slash commands.
 */
export const LOOK = EditorView.theme({
  // The size comes from the element around, `fontSize` of the component.
  // It fills the element around when that is taller, so a click anywhere there writes.
  '&': {
    fontSize: 'inherit',
    color: 'var(--foreground)',
    backgroundColor: 'transparent',
    flex: '1 1 auto',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono, ui-monospace, monospace)',
    lineHeight: '1.6',
  },
  '.cm-content': { padding: '0', caretColor: 'var(--foreground)' },
  '.cm-line': { padding: '0' },
  // The headings' sizes, as the player has three of them.
  '.cm-h1': { fontSize: '1.6em', lineHeight: '1.3' },
  '.cm-h2': { fontSize: '1.35em', lineHeight: '1.3' },
  '.cm-h3': { fontSize: '1.15em', lineHeight: '1.4' },
  '.cm-line.cm-quote': {
    borderLeft: '3px solid var(--border)',
    paddingLeft: '0.75em',
    color: 'var(--muted-foreground)',
  },
  '.cm-bullet': { color: 'var(--muted-foreground)' },
  '.cm-inline-code': {
    backgroundColor: 'var(--muted)',
    borderRadius: '4px',
    padding: '0.1em 0.3em',
  },
  '.cm-segment-placeholder': {
    color: 'var(--muted-foreground)',
    opacity: '0.7',
    pointerEvents: 'none',
  },
  // Room above and below, so the segments read as parts apart; as large as the text allows, on a
  // small card too.
  '.cm-divider': {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    // As much above as below. All of it takes the pointer, not the rule alone.
    padding: '1.5em 0',
    // How far the hidden tools sit from their place, to slide the last bit in.
    '--cm-divider-shift': '4px',
  },
  // A divider under the cursor shows its text to edit, in a line as high as the rule's, so the
  // text around does not move when the cursor comes to it and leaves.
  '.cm-line.cm-divider-editing': { padding: 'calc(0.7em + 0.5px) 0' },
  '.cm-divider-rule': {
    position: 'relative',
    flex: '1',
    height: '1px',
    backgroundColor: 'var(--border)',
  },
  // In place of the default theme's hidden picker: a tiny ring at the end of the column, on the
  // line, which it hides under its ground.
  '.cm-divider-default:not(.cm-divider-noted)::after': {
    content: '""',
    position: 'absolute',
    right: '0',
    // On the rule, the only thing in the line while the picker is out of the way.
    top: 'calc(1.5em + 0.5px)',
    width: '7px',
    height: '7px',
    translate: '0 -50%',
    borderRadius: '9999px',
    border: '1px solid var(--muted-foreground)',
    backgroundColor: 'var(--background)',
    pointerEvents: 'none',
    transition: `opacity ${TOOLS_OUT_CURVE}`,
  },
  '.cm-divider-default:hover::after, .cm-divider-default:focus-within::after': {
    opacity: '0',
    transition: `opacity ${TOOLS_IN_CURVE}`,
  },
  // The note's button and the theme's picker over the end of the rule, out of the line's flow, so
  // the line is as high with them as without them, and the room above and below the rule stays
  // the same.
  '.cm-divider-tools': {
    position: 'absolute',
    right: '0',
    top: '50%',
    translate: '0 -50%',
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  // Each on the page's ground, with a gap of it where the rule ends before them.
  '.cm-divider-picker': {
    position: 'relative',
    display: 'flex',
    color: 'var(--muted-foreground)',
    backgroundColor: 'var(--background)',
    boxShadow: '-6px 0 0 var(--background)',
    transition: TOOLS_OUT,
  },
  '.cm-divider-note': {
    appearance: 'none',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '22px',
    height: '22px',
    padding: '0',
    border: '1px solid transparent',
    borderRadius: '6px',
    color: 'var(--muted-foreground)',
    backgroundColor: 'var(--background)',
    boxShadow: '-6px 0 0 var(--background)',
    cursor: 'pointer',
    opacity: '0',
    translate: 'var(--cm-divider-shift) 0',
    outline: 'none',
    transition: TOOLS_OUT,
  },
  '.cm-divider-note svg': { width: '14px', height: '14px' },
  '.cm-divider-note:hover': { backgroundColor: 'var(--muted)', color: 'var(--foreground)' },
  '.cm-divider-note:focus-visible': {
    borderColor: 'var(--ring)',
    boxShadow: '0 0 0 3px color-mix(in oklab, var(--ring) 40%, transparent)',
  },
  // A segment with a note shows its button always, in the text's color; one without it only
  // under the pointer.
  '.cm-divider-noted .cm-divider-note': {
    opacity: '1',
    translate: 'none',
    color: 'var(--foreground)',
  },
  [wanted('.cm-divider-note')]: { opacity: '1', translate: 'none', transition: TOOLS_IN },
  // The segment's note, written in a popover under its button.
  '.cm-divider-note-popover': {
    position: 'fixed',
    inset: 'auto',
    margin: '0',
    width: '288px',
    padding: '12px',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    backgroundColor: 'var(--popover)',
    color: 'var(--popover-foreground)',
    boxShadow: '0 8px 24px rgb(0 0 0 / 0.2)',
    fontFamily: 'var(--font-sans)',
    fontSize: '14px',
    letterSpacing: 'normal',
    lineHeight: '1.4',
  },
  '.cm-divider-note-popover label': {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    fontSize: '12px',
    fontWeight: '500',
    letterSpacing: '0.025em',
    color: 'var(--muted-foreground)',
  },
  '.cm-divider-note-popover textarea': {
    width: '100%',
    minHeight: '5.5em',
    resize: 'vertical',
    padding: '6px 8px',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    backgroundColor: 'transparent',
    color: 'var(--popover-foreground)',
    font: 'inherit',
    fontSize: '14px',
    fontWeight: '400',
    letterSpacing: 'normal',
    outline: 'none',
  },
  '.cm-divider-note-popover textarea:focus': { borderColor: 'var(--ring)' },
  // A chevron after the name, in the text's color, as the editor's other menus have it.
  '.cm-divider-picker::after': {
    content: '""',
    position: 'absolute',
    right: '8px',
    top: '50%',
    width: '10px',
    height: '10px',
    translate: '0 -50%',
    pointerEvents: 'none',
    backgroundColor: 'currentColor',
    mask: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E\") center / contain no-repeat",
  },
  '.cm-divider-picker:hover, .cm-divider-picker:focus-within': { color: 'var(--foreground)' },
  // Unseen till the pointer comes, or the keyboard, the rule whole under it; still there for the
  // Tab key to reach, which brings it out.
  '.cm-divider-default .cm-divider-picker': {
    opacity: '0',
    translate: 'var(--cm-divider-shift) 0',
  },
  [wanted('.cm-divider-picker')]: { opacity: '1', translate: 'none', transition: TOOLS_IN },
  // Less motion wanted: the tools fade in their place.
  '@media (prefers-reduced-motion: reduce)': {
    '.cm-divider': { '--cm-divider-shift': '0px' },
  },
  '.cm-divider-theme': {
    appearance: 'none',
    cursor: 'pointer',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    padding: '0 24px 0 8px',
    fontFamily: 'var(--font-sans)',
    fontSize: '11px',
    fontWeight: '500',
    letterSpacing: '0.04em',
    lineHeight: '20px',
    color: 'inherit',
    backgroundColor: 'var(--background)',
    outline: 'none',
  },
  '.cm-divider-theme:hover': { backgroundColor: 'var(--muted)' },
  '.cm-divider-theme:focus-visible': {
    borderColor: 'var(--ring)',
    boxShadow: '0 0 0 3px color-mix(in oklab, var(--ring) 40%, transparent)',
  },
  '.cm-tooltip': {
    border: '1px solid var(--border)',
    borderRadius: '8px',
    backgroundColor: 'var(--popover)',
    color: 'var(--popover-foreground)',
    overflow: 'hidden',
  },
  // A grid of two columns, the commands and what they do, so both line up from row to row.
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    display: 'grid',
    gridTemplateColumns: 'max-content minmax(0, 1fr)',
    fontFamily: 'var(--font-sans)',
    fontSize: '14px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
    display: 'grid',
    gridColumn: '1 / -1',
    gridTemplateColumns: 'subgrid',
    columnGap: '16px',
    padding: '4px 10px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--accent)',
    color: 'var(--accent-foreground)',
  },
  // The command heavier than what it does.
  '.cm-completionLabel': { fontWeight: '500' },
  '.cm-completionDetail': { marginLeft: '0', fontStyle: 'normal', opacity: '0.6' },
});
