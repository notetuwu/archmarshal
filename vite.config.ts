import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `npm run dev` picks free ports and passes the API one in here.
const apiPort = process.env.API_PORT ?? '8787'

export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    open: true,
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
