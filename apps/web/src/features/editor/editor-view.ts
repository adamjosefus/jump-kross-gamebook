import {
  parseEdgeStyle,
  parseSpacing,
  readSetting as read,
  writeSetting as write,
  type EdgeStyle,
  type Spacing,
} from '@/features/story/graph-view';

/** Where this browser keeps the editor's view settings; they are no part of the draft. */
const SPACING_KEY = 'gamebook:editor:spacing';
const EDGE_STYLE_KEY = 'gamebook:editor:edges';

export const readSpacing = () => parseSpacing(read(SPACING_KEY));

export const writeSpacing = (spacing: Spacing) => {
  write(SPACING_KEY, spacing);
};

export const readEdgeStyle = () => parseEdgeStyle(read(EDGE_STYLE_KEY));

export const writeEdgeStyle = (style: EdgeStyle) => {
  write(EDGE_STYLE_KEY, style);
};

/**
 * Where the detail of a node opens: in a window over the graph, over the whole screen, or in a
 * panel floating beside it, which stays at hand.
 */
export const FOCUS_LAYOUTS = ['dialog', 'fullscreen', 'side'] as const;
export type FocusLayout = (typeof FOCUS_LAYOUTS)[number];

const FOCUS_LAYOUT_KEY = 'gamebook:editor:focus-layout';

/** The layout kept in this browser; the window over the graph when none is kept. */
export const readFocusLayout = (): FocusLayout => {
  const kept = read(FOCUS_LAYOUT_KEY);
  return (
    FOCUS_LAYOUTS.find((layout) => {
      return layout === kept;
    }) ?? 'dialog'
  );
};

export const writeFocusLayout = (layout: FocusLayout) => {
  write(FOCUS_LAYOUT_KEY, layout);
};

const FOCUS_WIDTH_KEY = 'gamebook:editor:focus-width';

/** The width of the panel beside the graph the author dragged it to, in pixels; none at first. */
export const readFocusWidth = (): number | undefined => {
  const kept = Number(read(FOCUS_WIDTH_KEY));
  return Number.isFinite(kept) && kept > 0 ? kept : undefined;
};

/** Keeps the panel's width; none brings back the width it has at first. */
export const writeFocusWidth = (width: number | undefined) => {
  write(FOCUS_WIDTH_KEY, width === undefined ? '' : String(Math.round(width)));
};
