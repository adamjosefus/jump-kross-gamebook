import type { Draft, DraftNode } from './draft';

/** What the reading shows of each node: its summary only, or its text with the summary as stand-in. */
export type ReadingMode = 'summary' | 'content';

export const READING_MODES = ['summary', 'content'] as const satisfies readonly ReadingMode[];

/** How far a node is read: not yet, read, or read and changed since. */
export type ReadState = 'unread' | 'read' | 'changed';

/** How far `node` is read: changed when it changed after the author marked it read. */
export const readStateOf = (node: DraftNode): ReadState => {
  if (node.readAt === undefined) {
    return 'unread';
  }

  return node.updatedAt !== undefined && Date.parse(node.updatedAt) > Date.parse(node.readAt)
    ? 'changed'
    : 'read';
};

/** The draft with `change` made to the node `id`, the same draft when it changes nothing. */
const withNode = (draft: Draft, id: string, change: (node: DraftNode) => DraftNode): Draft => {
  let changed = false;
  const nodes = draft.nodes.map((node) => {
    if (node.id !== id) {
      return node;
    }

    const next = change(node);
    changed ||= next !== node;
    return next;
  });
  return changed ? { ...draft, nodes } : draft;
};

/** The node without its mark of being read. */
const unread = ({ readAt: _readAt, ...node }: DraftNode): DraftNode => node;

/**
 * The draft with the node `id` marked read at `at`, or its mark taken away when it is read. A node
 * changed since it was read is marked read again, now.
 */
export const toggleRead = (draft: Draft, id: string, at: string): Draft =>
  withNode(draft, id, (node) =>
    readStateOf(node) === 'read' ? unread(node) : { ...node, readAt: at },
  );

/** The draft with no node marked read; the same draft when none is. */
export const clearRead = (draft: Draft): Draft =>
  draft.nodes.some((node) => node.readAt !== undefined)
    ? {
        ...draft,
        nodes: draft.nodes.map((node) => (node.readAt === undefined ? node : unread(node))),
      }
    : draft;

/** How many nodes are marked read, changed since or not. */
export const readCount = (draft: Draft): number =>
  draft.nodes.filter((node) => node.readAt !== undefined).length;
