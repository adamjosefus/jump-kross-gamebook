/**
 * The Czech word for `count` things in the right form: `one` for 1, `few` for 2 to 4, `many` for
 * 0 and 5 and more, e.g. „1 bod“, „3 body“, „5 bodů“. Only the count itself decides, so 22 takes
 * `many` too.
 */
export const czechPlural = (count: number, one: string, few: string, many: string): string => {
  if (count === 1) {
    return one;
  }

  return count >= 2 && count <= 4 ? few : many;
};
