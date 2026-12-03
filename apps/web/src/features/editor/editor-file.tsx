import {
  IconAlertTriangle,
  IconChevronDown,
  IconCircleCheck,
  IconCircleDot,
  IconFileDownload,
  IconFile,
  IconFilePlus,
  IconFolderOpen,
  IconCopyPlus,
  IconLoader2,
} from '@tabler/icons-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ToolbarMenu } from '@/features/story/graph-toolbar';

import type { Draft } from './draft';
import { draftFileText } from './draft-edit';
import {
  askToWrite,
  createDraftFile,
  draftOfText,
  externalChange,
  mayWrite,
  openDraftFile,
  readDraft,
  recallFile,
  rememberFile,
  sameStamp,
  saveDraftAs,
  stampOf,
  supportsFiles,
  writeDraft,
  type FileStamp,
  type OpenedDraft,
} from './draft-file';
import { forgetViewport } from './editor-view';

/** How long the editor waits after a change before saving, in ms. */
const SAVE_DELAY = 500;

/** How often the file is looked at for a change by another program while the page is shown, in ms. */
const WATCH_INTERVAL = 1000;

/** How many looks in a row the file may hold no draft before the editor says so. */
const BROKEN_LOOKS = 2;

/** How long „Načteno ze souboru“ stays after the file was loaded, in ms. */
const LOADED_SHOWN = 2500;

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'failed' | 'loaded';

const SAVE_TEXT: Readonly<Record<SaveState, string>> = {
  saved: 'Uloženo',
  unsaved: 'Neuloženo',
  saving: 'Ukládám…',
  failed: 'Uložení selhalo',
  loaded: 'Načteno ze souboru',
};

/** Each state's icon, in place of its text; the text is its tooltip and what screen readers say. */
const SAVE_ICON: Readonly<Record<SaveState, React.ReactNode>> = {
  saved: <IconCircleCheck />,
  unsaved: <IconCircleDot />,
  saving: <IconLoader2 className='animate-spin' />,
  failed: <IconAlertTriangle className='text-destructive' />,
  loaded: <IconFileDownload />,
};

/** How saving stands, as an icon with its text as the tooltip; said aloud as it changes. */
export const SaveStateIcon = ({ state }: { readonly state: SaveState }) => (
  <span
    aria-live='polite'
    title={SAVE_TEXT[state]}
    className='flex shrink-0 items-center [&_svg]:size-4'
  >
    <span aria-hidden>{SAVE_ICON[state]}</span>
    <span className='sr-only'>{SAVE_TEXT[state]}</span>
  </span>
);

/**
 * Why saving waits for the author: the file changed while the editor had a change not written
 * yet, or the file holds no draft.
 */
export type FileIssue = 'conflict' | 'broken';

export interface DraftFile {
  readonly state: SaveState;
  readonly issue: FileIssue | undefined;
  /** Takes the draft from the file, dropping the editor's change not written yet. */
  readonly loadFromDisk: () => void;
  /** Writes the editor's draft over what another program left in the file. */
  readonly overwrite: () => void;
  /** Why the last write failed, in the author's language; undefined while writes go through. */
  readonly failure: string | undefined;
  /**
   * Writes what is not written yet, before another file is opened: done, waiting for the author
   * to choose (the file changed meanwhile or holds no draft), or failed.
   */
  readonly flush: () => Promise<FlushResult>;
  /** Whether the last write failed as the browser does not let the editor write the file yet. */
  readonly needsPermission: boolean;
  /** Asks the author to let the editor write the file, and writes it when allowed; needs a click. */
  readonly allowWrite: () => void;
}

/** How `flush` ended; the issue bar says why when it is not done. */
export type FlushResult = 'done' | 'waiting' | 'failed';

/** What a look at the file found: nothing new, no draft, a draft taken in, or one to choose. */
type LookResult = 'same' | 'broken' | 'loaded' | 'conflict';

/** How a write ended: written, nothing to write, stopped by what a look found, or failed. */
type SaveResult = 'written' | 'unchanged' | Exclude<LookResult, 'same'> | 'failed';

/**
 * How a write may go: past what another program wrote, even with nothing new to write, and
 * without saying „Ukládám…“, for a write tried again after it failed.
 */
interface SaveOptions {
  readonly force?: boolean;
  readonly always?: boolean;
  readonly quiet?: boolean;
}

/**
 * Keeps the draft and its file in step: writes a change a moment after it is made, and takes in
 * what another program writes into the file, unless the editor has a change of its own not
 * written yet; then the author chooses.
 */
export const useDraftFile = (
  file: OpenedDraft,
  draft: Draft,
  /** Puts a draft read from the file in place, as one step of the history. */
  onLoad: (draft: Draft) => void,
): DraftFile => {
  const { handle } = file;
  const [state, setState] = React.useState<SaveState>('saved');
  const [issue, setIssue] = React.useState<FileIssue>();
  const [failure, setFailure] = React.useState<string>();
  const [needsPermission, setNeedsPermission] = React.useState(false);
  /** Whether the last write failed, to be tried again by the periodic look. */
  const failed = React.useRef(false);
  /** The draft the file holds, as far as the editor knows. */
  const saved = React.useRef(file.draft);
  /** What the file was like when the editor last read or wrote it. */
  const stamp = React.useRef<FileStamp>(file.stamp);
  /** The draft shown now, for the checks that run outside of rendering. */
  const current = React.useRef(draft);
  /** A draft another program wrote while the editor had a change of its own. */
  const pending = React.useRef<Draft>(undefined);
  /** How many looks in a row found no draft in the file. */
  const brokenLooks = React.useRef(0);
  /** One read or write of the file at a time. */
  const busy = React.useRef<Promise<void>>(Promise.resolve());
  const issueRef = React.useRef(issue);
  // Kept in step with what is rendered, for the checks and writes that run in between.
  React.useLayoutEffect(() => {
    current.current = draft;
    issueRef.current = issue;
  });
  const loadedTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);

  const serially = React.useCallback((run: () => Promise<void>) => {
    const next = busy.current.then(run, run);
    busy.current = next.catch(() => {});
    return next;
  }, []);

  const showLoaded = React.useCallback(() => {
    setState('loaded');
    clearTimeout(loadedTimer.current);
    loadedTimer.current = setTimeout(() => {
      setState((now) => (now === 'loaded' ? 'saved' : now));
    }, LOADED_SHOWN);
  }, []);

  const take = React.useCallback(
    (taken: Draft) => {
      saved.current = taken;
      pending.current = undefined;
      setIssue(undefined);
      onLoad(taken);
      showLoaded();
    },
    [onLoad, showLoaded],
  );

  /** Looks whether another program changed the file and acts on it. */
  const look = React.useCallback(async (): Promise<LookResult> => {
    const found = await handle.getFile();
    const now = stampOf(found);
    if (sameStamp(now, stamp.current)) {
      return 'same';
    }

    const read = draftOfText(await found.text());
    const local = current.current === saved.current ? 'saved' : 'unsaved';
    const action = externalChange(
      local,
      read === undefined ? { kind: 'broken' } : { kind: 'draft', draft: read },
    );
    if (action === 'broken' || read === undefined) {
      // Another program may be just writing it: looked at again before the editor says so.
      brokenLooks.current += 1;
      if (brokenLooks.current >= BROKEN_LOOKS) {
        setIssue('broken');
      }

      return 'broken';
    }

    brokenLooks.current = 0;
    stamp.current = now;
    // The file reads as a draft again: whatever follows, it is no longer broken, so the bar goes
    // and writing resumes, even when the file is back at exactly what the editor last wrote.
    setIssue((issueNow) => (issueNow === 'broken' ? undefined : issueNow));
    // Written again as it was, e.g. by a sync or a program that saved it unchanged: nothing to take.
    if (draftFileText(read) === draftFileText(saved.current)) {
      return 'same';
    }

    if (action === 'load') {
      take(read);
      return 'loaded';
    }

    pending.current = read;
    setIssue('conflict');
    return 'conflict';
  }, [handle, take]);

  /** Writes the draft, unless another program changed the file since the editor knew it. */
  const save = React.useCallback(
    (toSave: Draft, { force = false, always = false, quiet = false }: SaveOptions = {}) => {
      let result: SaveResult = 'unchanged';
      return serially(async () => {
        if (toSave === saved.current && !always) {
          return;
        }

        // A look queued before this write found the file changed under a change of the editor's:
        // the author chooses first, even though the file looks the same to this write now.
        if (!force && pending.current !== undefined) {
          result = 'conflict';
          return;
        }

        if (!quiet) {
          setState('saving');
        }

        try {
          const found = force ? 'same' : await look();
          if (found !== 'same') {
            // A change by another program came first; `look` decided what follows.
            result = found;
            setState((now) => (now === 'saving' ? 'unsaved' : now));
            return;
          }

          stamp.current = await writeDraft(handle, toSave);
          saved.current = toSave;
          brokenLooks.current = 0;
          result = 'written';
          failed.current = false;
          setFailure(undefined);
          setNeedsPermission(false);
          setState(current.current === toSave ? 'saved' : 'unsaved');
        } catch (error) {
          result = 'failed';
          failed.current = true;
          setFailure(failureText(error));
          setNeedsPermission(
            error instanceof DOMException &&
              (error.name === 'NotAllowedError' || error.name === 'SecurityError'),
          );
          setState('failed');
        }
      }).then(() => result);
    },
    [handle, look, serially],
  );

  // A change is written a moment after it is made; not while the author is to choose.
  React.useEffect(() => {
    // Back at what the file holds, as by an undo before the write: nothing is left to write.
    if (draft === saved.current) {
      setState((now) => (now === 'unsaved' ? 'saved' : now));
      return undefined;
    }

    setState('unsaved');
    if (issue !== undefined) {
      return undefined;
    }

    const timer = setTimeout(() => {
      void save(draft);
    }, SAVE_DELAY);
    return () => {
      clearTimeout(timer);
    };
  }, [draft, issue, save]);

  // A write to a file does not outlive the page, so a page left with a change asks first.
  React.useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (current.current !== saved.current) {
        event.preventDefault();
      }
    };

    window.addEventListener('beforeunload', leave);
    return () => {
      window.removeEventListener('beforeunload', leave);
    };
  }, []);

  // Leaving the editor writes first (the page's blocker flushes); this is the safeguard for
  // anything else that takes the editor away with a change waiting for its moment.
  React.useEffect(
    () => () => {
      if (current.current !== saved.current && issueRef.current === undefined) {
        void save(current.current);
      }
    },
    [save],
  );

  // Changes by another program: looked for each second while the page is shown, on coming back to
  // it, and at once where the browser reports them.
  React.useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') {
        return;
      }

      // A write that failed is tried again, without a word until it goes through; with nothing
      // left to write, as after an undo back to what the file holds, it is over.
      if (failed.current && current.current === saved.current) {
        failed.current = false;
        setFailure(undefined);
        setNeedsPermission(false);
        setState((now) => (now === 'failed' ? 'saved' : now));
      } else if (failed.current && issueRef.current === undefined) {
        void save(current.current, { quiet: true });
        return;
      }

      void serially(async () => {
        try {
          await look();
          // A look that failed before, as while a sync tool held the file, is over once one goes
          // through; a write that failed is cleared only by a write.
          if (!failed.current) {
            setFailure(undefined);
            setState((now) => {
              if (now !== 'failed') {
                return now;
              }

              return current.current === saved.current ? 'saved' : 'unsaved';
            });
          }
        } catch (error) {
          // Said in the bar at once, as a file gone or held, not only once a change fails to go in.
          setFailure(failureText(error));
          setState('failed');
        }
      });
    };

    const timer = setInterval(check, WATCH_INTERVAL);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    let observer: FileSystemObserver | undefined;
    if (typeof FileSystemObserver === 'function') {
      try {
        observer = new FileSystemObserver(check);
        observer.observe(handle).catch(() => {});
      } catch {
        observer = undefined;
      }
    }

    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      observer?.disconnect();
    };
  }, [handle, look, save, serially]);

  React.useEffect(
    () => () => {
      clearTimeout(loadedTimer.current);
    },
    [],
  );

  return {
    state,
    issue,
    failure,
    loadFromDisk: () => {
      const read = pending.current;
      if (read !== undefined) {
        take(read);
      }
    },
    overwrite: () => {
      pending.current = undefined;
      brokenLooks.current = 0;
      setIssue(undefined);
      // Written even when the editor has nothing new: the file holds something else now.
      void serially(async () => {
        try {
          stamp.current = stampOf(await handle.getFile());
        } catch {
          // The file is gone or cannot be read: the write below fails and says why.
        }
      }).then(() => save(current.current, { force: true, always: true }));
    },
    flush: async () => {
      // Nothing of the editor's to lose: another file may open, whatever the bar says.
      if (current.current === saved.current) {
        return 'done';
      }

      if (issueRef.current !== undefined) {
        return 'waiting';
      }

      const result = await save(current.current);
      // The author is to see why the other file did not open, not only after more looks.
      if (result === 'broken') {
        setIssue('broken');
      }

      if (result === 'written' || result === 'unchanged') {
        return 'done';
      }

      return result === 'failed' ? 'failed' : 'waiting';
    },
    needsPermission,
    allowWrite: () => {
      void askToWrite(handle)
        .catch(() => false)
        .then((allowed) => {
          if (allowed) {
            void save(current.current, { always: true });
          }
        });
    },
  };
};

/** What the author chose to do with the files. */
export interface FileActions {
  readonly onNew: () => void;
  readonly onOpen: () => void;
  readonly onSaveAs: () => void;
}

/**
 * The menu of the draft's files: a new one, another one, or the draft as a new version. Bringing a
 * diagram or another draft into this file is the toolbar's „Import“.
 */
export const FileMenu = ({
  name,
  onNew,
  onOpen,
  onSaveAs,
}: FileActions & { readonly name: string }) => (
  <ToolbarMenu>
    <DropdownMenuTrigger asChild>
      <Button variant='ghost' size='sm'>
        <IconFile /> Soubor <IconChevronDown className='opacity-60' />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align='start' className='w-72'>
      <DropdownMenuItem onSelect={onNew}>
        <IconFilePlus /> Nový koncept…
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onOpen}>
        <IconFolderOpen /> Otevřít koncept…
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onSaveAs}>
        <IconCopyPlus />
        <span className='flex flex-col'>
          Uložit jako novou verzi…
          <span className='text-xs text-muted-foreground'>
            Kopie vedle {name}; dál se píše do ní
          </span>
        </span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </ToolbarMenu>
);

/** What to say and offer when saving waits for the author. */
export const FileIssueBar = ({
  issue,
  failure,
  needsPermission,
  onLoad,
  onOverwrite,
  onSaveAs,
  onAllowWrite,
}: {
  readonly issue: FileIssue | undefined;
  readonly failure: string | undefined;
  /** The write failed as the browser does not let the editor write yet; a click may ask it. */
  readonly needsPermission: boolean;
  readonly onLoad: () => void;
  readonly onOverwrite: () => void;
  readonly onSaveAs: () => void;
  readonly onAllowWrite: () => void;
}) => {
  // A write that failed comes first: the change is in the editor only, and is lost with the page.
  if (failure !== undefined && issue === undefined) {
    return (
      <div
        role='alert'
        className='flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-destructive/10 px-4 py-1.5 text-sm text-destructive'
      >
        <span>
          {needsPermission
            ? 'Prohlížeč editoru zatím nedovolil do souboru zapisovat. Povolte zápis, nebo koncept uložte do nového souboru.'
            : `Koncept se do souboru nepodařilo zapsat: ${failure} Editor to zkouší znovu; koncept zachráníte uložením do nového souboru.`}
        </span>
        <span className='ml-auto flex gap-1'>
          {needsPermission && (
            <Button size='sm' onClick={onAllowWrite}>
              Povolit zápis
            </Button>
          )}
          <Button size='sm' variant='outline' onClick={onSaveAs}>
            Uložit jako novou verzi…
          </Button>
        </span>
      </div>
    );
  }

  if (issue === undefined) {
    return null;
  }

  return (
    <div
      role='alert'
      className='flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-amber-100 px-4 py-1.5 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100'
    >
      <span>
        {issue === 'conflict'
          ? 'Soubor se změnil mimo editor, zatímco tu byla neuložená změna. Ukládání čeká.'
          : 'Soubor nemá tvar konceptu, nejspíš ho upravuje jiný program. Ukládání čeká.'}
      </span>
      <span className='ml-auto flex gap-1'>
        {issue === 'conflict' && (
          <Button size='sm' variant='outline' onClick={onLoad}>
            Načíst ze souboru
          </Button>
        )}
        <Button size='sm' variant='outline' onClick={onOverwrite}>
          Přepsat mým konceptem
        </Button>
      </span>
    </div>
  );
};

/** What the browser's errors with files mean, in the author's language, by their name. */
const FILE_FAILURE: Readonly<Record<string, string>> = {
  NotFoundError: 'Soubor na disku už není, nejspíš byl přesunut nebo smazán.',
  NotAllowedError: 'Prohlížeč k souboru nepovolil přístup.',
  NotReadableError: 'Soubor teď nejde přečíst, možná ho drží jiný program.',
  NoModificationAllowedError: 'Do souboru teď nejde zapisovat.',
  QuotaExceededError: 'Na disku není dost místa.',
  // The browser shows a file picker only right after a click; a slow write before it uses that up.
  SecurityError: 'Prohlížeč okno pro výběr souboru neotevřel. Klikněte prosím znovu.',
};

/**
 * Says why something went wrong, in the author's language: the browser's messages are in English,
 * the editor's own errors already say it.
 */
const failureText = (error: unknown) => {
  if (error instanceof DOMException) {
    return FILE_FAILURE[error.name] ?? 'Se souborem se nepodařilo pracovat.';
  }

  return error instanceof Error ? error.message : 'Se souborem se nepodařilo pracovat.';
};

/** The file chosen, with the ways to pick or make one. */
export const useFileChoice = () => {
  const [file, setFile] = React.useState<OpenedDraft>();
  /** Counts the files opened, so each one gets an editor of its own. */
  const [opened, setOpened] = React.useState(0);
  const [error, setError] = React.useState<string>();
  /** The file open last time, offered to go on in. */
  const [last, setLast] = React.useState<FileSystemFileHandle>();
  const [checking, setChecking] = React.useState(true);

  const use = React.useCallback((chosen: OpenedDraft | undefined) => {
    if (chosen === undefined) {
      return;
    }

    setError(undefined);
    setFile(chosen);
    setOpened((count) => count + 1);
    void rememberFile(chosen.handle);
  }, []);

  const attempt = React.useCallback(
    async (run: () => Promise<OpenedDraft | undefined>, fresh = false) => {
      // What went wrong before is no longer the news.
      setError(undefined);
      try {
        const chosen = await run();
        // Another draft lies elsewhere: it is fitted in whole, not shown where the last one was.
        if (fresh && chosen !== undefined) {
          forgetViewport();
        }

        use(chosen);
      } catch (failure) {
        setError(failureText(failure));
      }
    },
    [use],
  );

  // The file open last time comes back at once when the browser still lets the editor write it.
  React.useEffect(() => {
    let left = false;
    void (async () => {
      const recalled = supportsFiles() ? await recallFile() : undefined;
      if (left) {
        return;
      }

      if (recalled === undefined) {
        setChecking(false);
        return;
      }

      try {
        if (await mayWrite(recalled)) {
          const read = await readDraft(recalled);
          if (!left) {
            setFile({ handle: recalled, ...read });
          }
        } else if (!left) {
          setLast(recalled);
        }
      } catch (failure) {
        // A file moved, gone, or being written by another program: offered again, with why.
        if (!left) {
          setLast(recalled);
          setError(failureText(failure));
        }
      } finally {
        if (!left) {
          setChecking(false);
        }
      }
    })();

    return () => {
      left = true;
    };
  }, []);

  return {
    file,
    opened,
    error,
    last,
    checking,
    create: () => attempt(createDraftFile, true),
    open: () => attempt(openDraftFile, true),
    saveAs: (draft: Draft, current: FileSystemFileHandle) =>
      attempt(() => saveDraftAs(draft, current)),
    goOn: (handle: FileSystemFileHandle) =>
      attempt(async () => {
        if (!(await askToWrite(handle))) {
          throw new DOMException('Write not allowed', 'NotAllowedError');
        }

        return { handle, ...(await readDraft(handle)) };
      }),
  };
};

/** Before a file is open: start a new draft, open one, or go on in the last one. */
export const FileStart = ({
  error,
  last,
  checking,
  onNew,
  onOpen,
  onGoOn,
}: {
  readonly error: string | undefined;
  readonly last: FileSystemFileHandle | undefined;
  readonly checking: boolean;
  readonly onNew: () => void;
  readonly onOpen: () => void;
  readonly onGoOn: (handle: FileSystemFileHandle) => void;
}) => {
  if (!supportsFiles()) {
    return (
      <div className='mx-auto max-w-prose p-8 text-sm'>
        <h1 className='mb-2 text-lg font-semibold'>Editor potřebuje Chrome</h1>
        <p className='text-muted-foreground'>
          Editor ukládá koncept přímo do souboru na disku. To umí jen prohlížeče na Chromiu: Chrome,
          Edge, Arc a podobné. Safari ani Firefox to neumí.
        </p>
      </div>
    );
  }

  if (checking) {
    return <IconLoader2 className='m-8 size-6 animate-spin' />;
  }

  return (
    <div className='mx-auto flex max-w-prose flex-col gap-4 p-8 text-sm'>
      <div>
        <h1 className='mb-2 text-lg font-semibold'>Koncept příběhu</h1>
        <p className='text-muted-foreground'>
          Editor ukládá koncept průběžně do souboru na vašem disku. Založte nový, nebo otevřete
          existující soubor JSON. Diagram Mermaid pak do konceptu načtete přes Import v liště.
        </p>
      </div>
      <div className='flex flex-wrap gap-2'>
        {last !== undefined && (
          <Button
            onClick={() => {
              onGoOn(last);
            }}
          >
            <IconFile /> Pokračovat v {last.name}
          </Button>
        )}
        <Button variant={last === undefined ? 'default' : 'outline'} onClick={onNew}>
          <IconFilePlus /> Nový koncept…
        </Button>
        <Button variant='outline' onClick={onOpen}>
          <IconFolderOpen /> Otevřít koncept…
        </Button>
      </div>
      {error !== undefined && <p className='text-destructive'>{error}</p>}
    </div>
  );
};
