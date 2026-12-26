import { defineConfig } from 'vite'
import { studioPlugin } from './server/studio.mjs'
import { companyPlugin } from './server/company.mjs'
import react from '@vitejs/plugin-react'
import { routePlugin } from './server/routes.mjs'
import { inboxPlugin } from './server/inbox.mjs'

const root = decodeURIComponent(new URL('../../', import.meta.url).pathname)
export default defineConfig({
  plugins: [react(), {
    name: 'clay-webkit-cache',
    // A second dev server must never replace dependencies used by open WebKit tabs.
    config(config) {
      if (!config.cacheDir && config.server?.host === '127.0.0.1' && config.server.port === 5186)
        return { cacheDir: 'node_modules/.vite-webkit' }
    },
  }, studioPlugin(root), companyPlugin(root), inboxPlugin(root), routePlugin(root)],
  resolve: { dedupe: ['react', 'react-dom'] },
  // The decision UI is a linked workspace package. Prebundle its runtime
  // before the first browser visit instead of during the dynamic import.
  optimizeDeps: {
    include: ['react-dom/client', '@scratchpad/decision-ui > @openuidev/react-lang', '@scratchpad/decision-ui > zod/v4'],
  },
  // The Clay buttons target this exact local origin. Fail clearly if it is in use.
  server: {
    host: 'localhost',
    cors: false,
    fs: {
      // Vite replaces its default deny list when one is supplied.
      deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**',
        '**/herdr/data/inbox/**', '**/*.local.json', '**/private/**'],
    },
    headers: { 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' },
    port: 5173,
    strictPort: true,
    // The Mac workspace can miss native file events from another process.
    watch: { usePolling: true, interval: 450, ignored: ['**/herdr/data/inbox/records/**', '**/private/**', '**/company-unity/**', '**/company-godot/**'] },
  },
})
