import {
  parseEdgeStyle,
  parseSpacing,
  readSetting as read,
  writeSetting as write,
  type EdgeStyle,
  type Spacing,
} from '@/features/story/graph-view';

import { READING_MODES, type ReadingMode } from './reading';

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

/** Where the end nodes lie: all on the lowest level, or each as early as its way allows. */
export const END_PLACES = ['aligned', 'free'] as const;
export type EndPlace = (typeof END_PLACES)[number];

/** How the places of the ends are named in the toolbar. */
export const END_PLACE_TEXT: Readonly<Record<EndPlace, string>> = {
  aligned: 'Zarovnané',
  free: 'Volné',
};

const END_PLACE_KEY = 'gamebook:editor:ends';

/** A place of the ends read back from its text; the free one for anything else. */
export const parseEndPlace = (text: string | null): EndPlace =>
  END_PLACES.find((place) => {
    return place === text;
  }) ?? 'free';

export const readEndPlace = () => parseEndPlace(read(END_PLACE_KEY));

export const writeEndPlace = (place: EndPlace) => {
  write(END_PLACE_KEY, place);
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

const READING_WIDTH_KEY = 'gamebook:editor:reading-width';

/** The width of the reading's panel the author dragged it to, in pixels; none at first. */
export const readReadingWidth = (): number | undefined => {
  const kept = Number(read(READING_WIDTH_KEY));
  return Number.isFinite(kept) && kept > 0 ? kept : undefined;
};

/** Keeps the reading panel's width; none brings back the width it has at first. */
export const writeReadingWidth = (width: number | undefined) => {
  write(READING_WIDTH_KEY, width === undefined ? '' : String(Math.round(width)));
};

const READING_MODE_KEY = 'gamebook:editor:reading-mode';

/** What the reading shows of the nodes, kept in this browser; their content when none is kept. */
export const readReadingMode = (): ReadingMode => {
  const kept = read(READING_MODE_KEY);
  return (
    READING_MODES.find((mode) => {
      return mode === kept;
    }) ?? 'content'
  );
};

export const writeReadingMode = (mode: ReadingMode) => {
  write(READING_MODE_KEY, mode);
};

/** Where the graph was looked at and how close: kept till another draft is opened or imported. */
export type GraphViewport = {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
};

const VIEWPORT_KEY = 'gamebook:editor:viewport';

/**
 * The view kept for the draft in the file named `name`; none when the view kept is of another
 * file, as of a draft open in another tab.
 */
export const readViewport = (name: string): GraphViewport | undefined => {
  const kept = read(VIEWPORT_KEY);
  if (kept === null || kept === '') {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(kept);
    if (typeof parsed !== 'object' || parsed === null) {
      return undefined;
    }

    const {
      name: of,
      x: left,
      y: top,
      zoom,
    } = parsed as Partial<Record<'name' | 'x' | 'y' | 'zoom', unknown>>;
    return of === name &&
      typeof left === 'number' &&
      typeof top === 'number' &&
      typeof zoom === 'number' &&
      Number.isFinite(left) &&
      Number.isFinite(top) &&
      zoom > 0
      ? { x: left, y: top, zoom }
      : undefined;
  } catch {
    return undefined;
  }
};

export const writeViewport = (name: string, viewport: GraphViewport) => {
  write(VIEWPORT_KEY, JSON.stringify({ name, x: viewport.x, y: viewport.y, zoom: viewport.zoom }));
};

/** Forgets the view, so the next draft shown is fitted in whole. */
export const forgetViewport = () => {
  write(VIEWPORT_KEY, '');
};
