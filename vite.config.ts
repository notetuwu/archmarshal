import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readChangelog } from './scripts/changelog.mjs'

// `npm run dev` picks free ports and passes the API one in here.
const apiPort = process.env.API_PORT ?? '8787'

/** "virtual:changelog": every version's changes, read from the git history when the page is built (Settings → Updates). */
function changelog(): Plugin {
  return {
    name: 'archmarshal-changelog',
    resolveId: (id) => (id === 'virtual:changelog' ? '\0virtual:changelog' : undefined),
    load: (id) => (id === '\0virtual:changelog' ? `export default ${JSON.stringify(readChangelog(import.meta.dirname))};` : undefined),
  }
}

export default defineConfig({
  plugins: [react(), changelog()],
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    open: true,
    // (A phone opens it through Tailscale's address for this computer: Settings → Phone.)
    allowedHosts: ['.ts.net'],
    // In development the API runs as a separate Node process.
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        // A terminal's output streams over a WebSocket (/api/term/ws).
        ws: true,
        // Keep the browser's Host header. The API blocks writes whose Origin does not match the Host
        // (its cross-site request check), so it has to see the address the page was loaded from.
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            if (req.headers.host) proxyReq.setHeader('host', req.headers.host)
          })
        },
      },
    },
  },
})
