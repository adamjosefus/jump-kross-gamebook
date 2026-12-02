import * as React from 'react';

/**
 * The current time in epoch milliseconds, refreshed every second, so a clock or a countdown on the
 * screen ticks between two answers of the server.
 */
export const useNow = (): number => {
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
};
