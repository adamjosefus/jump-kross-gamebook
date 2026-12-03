import { describe, expect, it } from 'vitest';

import type { Draft, DraftNode } from '@/features/editor/draft';
import { parseDraft, stampChanges } from '@/features/editor/draft-edit';
import { clearRead, readCount, readStateOf, toggleRead } from '@/features/editor/reading';

const node = (id: string, more: Partial<DraftNode> = {}): DraftNode => ({
  id,
  summary: id,
  segments: [{ text: id }],
  choices: [],
  ...more,
});

const MORNING = '2026-12-02T08:00:00.000Z';
const NOON = '2026-12-02T12:00:00.000Z';
const EVENING = '2026-12-02T18:00:00.000Z';

const draft: Draft = {
  version: 1,
  starts: ['a'],
  nodes: [
    node('a'),
    node('b', { readAt: NOON, updatedAt: MORNING }),
    node('c', { readAt: NOON, updatedAt: EVENING }),
  ],
};

describe('reading a draft through', () => {
  it('tells unread, read and changed since read apart', () => {
    expect(draft.nodes.map(readStateOf)).toEqual(['unread', 'read', 'changed']);
  });

  it('marks a node read and takes the mark away again', () => {
    const marked = toggleRead(draft, 'a', NOON);
    expect(marked.nodes[0]?.readAt).toBe(NOON);
    expect(toggleRead(marked, 'a', EVENING).nodes[0]).toEqual(node('a'));
  });

  it('marks a node changed since it was read as read again, now', () => {
    const again = toggleRead(draft, 'c', EVENING);
    expect(again.nodes[2]?.readAt).toBe(EVENING);
    expect(readStateOf(again.nodes[2]!)).toBe('read');
  });

  it('keeps the draft for a node not in it', () => {
    expect(toggleRead(draft, 'x', NOON)).toBe(draft);
  });

  it('clears every mark at once', () => {
    expect(readCount(draft)).toBe(2);
    const cleared = clearRead(draft);
    expect(readCount(cleared)).toBe(0);
    expect(cleared.nodes.map(readStateOf)).toEqual(['unread', 'unread', 'unread']);
    expect(clearRead(cleared)).toBe(cleared);
  });

  it('does not count marking read as a change of the node', () => {
    const marked = toggleRead(draft, 'a', NOON);
    expect(stampChanges(draft, marked, EVENING).nodes[0]?.updatedAt).toBeUndefined();
  });

  it('keeps the mark in the file, and refuses a mark that is no time', () => {
    const marked = toggleRead(draft, 'a', NOON);
    expect(parseDraft(JSON.parse(JSON.stringify(marked)))?.nodes[0]?.readAt).toBe(NOON);
    const broken = { ...draft, nodes: [{ ...node('a'), readAt: 'včera' }] };
    expect(parseDraft(JSON.parse(JSON.stringify(broken)))).toBeUndefined();
  });
});
