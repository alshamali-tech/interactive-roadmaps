import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { defineConfig } from 'vitest/config'

/**
 * Deepest package name a module id belongs to, so a nested copy of react groups
 * with the top-level one instead of being left in the entry chunk.
 */
function packageOf(id: string): string {
  const relative = id.replace(/\\/g, '/').split('/node_modules/').pop() ?? ''
  const segments = relative.split('/')
  return segments[0]?.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0]
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  // Pyodide is a large, already-ESM wasm package whose loader guards Node-only
  // dynamic imports behind an IN_NODE check. Prebundling it with esbuild trips
  // over those node: specifiers, so serve it as-is and let Vite externalize the
  // (never-executed-in-browser) Node builtins. Its runtime assets are vendored
  // into public/pyodide/ by scripts/gen-pyodide.mjs.
  optimizeDeps: {
    exclude: ['pyodide'],
  },
  build: {
    rollupOptions: {
      output: {
        // The pages and the heavy widgets already split on their own, through
        // React.lazy in App.tsx and engine/registry.ts. This only pins the
        // renderer into its own chunk, so editing app code no longer
        // invalidates ~140 kB of react/react-dom/router for returning visitors.
        //
        // Kept deliberately narrow: naming a package here merges every module
        // graph that reaches it, so adding a lazy-only dependency (xyflow, the
        // markdown pipeline, monaco) would drag it back into first paint.
        manualChunks(id) {
          // Split the JSON lesson corpus per module file. It is ~2 MB of raw
          // content; one chunk per module keeps every chunk well under the
          // 500 kB warning and lets a content edit invalidate only that module's
          // chunk for returning visitors. The glob is now LAZY (jsonTracks.ts),
          // so these chunks load on demand when a lesson opens — graph.ts ships
          // only a tiny metadata catalog at boot. This is both a caching/size
          // win and the first-paint fix.
          const posix = id.replace(/\\/g, '/')
          // Strip any Vite query (`?raw`, `?url`, …) before testing the extension:
          // the curriculum loader reads content as `?raw`, so a plain
          // endsWith('.json') check silently stops matching and the whole corpus
          // collapses back into the entry chunk.
          const path = posix.split('?')[0]
          if (path.includes('/src/content/') && path.endsWith('.json')) {
            const file = path.split('/').pop()!.replace(/\.json$/, '')
            return 'content-' + file
          }
          if (!id.includes('node_modules')) return
          if (['react', 'react-dom', 'scheduler', 'react-router', 'react-router-dom'].includes(packageOf(id))) {
            return 'react'
          }
        },
      },
    },
  },
  test: {
    globals: false,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    // Cap the fork pool. The default spawns one worker per logical CPU, and
    // several suites import the whole ~2.5 MB lesson corpus into jsdom + React,
    // so an uncapped cold start can exhaust Windows commit charge and kill
    // workers with "Zone Allocation failed / VirtualAlloc failed" before a single
    // test runs. Four workers keeps peak memory bounded and the run deterministic.
    maxWorkers: 4,
  },
})
