import * as React from 'react';

import type { CardEdit, DotKey } from './draft-node-card';

/**
 * What the cards need from the canvas: where to report their heights, whether to offer drags, and
 * what a card can change, its size. The cards are told apart by their flow ids.
 */
export const CardContext = React.createContext<{
  readonly onHeight: (key: string, height: number) => void;
  readonly connectable: boolean;
  readonly editOf: ((key: string) => CardEdit) | undefined;
  /** A click on the plus of the card `key`: a choice leading to a new node. */
  readonly onAdd: ((key: string) => void) | undefined;
  /** A click on the top plus of the card `key`: a new node with a choice leading here. */
  readonly onAddInto: ((key: string) => void) | undefined;
  /** A click on the start dot while it points nowhere: a new node the story begins at. */
  readonly onStartNew: (() => void) | undefined;
}>({
  onHeight: () => {},
  onStartNew: undefined,
  connectable: false,
  editOf: undefined,
  onAdd: undefined,
  onAddInto: undefined,
});

/** Handle id of a choice's dot, or of a plus. */
export const dotHandle = (key: DotKey) => `choice-${key}`;

/** The handle of the start dot, to drag the start's arrow from. */
export const START_HANDLE = 'start';

/** The choice a handle stands for, the inverse of `dotHandle`. */
export const dotOf = (handle: string | null | undefined): DotKey | undefined => {
  if (handle === 'choice-new') {
    return 'new';
  }

  if (handle === 'choice-in') {
    return 'in';
  }

  if (handle === null || handle === undefined || !handle.startsWith('choice-')) {
    return undefined;
  }

  const index = Number(handle.slice('choice-'.length));
  if (!Number.isInteger(index)) {
    return undefined;
  }

  return index;
};

/** Whether the edge being dragged points at a card it can be dropped on. */
export const OverCardContext = React.createContext(false);
