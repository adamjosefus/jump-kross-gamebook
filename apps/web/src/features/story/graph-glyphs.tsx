import * as React from 'react';

import type { EdgeStyle, Spacing } from './graph-view';

/** A small drawing of a way a graph is shown, on a 16 px grid in the text's colour. */
const Glyph = ({ children }: { readonly children: React.ReactNode }) => (
  <svg
    viewBox='0 0 16 16'
    fill='none'
    stroke='currentColor'
    strokeWidth='1.5'
    strokeLinecap='round'
    strokeLinejoin='round'
    aria-hidden
  >
    {children}
  </svg>
);

/** Two cards one under the other, `gap` apart. */
const SpacingGlyph = ({ gap }: { readonly gap: number }) => (
  <Glyph>
    <rect x='3.5' y={8 - gap / 2 - 3} width='9' height='3' rx='1' />
    <rect x='3.5' y={8 + gap / 2} width='9' height='3' rx='1' />
  </Glyph>
);

/** How the spacings are drawn in the toolbar. */
export const SPACING_ICON: Readonly<Record<Spacing, React.ReactNode>> = {
  small: <SpacingGlyph gap={1.5} />,
  larger: <SpacingGlyph gap={4.5} />,
  largest: <SpacingGlyph gap={7.5} />,
};

/** How the arrow styles are drawn in the toolbar. */
export const EDGE_STYLE_ICON: Readonly<Record<EdgeStyle, React.ReactNode>> = {
  orthogonal: (
    <Glyph>
      <path d='M4 2V8H12V14' />
    </Glyph>
  ),
  smooth: (
    <Glyph>
      <path d='M4 2C4 9 12 7 12 14' />
    </Glyph>
  ),
};

/** Where the three ends of `EndsGlyph` lie across. */
const END_XS = [1.25, 6.5, 11.75] as const;

/** Three ends of a story, each at the end of its way, `ys` down from the top. */
export const EndsGlyph = ({ ys }: { readonly ys: readonly [number, number, number] }) => (
  <Glyph>
    {END_XS.map((x, index) => (
      <React.Fragment key={x}>
        <path d={`M${x + 1.5} 1.5V${ys[index]}`} opacity='0.5' />
        <rect x={x} y={ys[index]} width='3' height='3' rx='0.75' />
      </React.Fragment>
    ))}
  </Glyph>
);
