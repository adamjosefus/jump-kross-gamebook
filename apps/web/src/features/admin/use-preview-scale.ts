import * as React from 'react';

import { NARROW_PX } from './subpage';

/** A length in rem, in pixels at the page's current font size. */
export const remPx = (rem: number): number =>
  rem * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

/** The share of the page's width the preview may take; on a narrower page it shrinks early. */
const PREVIEW_WIDTH_SHARE = 0.3;

/**
 * Shrinks the preview on a narrow or low page: the scale that keeps the block in its natural size
 * within its share of the width, and between the top edge and the graph's zoom buttons in the
 * bottom left corner. The page and the block are measured again whenever either changes size.
 */
export const usePreviewScale = () => {
  // Kept in state, because the page first renders only a spinner, without these elements.
  const [page, pageRef] = React.useState<HTMLElement | null>(null);
  const [block, blockRef] = React.useState<HTMLElement | null>(null);
  const [scale, setScale] = React.useState(1);
  React.useEffect(() => {
    if (page === null || block === null) {
      return undefined;
    }

    const measure = () => {
      // The offset sizes ignore the transform, so these are the block's natural size.
      if (block.offsetWidth === 0 || block.offsetHeight === 0) {
        return;
      }

      const height = (page.clientHeight - remPx(1) - remPx(8)) / block.offsetHeight;
      // On a phone a third of the width would be too small to read; the graph stays behind it.
      const available =
        page.clientWidth < NARROW_PX
          ? page.clientWidth - 2 * remPx(1)
          : page.clientWidth * PREVIEW_WIDTH_SHARE;
      const width = available / block.offsetWidth;
      setScale(Math.min(1, height, width));
    };

    const observer = new ResizeObserver(measure);
    observer.observe(page);
    observer.observe(block);
    return () => observer.disconnect();
  }, [page, block]);
  return [pageRef, blockRef, scale] as const;
};
