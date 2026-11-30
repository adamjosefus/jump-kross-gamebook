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
