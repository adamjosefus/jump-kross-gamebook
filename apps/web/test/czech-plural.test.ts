import { describe, expect, it } from 'vitest';

import { czechPlural } from '@/lib/czech-plural';

describe('czechPlural', () => {
  it('picks the form by the count', () => {
    const form = (count: number) => czechPlural(count, 'bod', 'body', 'bodů');
    expect([0, 1, 2, 4, 5, 22].map(form)).toEqual(['bodů', 'bod', 'body', 'body', 'bodů', 'bodů']);
  });
});
