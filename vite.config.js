import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { validateClientEnv } from './scripts/validateClientEnv.js'
import { spaNotFoundPage } from './scripts/spaNotFound.js'
import { routeHeadsPlugin } from './scripts/routeHeads.js'
import { serviceWorkerPlugin } from './scripts/serviceWorker.js'
import { routeHeads, SITE_ORIGIN } from './src/utils/routeMeta'

// Vite 7's default browser targets, kept on Vite 8 (see build.target below).
const BROWSER_TARGETS = ['chrome107', 'edge107', 'firefox104', 'safari16']

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    // Fails the build on VITE_ values that are present but structurally wrong —
    // notably a value copied from a secrets UI's masked display. See the module
    // header for why a presence check cannot catch that.
    // `loadEnv` merges .env files with prefix-matching process.env, so this
    // covers local builds and Vercel's injected vars alike.
    validateClientEnv((mode) => loadEnv(mode, process.cwd(), 'VITE_')),
    // Emits dist/404.html (a copy of index.html) so an unknown path gets a real
    // 404 from Vercel and still boots the app, which renders its not-found page.
    spaNotFoundPage({ origin: SITE_ORIGIN }),
    // One dist/<route>.html per stand-alone route, each with its own title,
    // description, social tags and canonical — the single index.html gave every
    // case study the home page's head (and a canonical pointing at "/").
    routeHeadsPlugin({ routes: routeHeads(), origin: SITE_ORIGIN }),
    // LAST: the precache list is built by scanning dist/, so every other
    // generator must have written its files first.
    serviceWorkerPlugin(),
  ],
  build: {
    // Vite 7's browser targets. Vite 8's default (safari16.4/ios16.4, chrome111)
    // writes media queries as `(width>=640px)`, which Safari and iOS 16.0-16.3
    // do not parse, so those visitors got the phone layout at every width.
    target: BROWSER_TARGETS,
    cssTarget: BROWSER_TARGETS,
    // PERF: split heavyweight vendor libs into their own chunks so they can
    // cache independently of app code and don't bloat the initial bundle.
    rolldownOptions: {
      output: {
        /**
         * Rolldown's chunk groups (Vite 8). The Rollup-era `manualChunks`
         * function still ran through a compatibility shim, but under it
         * React itself landed in the motion chunk, so every framer-motion
         * update would have made visitors download React again.
         *
         * Each group takes only the packages its test names: React, ReactDOM
         * and the scheduler in `react`, framer-motion in `motion`. The higher
         * priority puts React in its own chunk even though framer-motion
         * imports it.
         *
         * react-github-calendar is deliberately NOT named here. Its only
         * importer is GitHubSection, which is already `lazy()`, so default
         * splitting folds it into that lazy chunk — exactly what we want. A
         * named chunk for it once absorbed the shared `__vitePreload` helper,
         * became eager, and took the calendar onto the critical path.
         *
         * `@supabase/supabase-js` is deliberately absent: it is imported only
         * by the serverless handler in api/analytics.ts, never by client code.
         */
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 20 },
            { name: 'motion', test: /node_modules[\\/]framer-motion[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
})
