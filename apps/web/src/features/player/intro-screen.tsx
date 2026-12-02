import { IconLoader2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';

import { errorMessage } from '@/lib/api';
import { APP_VERSION } from '@/lib/version';

import { introNode, introQuery } from './intro';
import { NodeSegments } from './node-segments';
import { PlayerFrame } from './player-frame';
import { introPoll, nextCheck } from './poll';
import { Centered, Problem } from './problem';
import type { ScanOutcome } from './qr-scanner';
import { CLOSED_TEXT, NOT_STARTED_TEXT, WaitingScreen } from './waiting-screen';

/**
 * Before login: the story's intro, the same for every team, and after it the scanner like at the
 * end of any node. Scanning a team's code logs the device in.
 */
export const IntroScreen = ({
  onCode,
  busy,
  initialIndex,
  onIndexChange,
}: {
  readonly onCode: (code: string) => ScanOutcome | Promise<ScanOutcome>;
  readonly busy: boolean;
  readonly initialIndex: number;
  readonly onIndexChange: (index: number) => void;
}) => {
  const intro = useQuery({
    ...introQuery,
    // Only a game the teams cannot log in to yet is asked again, until they can.
    refetchInterval: (query) => introPoll(query.state),
  });
  // A poll that fails while waiting keeps the last answer on the screen and the next one tries
  // again; only an intro never loaded shows the problem.
  if (intro.data === undefined) {
    return (
      <PlayerFrame>
        <Centered>
          {intro.isError ? (
            <Problem message={errorMessage(intro.error)} onRetry={() => void intro.refetch()} />
          ) : (
            <IconLoader2 className='size-6 animate-spin' />
          )}
        </Centered>
      </PlayerFrame>
    );
  }

  const { started, closed } = intro.data;
  // Until the teams can log in, the waiting screen comes first, before the intro.
  if (!started || closed) {
    return (
      <WaitingScreen
        message={started ? CLOSED_TEXT : NOT_STARTED_TEXT}
        corner={APP_VERSION}
        nextCheck={nextCheck(intro, introPoll(intro))}
      />
    );
  }

  return (
    <NodeSegments
      node={introNode(intro.data)}
      revision={0}
      visitScope='intro'
      busy={busy}
      onCode={onCode}
      onPick={() => {}}
      initialIndex={initialIndex}
      onIndexChange={onIndexChange}
      requireCamera
      corner={APP_VERSION}
    />
  );
};
