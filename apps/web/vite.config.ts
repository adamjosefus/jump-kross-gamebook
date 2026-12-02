import { execSync } from 'node:child_process';
import path from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';

type ApiServer = Pick<
  typeof import('@gamebook/api/server'),
  'toNodeHandler' | 'handlerFromEnv' | 'emptyMemoryData'
>;
interface LoadedApi {
  readonly handle: ReturnType<ApiServer['toNodeHandler']>;
  readonly dispose: () => Promise<void>;
}

/**
 * The packages' code the handler is built from. Other files there, such as the story editor's
 * draft, which the editor writes on every change, are no part of the game.
 */
const CODE_FILE = /\.[cm]?[jt]sx?$/;

/**
 * Serves `/api/*` in development with the same Web handler the Vercel function uses. A change in
 * the packages (the story, say) builds the handler again from the new code and reloads the open
 * pages. Without `DATABASE_URL` the data lives in memory, kept here so that it survives that;
 * it is gone only when the dev server restarts.
 */
const apiDevServer = (): Plugin => {
  // Lazily loaded once and dropped again on failure or a code change so the next request loads it
  // anew; a cache like this has to be reassigned.
  let api: Promise<LoadedApi> | undefined;
  let memory: ReturnType<ApiServer['emptyMemoryData']> | undefined;
  const load = async (server: ViteDevServer): Promise<LoadedApi> => {
    const env = {
      ...process.env,
      ...loadEnv(server.config.mode, path.resolve(import.meta.dirname, '../..'), ''),
      APP_VERSION: version,
    };
    // ssrLoadModule is untyped; the annotation pins the exports this plugin relies on.
    const loaded = await server.ssrLoadModule('@gamebook/api/server');
    const { toNodeHandler, handlerFromEnv, emptyMemoryData }: ApiServer = {
      toNodeHandler: loaded['toNodeHandler'],
      handlerFromEnv: loaded['handlerFromEnv'],
      emptyMemoryData: loaded['emptyMemoryData'],
    };
    // The kept data goes on; a collection the new code added since starts empty.
    memory = { ...emptyMemoryData(), ...memory };
    const { handler, dispose } = handlerFromEnv(env, memory);
    return { handle: toNodeHandler(handler), dispose };
  };

  return {
    name: 'gamebook-api',
    configureServer(server) {
      const packages = path.resolve(import.meta.dirname, '../../packages');
      server.watcher.add(packages);
      server.watcher.on('change', (file) => {
        // Only code changes what the game runs: the editor saving its draft, wherever the author
        // keeps it, reloads no page.
        if (
          !file.startsWith(`${packages}${path.sep}`) ||
          !CODE_FILE.test(file) ||
          api === undefined
        ) {
          return;
        }

        // The old one lets go of its database connections.
        void api.then((old) => old.dispose()).catch(() => undefined);
        api = undefined;
        server.environments.ssr.moduleGraph.invalidateAll();
        server.ws.send({ type: 'full-reload' });
      });
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) {
          return next();
        }

        api ??= load(server);
        api
          .then(({ handle }) => handle(req, res))
          .catch((error: unknown) => {
            // The client left, as a page does when it reloads: nobody waits for an answer, and
            // the error overlay would only cover the reloaded page.
            if (req.socket.destroyed) {
              return;
            }

            api = undefined;
            next(error);
          });
      });
    },
  };
};

const VERSION_FILE = 'app-version.txt';

/** The commit being built: Vercel names it, locally git does. */
const commitHash = () => {
  const vercel = process.env['VERCEL_GIT_COMMIT_SHA'];
  if (vercel !== undefined && vercel !== '') {
    return vercel.slice(0, 7);
  }

  try {
    return execSync('git rev-parse --short=7 HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
};

/** When and from what the app was built, as `yy-mm-hh-mm-hash` in Prague time. */
const appVersion = () => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Prague',
      year: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value]),
  );
  return `${parts['year']}-${parts['month']}-${parts['hour']}-${parts['minute']}-${commitHash()}`;
};

/** One version for the app and its API, so they agree on which build they are. */
const version = appVersion();

/**
 * Writes the version next to the build, where `scripts/build-vercel.ts` gives it to the API
 * function and then removes it from the static files.
 */
const versionFile = (): Plugin => ({
  name: 'gamebook-version',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: VERSION_FILE, source: version });
  },
});

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), tailwindcss(), apiDevServer(), versionFile()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  server: { host: true },
  build: {
    target: ['safari16.4', 'chrome111'],
    // The story editor, with CodeMirror and React Flow, is about 650 kB minified. It loads only when
    // an author opens it, so it is allowed; anything bigger still warns. The ELK layout engine,
    // about 1.6 MB, is no chunk: it is a Web Worker's script, loaded when a graph is laid out.
    chunkSizeWarningLimit: 800,
  },
});
