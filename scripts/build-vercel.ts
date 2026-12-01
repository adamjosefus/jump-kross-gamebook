/**
 * Builds the app in Vercel's Build Output API format, so the deployment does not depend on how
 * Vercel would compile a TypeScript workspace:
 *
 *   .vercel/output/static/          the SPA (apps/web/dist)
 *   .vercel/output/functions/api.func  one bundled Node function serving /api/*
 *   .vercel/output/config.json      routes: /api/* to the function, everything else to the SPA
 *
 * Hashed files in /assets are cached for a year; everything else is checked on every load.
 *
 * Every response carries X-Robots-Tag, so search engines and AI crawlers skip even files that have
 * no <meta name="robots"> of their own (API responses, images, the manifest).
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { build } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, '.vercel/output');
const fn = path.join(output, 'functions/api.func');

rmSync(output, { recursive: true, force: true });

// The web build's version; the API names it in every answer, so an open page notices a new deploy.
const versionFile = path.join(root, 'apps/web/dist/app-version.txt');
const appVersion = readFileSync(versionFile, 'utf8').trim();

await build({
  configFile: false,
  logLevel: 'warn',
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  build: {
    ssr: path.join(root, 'packages/api/src/server/vercel.ts'),
    outDir: fn,
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'index.mjs', format: 'es' } },
  },
  ssr: { noExternal: true, target: 'node' },
});

writeFileSync(
  path.join(fn, '.vc-config.json'),
  JSON.stringify(
    {
      runtime: 'nodejs22.x',
      // A new game resets every team in one transaction; well within this, and a hung database
      // call does not run up to the platform's limit.
      maxDuration: 30,
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
    },
    null,
    2,
  ),
);

mkdirSync(path.join(output, 'static'), { recursive: true });
cpSync(path.join(root, 'apps/web/dist'), path.join(output, 'static'), { recursive: true });
rmSync(path.join(output, 'static', path.basename(versionFile)));

writeFileSync(
  path.join(output, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        {
          src: '^/(.*)$',
          headers: {
            'X-Robots-Tag':
              'noindex, nofollow, noarchive, nosnippet, noimageindex, noai, noimageai',
          },
          continue: true,
        },
        // Built files carry a hash of their content in the name: a new version gets new names, so
        // a phone keeps them for a year without asking again. index.html, which names them, is
        // checked on every load (Vercel's default), so a new deploy always opens.
        {
          src: '^/assets/(.*)$',
          headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
          continue: true,
        },
        // The speed test's file is downloaded again and again to time it; no cache may answer.
        {
          src: '^/speedtest/sample\\.bin$',
          headers: { 'Cache-Control': 'no-store' },
          continue: true,
        },
        { src: '^/api/(.*)$', dest: '/api' },
        { handle: 'filesystem' },
        // A built file this deploy does not have (one of an older build, asked for by a page
        // opened before the deploy) is missing, not the app: index.html under the year-long
        // Cache-Control above would stay in the browser's cache even after a rollback.
        { src: '^/assets/', status: 404 },
        { src: '^/(.*)$', dest: '/index.html' },
      ],
    },
    null,
    2,
  ),
);

console.log(`Vercel output written to ${path.relative(root, output)}`);
