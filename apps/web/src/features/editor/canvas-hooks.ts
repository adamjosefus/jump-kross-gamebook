import * as React from 'react';

/** Whether an element takes text, so the canvas leaves clicks and keys in it alone. */
const isWritable = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest(
    'input:not([readonly]), textarea:not([readonly]), [contenteditable]:not([contenteditable="false"])',
  ) !== null;

/** Whether Alt is held, when a drag from a card draws a choice out of it. */
export const useAltHeld = (): boolean => {
  const [altHeld, setAltHeld] = React.useState(false);
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      setAltHeld(event.altKey);
    };

    // A pointer that comes back with Alt pressed or let go elsewhere tells it too.
    const onPointer = (event: PointerEvent) => {
      setAltHeld(event.altKey);
    };

    const onBlur = () => {
      setAltHeld(false);
    };

    globalThis.addEventListener('keydown', onKey);
    globalThis.addEventListener('keyup', onKey);
    globalThis.addEventListener('pointermove', onPointer);
    globalThis.addEventListener('blur', onBlur);
    return () => {
      globalThis.removeEventListener('keydown', onKey);
      globalThis.removeEventListener('keyup', onKey);
      globalThis.removeEventListener('pointermove', onPointer);
      globalThis.removeEventListener('blur', onBlur);
    };
  }, []);
  return altHeld;
};

/**
 * A right click calls off the new edge being dragged, and shows no menu then. `abortConnection`
 * calls the drag off and says whether there was one.
 */
export const useAbortOnRightClick = (abortConnection: () => boolean): void => {
  React.useEffect(() => {
    let menuless = false;
    const onDown = (event: MouseEvent) => {
      if (event.button === 2 && abortConnection()) {
        event.preventDefault();
        menuless = true;
      }
    };

    const onMenu = (event: MouseEvent) => {
      if (menuless) {
        event.preventDefault();
        menuless = false;
      }
    };

    window.addEventListener('mousedown', onDown, { capture: true });
    window.addEventListener('contextmenu', onMenu, { capture: true });
    return () => {
      window.removeEventListener('mousedown', onDown, { capture: true });
      window.removeEventListener('contextmenu', onMenu, { capture: true });
    };
  }, [abortConnection]);
};

/** What the keys on the canvas do; a key whose action is missing does nothing. */
export interface CanvasKeys {
  /** Calls off the new edge being dragged; whether there was one. */
  readonly abortConnection: () => boolean;
  /** Opens the card selected alone in the detail. */
  readonly onOpen: (() => void) | undefined;
  /** Asks to remove what is selected. */
  readonly onRemove: (() => void) | undefined;
}

/**
 * Keys on the canvas inside `wrapper`. Esc calls off a new edge being dragged. Enter or Space opens
 * the selected card in the detail, ⌘⌫ or Delete asks to remove what is selected. Only on the canvas
 * or nowhere in particular: in a text the keys write, on a button Enter and Space press it, and in
 * a dialog they are the dialog's.
 */
export const useCanvasKeys = (
  wrapper: React.RefObject<HTMLElement | null>,
  { abortConnection, onOpen, onRemove }: CanvasKeys,
): void => {
  const onKey = React.useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape' && abortConnection()) {
      event.preventDefault();
      return;
    }

    const plainKey = !event.metaKey && !event.ctrlKey && !event.altKey && !event.repeat;
    const open = (event.key === ' ' || event.key === 'Enter') && plainKey;
    const remove =
      (event.key === 'Backspace' && (event.metaKey || event.ctrlKey)) ||
      (event.key === 'Delete' && !event.metaKey && !event.ctrlKey && !event.altKey);
    if ((!open && !remove) || event.defaultPrevented) {
      return;
    }

    const target = event.target;
    const onCanvas =
      target === document.body ||
      (target instanceof Node && wrapper.current?.contains(target) === true);
    if (
      !onCanvas ||
      isWritable(target) ||
      (target instanceof Element && target.closest('button, a, [role="button"]') !== null)
    ) {
      return;
    }

    if (remove && onRemove !== undefined) {
      event.preventDefault();
      onRemove();
      return;
    }

    if (open && onOpen !== undefined) {
      event.preventDefault();
      onOpen();
    }
  });
  React.useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);
};
