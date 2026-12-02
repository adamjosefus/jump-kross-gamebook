/** A date and time in Czech, such as „7. 11. 09:51“; with seconds when they matter. */
export const formatDateTime = (iso: string, { seconds = false } = {}) =>
  new Date(iso).toLocaleString('cs-CZ', {
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
  });

/**
 * A time of day, such as „09:51“, for what happened today; with seconds when they matter. Takes
 * an ISO date or epoch milliseconds.
 */
export const formatTime = (at: string | number, { seconds = false } = {}) =>
  new Date(at).toLocaleTimeString('cs-CZ', {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
  });

/**
 * When the data on the screen were fetched, such as „09:51:07“, from epoch milliseconds. Always
 * with seconds: the admin's pages ask every few seconds, so minutes alone would not tell data a
 * few seconds old from data almost a minute old.
 */
export const formatFetchedAt = (at: number) => formatTime(at, { seconds: true });

const isToday = (date: Date, now: Date) =>
  date.getFullYear() === now.getFullYear() &&
  date.getMonth() === now.getMonth() &&
  date.getDate() === now.getDate();

/**
 * How long ago, such as „před 5 min“; after an hour the time itself, and with the date once it is
 * not from today, so „14:30“ never stands for yesterday's afternoon.
 */
export const timeAgo = (iso: string, now = new Date()) => {
  const seconds = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 1000));
  if (seconds < 60) {
    return `před ${seconds} s`;
  }

  if (seconds < 3600) {
    return `před ${Math.round(seconds / 60)} min`;
  }

  return isToday(new Date(iso), now) ? formatTime(iso) : formatDateTime(iso);
};
