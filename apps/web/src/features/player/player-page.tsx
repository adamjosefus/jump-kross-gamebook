import type { PlayerView } from '@gamebook/api';
import { parseQr } from '@gamebook/core';
import { IconLoader2, IconQrcode, IconRefresh, IconWifiOff } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import * as React from 'react';

import { ActionButton } from '@/components/action-button';
import { api, errorMessage, isApiError, isTransient, MOVE_TIMEOUT_MS } from '@/lib/api';
import { retryDelay } from '@/lib/retry';
import { APP_VERSION, reloadIfOutdated } from '@/lib/version';

import { ConfirmDialog } from './confirm-dialog';
import { sendMove } from './moves';
import { NodeSegments } from './node-segments';
import { PlayerFrame } from './player-frame';
import { playerToast } from './player-toast';
import { jittered, pollSeed } from './poll';
import { ACCEPTED_MS, ScanScreen, type ScanOutcome } from './qr-scanner';
import {
  CLOSED_TEXT,
  lockedText,
  type NextCheck,
  NOT_STARTED_TEXT,
  WaitingScreen,
} from './waiting-screen';

const STATE_KEY = ['player', 'state'] as const;
const INTRO_KEY = ['player', 'intro'] as const;

/**
 * How often a phone asks the server: it stops a team soon after the organizers pause the game and
 * renews the device's lock, which the server keeps for `LOCK_LEASE_MS` after its last request. The game runs on Vercel's free plan for dozens
 * of phones over a whole day, so not more often. Every interval is jittered, so the phones of all
 * teams do not ask the server at the same moment.
 */
const PLAYER_POLL_MS = 30_000;

/**
 * A phone whose team plays on another one asks less often: it only waits until that phone lets go
 * of the lock, which happens after two minutes without a request at the earliest.
 */
const LOCKED_POLL_MS = 60_000;

/**
 * A phone at the end still asks, as seldom as a locked one: the organizers may move the team back
 * or restart the game, and the phone has to follow. It has nothing to read meanwhile, so a minute
 * is soon enough, and a team that finished costs the server half as much as one playing.
 */
const FINISHED_POLL_MS = LOCKED_POLL_MS;

const refetchInterval = (view: PlayerView | null | undefined) =>
  view == null
    ? false
    : view.status === 'finished'
      ? FINISHED_POLL_MS
      : view.status === 'locked'
        ? LOCKED_POLL_MS
        : PLAYER_POLL_MS;

/** After a failed request (no signal in the field) the next try comes soon. */
const RETRY_MS = 10_000;

type PollState<T> = {
  readonly status: 'pending' | 'error' | 'success';
  readonly data: T | undefined;
  readonly dataUpdatedAt: number;
  readonly errorUpdatedAt: number;
};

/** The jittered delay of the team's next poll, or false when it does not poll. */
const statePoll = (state: PollState<PlayerView | null>) => {
  const interval = state.status === 'error' ? RETRY_MS : refetchInterval(state.data);
  return interval === false ? false : jittered(interval, pollSeed(state));
};

/** The same delay the query runs on, as the span the waiting screen shows. */
const nextCheck = (state: PollState<unknown>, delay: number | false): NextCheck | undefined => {
  if (delay === false) {
    return undefined;
  }

  const from = pollSeed(state);
  return { from, at: from + delay };
};

/** The jittered delay of the intro's next poll, or false once the teams can log in. */
const introPoll = (state: PollState<{ readonly started: boolean; readonly closed: boolean }>) =>
  state.data !== undefined && (!state.data.started || state.data.closed)
    ? jittered(PLAYER_POLL_MS, pollSeed(state))
    : false;

/**
 * Turning a page asks the server again when its last answer is older than this, so a paused game
 * stops a team in the middle of a text, not only at the next poll. Paging quickly through a text
 * does not send a request per page.
 */
const PAGE_CHECK_MS = 3_000;

const isView = (value: unknown): value is PlayerView =>
  typeof value === 'object' && value !== null && 'revision' in value && 'team' in value;

/** The team's state, or null when the device is not logged in. */
const fetchState = (options?: { readonly signal?: AbortSignal; readonly timeoutMs?: number }) =>
  api((client) => client.player.state(), options).catch((error: unknown) => {
    if (isApiError(error, 'Unauthorized')) {
      return null;
    }

    throw error;
  });

/**
 * Phones of an earlier build kept reading times to send in the browser's storage; they are
 * measured by chapters on the server now, so that queue is cleared once and never sent.
 */
const OLD_READING_QUEUE = 'story-time-queue';

export const PlayerPage = () => {
  React.useEffect(() => {
    try {
      localStorage.removeItem(OLD_READING_QUEUE);
    } catch {
      // Storage may be blocked; there is nothing to clear then.
    }
  }, []);
  const queryClient = useQueryClient();
  const search = useSearch({ from: '/' });
  const navigate = useNavigate();
  // Login code of another team scanned mid-game; kept while the dialog animates out.
  const [switchCode, setSwitchCode] = React.useState<string>();
  const [switchOpen, setSwitchOpen] = React.useState(false);
  // A locked phone may scan another team's login code, when it joined the wrong team by mistake.
  const [lockedScan, setLockedScan] = React.useState(false);

  const state = useQuery({
    queryKey: STATE_KEY,
    queryFn: ({ signal }) => fetchState({ signal }),
    refetchInterval: (query) => statePoll(query.state),
    // A poll that left before a move and arrives after it carries the team's old revision; it must
    // not take the screen back. Being logged out (null) or in is not a move and always applies.
    structuralSharing: (old: unknown, next: unknown) =>
      isView(old) && isView(next) && next.team.id === old.team.id && next.revision < old.revision
        ? old
        : next,
  });
  const view = state.data;
  // The scanner of a locked phone belongs to that wait: once the phone plays, or the game is
  // paused, it is closed, so a later lock opens on the explanation again.
  if (lockedScan && view?.status !== 'locked') {
    setLockedScan(false);
  }

  // A new deploy reaches a phone that kept the game open when the team moves on, or when the
  // player comes back to the game: moments that do not interrupt reading. The segment is in the
  // URL, so the reload opens the same place. (An answer the page cannot read reloads it at once,
  // see `api`.)
  const shownRevision = view?.revision;
  React.useEffect(() => {
    if (shownRevision !== undefined) {
      reloadIfOutdated();
    }
  }, [shownRevision]);
  React.useEffect(() => {
    // The build the API runs is known only from an answer given after the phone woke up, so the
    // check waits for the state asked for on return (joining the refetch already under way).
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void queryClient
          .refetchQueries({ queryKey: STATE_KEY }, { cancelRefetch: false })
          .finally(reloadIfOutdated);
      }
    };

    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [queryClient]);

  // A request already in flight is enough; it is not cancelled for a new one.
  const checkOnPage = () => {
    if (!state.isFetching && Date.now() - state.dataUpdatedAt > PAGE_CHECK_MS) {
      void state.refetch({ cancelRefetch: false });
    }
  };

  // A poll still in flight would overwrite the move's result when it lands; it is dropped first.
  const onResult = async (next: PlayerView) => {
    await queryClient.cancelQueries({ queryKey: STATE_KEY });
    queryClient.setQueryData(STATE_KEY, next);
  };

  const onError = (error: unknown) => {
    playerToast.error(errorMessage(error));
    if (
      isApiError(error, 'RevisionConflict') ||
      isApiError(error, 'InvalidMove') ||
      isApiError(error, 'GameClosed') ||
      isApiError(error, 'DeviceLocked')
    ) {
      void queryClient.invalidateQueries({ queryKey: STATE_KEY });
    }

    // The intro shows a game not started or closed in place of the scanner.
    if (isApiError(error, 'GameClosed') || isApiError(error, 'GameNotStarted')) {
      void queryClient.invalidateQueries({ queryKey: INTRO_KEY });
    }
  };

  const onLogin = (next: PlayerView) => {
    void onResult(next);
    setLockedScan(false);
    // A locked phone says why on its screen; the toast names the team it joined all the same.
    if (next.status === 'locked') {
      playerToast.info(next.loginMessages.loggedIn);
    } else {
      playerToast.success(next.loginMessages.loggedIn);
    }
  };

  // A login is tried once more after a transient failure, with the same attempt id: if the first
  // one reached the server and only its answer got lost, the server replaces its session, which
  // would otherwise hold the team's lock against this very phone.
  const login = useMutation({
    mutationFn: ({ code, attempt }: { readonly code: string; readonly attempt: string }) =>
      api((client) => client.player.login({ payload: { code, attempt } }), {
        timeoutMs: MOVE_TIMEOUT_MS,
      }),
    retry: (failures, error) => failures < 1 && isTransient(error),
    retryDelay,
    networkMode: 'always',
    onError,
  });
  const choose = useMutation({
    mutationFn: ({ index, revision }: { readonly index: number; readonly revision: number }) =>
      sendMove({
        send: (timeoutMs) =>
          api(
            (client) => client.player.choose({ payload: { index, expectedRevision: revision } }),
            { timeoutMs },
          ),
        fetchState: (timeoutMs) => fetchState({ timeoutMs }),
        expectedRevision: revision,
      }),
    networkMode: 'always',
    onSuccess: (next) => void onResult(next),
    onError,
  });
  const scan = useMutation({
    mutationFn: ({ code, revision }: { readonly code: string; readonly revision: number }) =>
      sendMove({
        send: (timeoutMs) =>
          api((client) => client.player.scan({ payload: { code, expectedRevision: revision } }), {
            timeoutMs,
          }),
        fetchState: (timeoutMs) => fetchState({ timeoutMs }),
        expectedRevision: revision,
      }),
    networkMode: 'always',
    onError,
  });

  /**
   * A scanned code taken by the game is shown with a check mark, and the game moves on only after
   * it; one refused (the mutation reports why) is shown with an exclamation mark.
   */
  const answer = async <T,>(
    pending: Promise<T>,
    apply: (result: T) => void,
  ): Promise<ScanOutcome> => {
    try {
      const result = await pending;
      setTimeout(() => apply(result), ACCEPTED_MS);
      return 'accepted';
    } catch {
      return 'rejected';
    }
  };

  const onCode = (code: string): ScanOutcome | Promise<ScanOutcome> => {
    if (view == null) {
      return answer(login.mutateAsync({ code, attempt: crypto.randomUUID() }), onLogin);
    }

    const parsed = parseQr(code);
    if (parsed?.kind !== 'T') {
      return answer(
        scan.mutateAsync({ code, revision: view.revision }),
        (next) => void onResult(next),
      );
    }

    // A login code switches the device to that team, but only after asking: a stray card of
    // another team must not move a player over by accident.
    if (parsed.id === view.team.id) {
      playerToast.info(view.loginMessages.sameTeam);
      return 'rejected';
    }

    setSwitchCode(code);
    setSwitchOpen(true);
    return undefined;
  };

  // A locked phone plays no moves: only another team's login code means something to it.
  const onLockedCode = (code: string): ScanOutcome | Promise<ScanOutcome> => {
    const parsed = parseQr(code);
    if (parsed?.kind !== 'T') {
      playerToast.error('Naskenujte přihlašovací kód týmu.');
      return 'rejected';
    }

    // The story's „Už hrajete za tým…“ would be wrong here: the phone is logged in, but waits.
    if (view != null && parsed.id === view.team.id) {
      playerToast.info(`K\u00a0týmu ${view.team.name} už je tento telefon přihlášený.`);
      return 'rejected';
    }

    return onCode(code);
  };

  // The slide button is the confirmation, so a choice is sent right away.
  const pick = (choice: { readonly index: number }) => {
    if (view != null) {
      choose.mutate({ index: choice.index, revision: view.revision });
    }
  };

  const busy = login.isPending || choose.isPending || scan.isPending;

  if (state.isPending) {
    return (
      <main className={PAGE}>
        <PlayerFrame>
          <Centered>
            <IconLoader2 className='size-6 animate-spin' />
          </Centered>
        </PlayerFrame>
      </main>
    );
  }

  // The last state is kept while the server cannot be reached; the bar says so instead of the
  // game pretending that nothing happened.
  const aside =
    view != null &&
    (busy ? (
      <IconLoader2 className='size-4 animate-spin' />
    ) : state.isError ? (
      <span className='flex items-center gap-1 text-destructive' role='status'>
        <IconWifiOff className='size-4' aria-hidden />
        <span className='sr-only'>{errorMessage(state.error)}</span>
      </span>
    ) : undefined);

  // Without a state to show (the first load failed) the device may well be logged in: the login
  // screen would be wrong, so the problem is shown with a way to try again.
  if (view === undefined && state.isError) {
    return (
      <main className={PAGE}>
        <PlayerFrame>
          <Centered>
            <Problem message={errorMessage(state.error)} onRetry={() => void state.refetch()} />
          </Centered>
        </PlayerFrame>
      </main>
    );
  }

  return (
    <main className={PAGE}>
      {view == null ? (
        <Intro
          onCode={onCode}
          busy={busy}
          initialIndex={search.revision === undefined ? (search.segment ?? 0) : 0}
          onIndexChange={(segment) =>
            void navigate({ to: '/', search: { segment }, replace: true })
          }
        />
      ) : view.status === 'closed' ? (
        // The node is gone from the screen: a paused game is not read on. The page polls and
        // opens the team's screen again once the game runs.
        <WaitingScreen
          message={CLOSED_TEXT}
          aside={aside}
          nextCheck={nextCheck(state, statePoll(state))}
        />
      ) : view.status === 'locked' && lockedScan ? (
        <PlayerFrame onBack={() => setLockedScan(false)} aside={aside}>
          <article className='screen-fade-in flex flex-1 flex-col gap-6'>
            <ScanScreen
              title='Přihlásit jiný tým'
              text='Naskenujte přihlašovací kód svého týmu.'
              onCode={onLockedCode}
              busy={busy}
            />
          </article>
        </PlayerFrame>
      ) : view.status === 'locked' ? (
        // Another phone of the team holds the lock; this one asks now and then whether it is free.
        <WaitingScreen
          message={lockedText(view.team.name)}
          aside={aside}
          nextCheck={nextCheck(state, statePoll(state))}
          countdown
          offline={state.fetchStatus === 'paused'}
          action={
            <ActionButton
              iconSide='start'
              icon={<IconQrcode className='size-5' />}
              onClick={() => setLockedScan(true)}
            >
              Přihlásit jiný tým
            </ActionButton>
          }
        />
      ) : view.status === 'not-ready' || view.node === undefined ? (
        <WaitingScreen
          message={NOT_STARTED_TEXT}
          aside={aside}
          nextCheck={nextCheck(state, statePoll(state))}
        />
      ) : (
        <NodeSegments
          node={view.node}
          revision={view.revision}
          visitScope={`team-${view.team.id}`}
          aside={aside}
          busy={busy}
          onCode={onCode}
          onPick={pick}
          // The segment in the URL belongs to one revision; after a move the node opens at its start.
          initialIndex={search.revision === view.revision ? (search.segment ?? 0) : 0}
          onIndexChange={(segment) => {
            checkOnPage();
            void navigate({ to: '/', search: { revision: view.revision, segment }, replace: true });
          }}
        />
      )}

      <ConfirmDialog
        open={switchOpen}
        onOpenChange={setSwitchOpen}
        title={view?.loginMessages.switchTitle ?? ''}
        confirmLabel={view?.loginMessages.switchConfirm ?? ''}
        cancelLabel={view?.loginMessages.switchCancel ?? ''}
        onConfirm={() => {
          if (switchCode !== undefined) {
            login.mutate(
              { code: switchCode, attempt: crypto.randomUUID() },
              { onSuccess: onLogin },
            );
          }
        }}
      >
        {view?.loginMessages.switchText}
      </ConfirmDialog>
    </main>
  );
};

const PAGE = 'player-page flex min-h-dvh flex-col font-story';

const Centered = ({ children }: { readonly children: React.ReactNode }) => (
  <div className='flex min-h-[60dvh] flex-1 items-center justify-center'>{children}</div>
);

/** A request that did not go through, with the button to send it again. */
const Problem = ({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) => (
  <div className='flex w-full flex-col items-center gap-6'>
    <p className='text-center text-balance' role='alert'>
      {message}
    </p>
    <ActionButton icon={<IconRefresh className='size-5' />} onClick={onRetry}>
      Zkusit znovu
    </ActionButton>
  </div>
);

/**
 * Before login: the story's intro, the same for every team, and after it the scanner like at the
 * end of any node. Scanning a team's code logs the device in.
 */
const Intro = ({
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
    queryKey: INTRO_KEY,
    queryFn: ({ signal }) => api((client) => client.player.intro(), { signal }),
    // The story changes only with a deploy; only a game the teams cannot log in to yet is asked
    // again, until they can.
    staleTime: Infinity,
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

  const { started, closed, ...content } = intro.data;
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
      node={{
        ...content,
        id: 'intro',
        type: 'passage',
        choices: [],
        scan: true,
        timeStops: false,
      }}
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
