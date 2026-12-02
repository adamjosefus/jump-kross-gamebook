import * as React from 'react';

/** How a value is kept in the browser's storage, as text. */
export interface StoredCodec<T> {
  /** The value from the stored text, `null` when nothing is stored; may throw on a stranger text. */
  readonly read: (stored: string | null) => T;
  /** The text to keep for the value; `null` removes it, so a default leaves nothing behind. */
  readonly write: (value: T) => string | null;
}

/** A value kept as JSON, checked by `parse` on the way back. */
export const jsonCodec = <T>(parse: (stored: unknown) => T): StoredCodec<T> => ({
  read: (stored) => parse(JSON.parse(stored ?? 'null')),
  write: (value) => JSON.stringify(value),
});

/**
 * State remembered in this browser under `key`, such as a panel left open. The storage may be
 * blocked or hold something else; the state then starts as `fallback` and a change lasts only
 * until a reload.
 */
export const useStoredState = <T>(key: string, codec: StoredCodec<T>, fallback: T) => {
  const [value, setValue] = React.useState<T>(() => {
    try {
      return codec.read(localStorage.getItem(key));
    } catch {
      return fallback;
    }
  });
  const change = (next: T) => {
    setValue(next);
    try {
      const stored = codec.write(next);
      if (stored === null) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, stored);
      }
    } catch {
      // Storage may be blocked; the change then lasts only until a reload.
    }
  };

  return [value, change] as const;
};
