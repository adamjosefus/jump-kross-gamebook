import { graphProblems } from '@gamebook/core';
import { IconAlertTriangle, IconLoader2 } from '@tabler/icons-react';
import * as React from 'react';

import { GraphToolbar } from '@/features/story/graph-toolbar';
import { useGraphView } from '@/features/story/graph-view';
import { GraphViewPickers, StoryGraph } from '@/features/story/story-graph';
import { errorMessage } from '@/lib/api';

import { useStoryGraph } from './queries';

/**
 * The story as a graph: nodes show their first segment in the state a team would have on arrival
 * from the start. The text lives in `packages/story` and changes with a deploy.
 */
export const StoryPage = () => {
  const graph = useStoryGraph();
  const [view, setView] = useGraphView();
  const problems = React.useMemo(
    () => (graph.data === undefined ? [] : graphProblems(graph.data)),
    [graph.data],
  );

  if (graph.isPending) {
    return <IconLoader2 className='m-8 size-6 animate-spin' />;
  }

  if (graph.isError) {
    return <p className='p-8 text-destructive'>{errorMessage(graph.error)}</p>;
  }

  return (
    <div className='flex h-full flex-col'>
      <div className='flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2 text-sm text-muted-foreground'>
        <span>
          {graph.data.order.length} uzlů. Příběh se upravuje v{' '}
          <code className='text-foreground'>packages/story/src/story.ts</code>.
        </span>
        {problems.map((problem) => (
          <span key={problem} className='flex items-center gap-1.5 text-destructive'>
            <IconAlertTriangle className='size-4' /> {problem}
          </span>
        ))}
      </div>
      <div className='relative min-h-0 flex-1'>
        <StoryGraph graph={graph.data} view={view} />
        <GraphToolbar label='Nástroje grafu' corner='top-right'>
          <GraphViewPickers view={view} onChange={setView} />
        </GraphToolbar>
      </div>
    </div>
  );
};
