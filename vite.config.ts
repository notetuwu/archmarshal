import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readChangelog } from "./scripts/changelog.mjs";

// `npm run dev` picks free ports and passes the API one in here.
const apiPort = process.env.API_PORT ?? "8787";

/** "virtual:changelog": every version's changes, read from the git history when the page is built (Settings → Updates). */
function changelog(): Plugin {
  return {
    name: "archmarshal-changelog",
    resolveId: (id) => (id === "virtual:changelog" ? "\0virtual:changelog" : undefined),
    load: (id) =>
      id === "\0virtual:changelog"
        ? `export default ${JSON.stringify(readChangelog(import.meta.dirname))};`
        : undefined,
  };
}

// While developing, Vite hands out the files of this folder to whoever can open its address, and that's every device of
// the tailnet once the phone is set up: data/ (the keys, the Google sign-in, the chats) must not be among them. Only
// what the page is made of is. (Found 2026-12-15: /data/settings.json answered an unpaired device.)
const SERVED = ["src", "shared", "kit", "node_modules", "index.html", "guest.html"];
function onlyThePage(): Plugin {
  const root = import.meta.dirname;
  return {
    name: "archmarshal-only-the-page",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        let p = (req.url || "/").split(/[?#]/)[0];
        try {
          for (let i = 0; i < 3; i++) p = decodeURIComponent(p);
        } catch {
          /* as it is */
        }
        p = path.posix.normalize(p.replace(/\\/g, "/")).replace(/^\/+/, "");
        if (p.startsWith("@fs/")) {
          const rel = path.relative(root, path.resolve(process.platform === "win32" ? p.slice(4) : p.slice(3)));
          p = rel.startsWith("..") || path.isAbsolute(rel) ? "" : rel.replace(/\\/g, "/"); // (Outside: Vite's own check.)
        }
        const top = p.split("/")[0];
        // (Vite opens a file in this computer's editor when asked here: never for a request passed on from another device.)
        if (top === "__open-in-editor" && req.headers["x-forwarded-for"] !== undefined) {
          res.statusCode = 403;
          res.end("Not served.");
          return;
        }
        if (top && !SERVED.includes(top) && fs.existsSync(path.join(root, top))) {
          res.statusCode = 403;
          res.end("Not served.");
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [onlyThePage(), react(), changelog()],
  // (Two pages: Archmarshal, and guest.html — Drive as someone it shares a folder with sees it, served by the share
  // server, server/share/guest.ts.)
  build: { outDir: "dist", emptyOutDir: true, rollupOptions: { input: { main: "index.html", guest: "guest.html" } } },
  server: {
    open: true,
    // (Not shown inside another website's page, as the server's own answers aren't, while developing.)
    headers: { "X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": "frame-ancestors 'self'" },
    // (A phone opens it through Tailscale's address for this computer: Settings → Phone.)
    allowedHosts: [".ts.net"],
    fs: { allow: SERVED },
    // In development the API runs as a separate Node process.
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${apiPort}`,
        // A terminal's output streams over a WebSocket (/api/term/ws).
        ws: true,
        // Keep the browser's Host header. The API blocks writes whose Origin does not match the Host
        // (its cross-site request check), so it has to see the address the page was loaded from.
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq, req) => {
            if (req.headers.host) proxyReq.setHeader("host", req.headers.host);
          });
        },
      },
    },
  },
});
