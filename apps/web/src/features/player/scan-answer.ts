import * as React from 'react';

import { ACCEPTED_MS, type ScanOutcome } from './qr-scanner';

/**
 * Answers a scanned code the way the game does: a code taken shows its check mark for
 * `ACCEPTED_MS`, and only then is its result applied; one refused (the request failed, and the
 * caller reports why) is shown with an exclamation mark. A result still waiting for its check mark
 * is dropped by `cancel`, by the next accepted code and when the component unmounts, so it never
 * lands on a screen that has moved on meanwhile.
 */
export const useScanAnswer = () => {
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => {
    const pending = timer;
    return () => clearTimeout(pending.current);
  }, []);

  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };

  const answer = async <T>(
    pending: Promise<T>,
    apply: (result: T) => void,
  ): Promise<ScanOutcome> => {
    try {
      const result = await pending;
      cancel();
      timer.current = setTimeout(() => {
        timer.current = undefined;
        apply(result);
      }, ACCEPTED_MS);
      return 'accepted';
    } catch {
      return 'rejected';
    }
  };

  return { answer, cancel } as const;
};
