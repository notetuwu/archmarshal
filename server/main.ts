// The portal's server: its API, and for each added app a themed proxy its page is shown through, each on the first
// free port from where it starts looking. While developing (`npm run dev`, scripts/dev.mjs) Vite serves the page and
// passes /api on to this; `npm start` serves the built page from dist/ as well.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { ActionRef, AppInfo, ChatEvent } from "../shared/types";
import { findModel, listModels } from "./ai";
import { handleCatalog } from "./apps/catalog";
import { findApps, startApp, startAppsMarked } from "./apps/launch";
import { liveApps, manifestOf, restartApp } from "./apps/registry";
import { compactChat, contextUse, forkChat, readAhead, runAction, screenOf } from "./chat";
import {
  type Outgoing,
  SignedOut,
  contacts,
  deleteDraft,
  clientForCopy,
  cloudAccount,
  driveAccount,
  setDriveAccount,
  gmailAccounts,
  gmailSignOut,
  gmailToken,
  googleStatus,
  listLabels,
  listThreads,
  mailAttachment,
  mailInline,
  moveThread,
  parseClient,
  readDraft,
  readThread,
  saveDraft,
  sendMail,
  setClient,
  startGmailSignIn,
  unreadCount,
} from "./google";
import { MAIL_TASKS, type MailAsk, mailAi } from "./mail-ai";
import { handleDesk } from "./mail-desk";
import { listSubscriptions, markOpened, unsubscribe } from "./subscriptions";
import { limits, usageNotice } from "./limits";
import { ensureOllama, handleOllama } from "./ollama";
import { handleMachines } from "./machines";
import { ensureStrata, handleStrata } from "./strata";
import { handleSkills } from "./skills";
import { deleteChatFully, handleProjects, newProjectChat, readProject } from "./projects";
import { handleLoop } from "./loop";
import { handleLive } from "./live";
import { handleDesktop, onShutdown, started } from "./desktop";
import { handleUpdate } from "./update";
import { sharpen } from "./sharpen";
import { suggestNext } from "./suggest";
import { handleRuns, runStates, startRun, turnOf, watchRun } from "./runs";
import { handleTalk, talkLogged } from "./talk";
import { afterGame, firstLook, handleGames, startGames } from "./games";
import { cardHeld } from "./gamestate";
import { deviceOf, handleRemote, isLocalHost } from "./remote";
import { handleDrive } from "./drive/routes";
import { handleDriveShares, wireShareMail } from "./share/api";
import { closeFunnel, restoreFunnel } from "./share/funnel";
import { stopShareServer } from "./share/server";
import { handleMcp } from "./code/mcp";
import { handleSpeech } from "./speech";
import { handleVoice } from "./voice";
import { handleWorkspace, recentFolders } from "./code/workspace";
import { handleTerm, termUpgrade } from "./term";
import { eventsUpgrade } from "./eventsSocket";
import { handleEditor, lspUpgrade } from "./code/editor";
import { handleExtras } from "./code/extras";
import { approve, compactCode, harnessCommands, setMode } from "./code/harness";
import { findClaude } from "./claude";
import { dropProxy, proxyPort, startProxies } from "./proxy";
import { ensureSearxng, handleSearxng, searxngUrl, startSearxngIfSetUp } from "./searxng";
import { handleMaps, startMaps } from "./maps";
import { LocalBusy, chatForApp, modelsForApp, readyRequest } from "./local";
import { APP_LEVEL, appOf, ports, sharedAi } from "./share";
import { activityEvents, report } from "./activity";
import { DATA, listChats, readChat, readSettings, settingsView, writeChat, writeSettings } from "./store";

const PROD = process.argv.includes("--prod");
const ROOT = process.cwd();

type Req = http.IncomingMessage;
type Res = http.ServerResponse;
const json = (res: Res, status: number, body: unknown) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};
async function body(req: Req): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 40e6) throw new Error("Too large");
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    return {};
  }
}

/** The API can spend money (API keys) and reads private chats: it only answers this computer's own pages. */
function refused(req: Req) {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
  // (Another address: a paired phone, through Tailscale, while phone access is on (remote.ts). Nothing else.)
  if (!isLocalHost(req)) return !deviceOf(req);
  const origin = req.headers.origin;
  // (A previewed page is sandboxed, so what it loads itself (module scripts, fetch, fonts) comes with the origin
  // "null": that may read the files of the previewed folder, and nothing else.)
  if (origin === "null" && req.method === "GET" && (req.url || "").startsWith("/api/code/site/")) return false;
  return !!origin && !local.test(origin.replace(/^https?:\/\//, ""));
}
/** A request the person's own page made: the browser says where it comes from by itself; a model's command or an
 *  app's server calling the API doesn't (what only the person may set, a project's test command, needs this). */
const fromPage = (req: Req) => !!req.headers.origin && !refused(req) && req.headers["sec-fetch-site"] === "same-origin";

/** The apps as the page lists them; an app with a page gets the address it's shown at (its own proxy port). */
async function appInfos(req: Req): Promise<AppInfo[]> {
  const host = (req.headers.host || "localhost").replace(/:\d+$/, "");
  return Promise.all(
    (await liveApps()).map(async (a): Promise<AppInfo> => {
      const proxy = a.url && a.enabled ? `http://${host}:${await proxyPort(a.url)}` : "";
      return {
        id: a.id,
        name: a.name,
        description: a.description,
        icon: a.icon,
        url: a.url,
        builtIn: a.builtIn,
        enabled: a.enabled,
        running: a.running,
        problem: a.problem,
        version: a.version,
        frameUrl: proxy && a.page ? proxy + a.page : "",
        proxy,
        launch: a.launch,
        tools: a.tools.map((t) => ({ name: t.name, description: t.description, hidden: t.hidden })),
        wants: a.wants,
        examples: a.examples,
        restart: a.restart,
        grants: a.grants,
      };
    }),
  );
}

/** The Google sign-in ID saved in the trip planner (its Settings → Accounts), to use here too: asked for only when
 *  the person presses the button for it. */
async function plannerGoogleClient(): Promise<{ id: string; secret: string }> {
  const trip = (await liveApps()).find((a) => a.id === "trip" && a.running);
  const res = trip
    ? await fetch(`${trip.url}/api/sync/client`, { signal: AbortSignal.timeout(8000) }).catch(() => null)
    : null;
  const c: any = res?.ok ? await res.json().catch(() => null) : null;
  if (!c?.id || !c?.secret)
    throw new Error(
      res
        ? "The trip planner has no Google client saved (its Settings → Accounts)."
        : "The trip planner isn't running.",
    );
  return { id: String(c.id), secret: String(c.secret) };
}

/** How many unread conversations each connected inbox has, and in all (an account that can't be asked counts none). */
async function unreadByAccount(accounts: string[]) {
  const by = Object.fromEntries(
    await Promise.all(accounts.map(async (e) => [e, await unreadCount(e).catch(() => 0)])),
  ) as Record<string, number>;
  return { total: Object.values(by).reduce((a, b) => a + b, 0), by };
}

async function api(req: Req, res: Res, url: URL) {
  const { method } = req,
    p = url.pathname;
  // For an added app's server (share.ts): what that app was granted of the AI setup, keys included. Never for a
  // page (a browser's request has an Origin or no token).
  if (p === "/api/share/ai" && method === "GET") {
    const app = req.headers.origin ? null : appOf(req.headers.authorization);
    return app ? json(res, 200, sharedAi(app)) : json(res, 403, { error: "Not for you." });
  }
  // The models for an app that was granted them (local.ts): the list the chat's own menu has, asking before it uses one
  // on this computer (a second is never loaded beside the one that is: 409), and an answer asked through here.
  if (p === "/api/share/models" || p === "/api/share/ready" || p === "/api/share/chat" || p === "/api/share/thinking") {
    const app = req.headers.origin ? null : appOf(req.headers.authorization);
    if (!app?.grants.models) return json(res, 403, { error: "This app wasn't given the AI models (Settings → Apps)." });
    if (p === "/api/share/models" && method === "GET") return json(res, 200, await modelsForApp());
    // How much the models think, picked in an app's own chat: the one setting, for every chat and app.
    if (p === "/api/share/thinking" && method === "PUT") {
      const want = (await body(req))?.level,
        level = Object.entries(APP_LEVEL).find(([, v]) => v === want)?.[0];
      if (!level) return json(res, 400, { error: "Give a level: off, low, high or most." });
      writeSettings({ ai: { strataEffort: level } });
      return json(res, 200, { thinking: want });
    }
    if (method !== "POST") return json(res, 404, { error: "Not found" });
    const gone = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) gone.abort();
    });
    try {
      const b = await body(req);
      if (p === "/api/share/chat") return json(res, 200, await chatForApp(b, gone.signal));
      await readyRequest(b, gone.signal);
      return json(res, 200, { ok: true });
    } catch (e) {
      return json(res, e instanceof LocalBusy ? 409 : 502, { error: (e as Error).message });
    }
  }
  // The same, for mail: a token that reads one connected Gmail account for the next hour or so (never the sign-in).
  if (p === "/api/share/gmail-token" && method === "GET") {
    const app = req.headers.origin ? null : appOf(req.headers.authorization);
    if (!app?.grants.gmail) return json(res, 403, { error: "This app wasn't given Gmail (Settings → Apps)." });
    // (A token that can only read, whatever the account is connected for here.)
    try {
      return json(res, 200, await gmailToken(url.searchParams.get("email") || "", "read"));
    } catch (e) {
      return json(res, e instanceof SignedOut ? 401 : 502, { error: (e as Error).message });
    }
  }
  // And for Google Drive: a token for the account connected with Drive, which can use Drive and nothing else.
  if (p === "/api/share/drive-token" && method === "GET") {
    const app = req.headers.origin ? null : appOf(req.headers.authorization);
    if (!app?.grants.drive) return json(res, 403, { error: "This app wasn't given Google Drive (Settings → Apps)." });
    if (!driveAccount())
      return json(res, 401, {
        error: `No Google account is connected with Drive (${readSettings().theme.brand}'s Settings → Accounts).`,
      });
    try {
      return json(res, 200, { ...(await gmailToken(driveAccount(), "drive")), email: driveAccount() });
    } catch (e) {
      return json(res, e instanceof SignedOut ? 401 : 502, { error: (e as Error).message });
    }
  }
  // And web search: an app that found the SearXNG set up here not answering (Docker closed, after a restart of the
  // computer) asks for it to be started, and waits for it.
  // What an app's server is busy with, for the ring in the sidebar and the island at the top (shared/activity.ts).
  if (p === "/api/share/activity" && method === "POST") {
    const entry = req.headers.origin ? null : appOf(req.headers.authorization);
    if (!entry) return json(res, 403, { error: "Not for you." });
    const app = (await liveApps()).find((a) => !a.builtIn && a.url === entry.url);
    if (!app) return json(res, 404, { error: "That app isn't added here." });
    return report(app.id, await body(req))
      ? json(res, 200, { ok: true })
      : json(res, 400, {
          error: 'Give a `label` (and optionally `progress` 0–1, `detail`, `state`, `id`), or `state: "clear"`.',
        });
  }
  // The same, for the portal's own page, as it changes.
  if (p === "/api/activity/events" && method === "GET") return activityEvents(req, res);
  if (p === "/api/share/searxng/start" && method === "POST") {
    if (req.headers.origin || !appOf(req.headers.authorization)) return json(res, 403, { error: "Not for you." });
    const ok = await ensureSearxng();
    return json(
      res,
      ok ? 200 : 503,
      ok
        ? { ok, url: searxngUrl() }
        : {
            error: searxngUrl()
              ? "SearXNG couldn't be started (is Docker installed and able to run?)."
              : "SearXNG isn't set up here (Settings → Web search).",
          },
    );
  }
  // And for a Gemini key's exact limits: a token that reads (never changes) the Google Cloud projects of the account
  // connected with that, and nothing else.
  if (p === "/api/share/cloud-token" && method === "GET") {
    const app = req.headers.origin ? null : appOf(req.headers.authorization);
    if (!app?.grants.cloud)
      return json(res, 403, { error: "This app wasn't given your Google Cloud projects (Settings → Apps)." });
    if (!cloudAccount())
      return json(res, 401, {
        error: `No Google account is connected with access to its Google Cloud projects (${readSettings().theme.brand}'s Settings → Accounts).`,
      });
    try {
      return json(res, 200, { ...(await gmailToken(cloudAccount(), "cloud")), email: cloudAccount() });
    } catch (e) {
      return json(res, e instanceof SignedOut ? 401 : 502, { error: (e as Error).message });
    }
  }
  if (p === "/api/google/drive-account" && method === "PUT") {
    setDriveAccount(String((await body(req)).email || ""));
    return json(res, 200, googleStatus());
  }
  // Google (Settings → Accounts): the sign-in ID, the Gmail accounts, connecting and forgetting one.
  if (p === "/api/google" && method === "GET") return json(res, 200, googleStatus());
  if (p === "/api/google/client" && method === "PUT") {
    const b = await body(req);
    try {
      // "from the trip planner": the client it has saved, which works here too once the Gmail API is on in its project.
      if (b.fromPlanner) {
        const c = await plannerGoogleClient();
        await setClient(parseClient(c.id, c.secret));
      } else await setClient(parseClient(b.id, b.secret));
      return json(res, 200, googleStatus());
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  }
  // The Copy buttons beside the sign-in ID: the ID and its secret, to use the same client somewhere else.
  if (p === "/api/google/client" && method === "GET") {
    const c = clientForCopy();
    return c ? json(res, 200, { id: c.id, secret: c.secret }) : json(res, 404, { error: "No sign-in ID is saved." });
  }
  if (p === "/api/google/client" && method === "DELETE") {
    await setClient(null);
    return json(res, 200, googleStatus());
  }
  if (p === "/api/google/gmail/signin" && method === "POST") {
    try {
      return json(res, 200, {
        url: await (async () => {
          const b = await body(req);
          return startGmailSignIn(b.drive === true, b.cloud === true);
        })(),
      });
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  }
  if (p === "/api/google/gmail/signout" && method === "POST") {
    await gmailSignOut(String((await body(req)).email || ""));
    return json(res, 200, googleStatus());
  }
  // The Mail page: the connected accounts' conversations, a page at a time (newest first; with a search, what Gmail
  // finds), one conversation in full, and one attached file.
  // What the Mail page shows and what the chat's mail tools ask it to do (mail-desk.ts).
  if (p.startsWith("/api/mail/desk") && (await handleDesk(req, res, p, () => body(req)))) return;
  if (p.startsWith("/api/mail") && method === "GET") {
    const live = gmailAccounts()
        .filter((a) => !a.expired)
        .map((a) => a.email),
      account = url.searchParams.get("account") || "";
    try {
      if (p === "/api/mail") {
        const from = live.filter((e) => !account || e === account),
          box = url.searchParams.get("box") ?? "INBOX",
          query = url.searchParams.get("q") || "";
        // Where each account's list goes on: a page token per account, as the page got it back from here.
        let pages: Record<string, string> = {};
        try {
          pages = JSON.parse(url.searchParams.get("page") || "{}") || {};
        } catch {
          /* from the start */
        }
        const going = url.searchParams.has("page")
          ? from.filter((e) => typeof pages[e] === "string" && pages[e])
          : from;
        const [got, unread] = await Promise.all([
          Promise.all(
            going.map(async (e) => ({ e, ...(await listThreads(e, { query, box, max: 25, page: pages[e] || "" })) })),
          ),
          // (The inbox's unread count, on the first page only; if it can't be had, the list still shows.)
          url.searchParams.has("page") ? null : unreadByAccount(live),
        ]);
        const next = Object.fromEntries(got.filter((g) => g.next).map((g) => [g.e, g.next]));
        return json(res, 200, {
          accounts: gmailAccounts(),
          threads: got.flatMap((g) => g.threads).sort((a, b) => b.date.localeCompare(a.date)),
          next: Object.keys(next).length ? JSON.stringify(next) : "",
          ...(unread == null ? {} : { unread }),
          signatures: readSettings().mail.signatures,
        });
      }
      // How many unread conversations each inbox has (asked now and then, for the sidebar and for telling of new mail).
      if (p === "/api/mail/unread") return json(res, 200, await unreadByAccount(live));
      // Each account's own labels.
      if (p === "/api/mail/labels")
        return json(
          res,
          200,
          Object.fromEntries(await Promise.all(live.map(async (e) => [e, await listLabels(e).catch(() => [])]))),
        );
      // The mailing lists in the accounts (one, or all with none named): ?fresh=1 looks through the mail again.
      if (p === "/api/mail/subscriptions")
        return json(
          res,
          200,
          await listSubscriptions(
            live.filter((e) => !account || e === account),
            url.searchParams.get("fresh") === "1",
          ),
        );
      if (!live.includes(account))
        return json(res, 400, { error: "That account isn't connected (Settings → Accounts)." });
      // (?message=…: the conversation one email is in, for an email opened from a card in the chat.)
      if (p === "/api/mail/thread")
        return json(
          res,
          200,
          await readThread(
            account,
            url.searchParams.get("id") || url.searchParams.get("message") || "",
            !url.searchParams.get("id"),
          ),
        );
      if (p === "/api/mail/attachment") {
        const file = await mailAttachment(
          account,
          url.searchParams.get("id") || "",
          Number(url.searchParams.get("n")) || 0,
        );
        // Always a download, never shown in the portal's own page (an attachment can be HTML).
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
          "Content-Length": file.data.length,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        });
        return res.end(file.data);
      }
      // A picture an email shows inside its text (the email's frame asks for it). Pictures only.
      if (p === "/api/mail/inline") {
        const file = await mailInline(account, url.searchParams.get("id") || "", url.searchParams.get("cid") || "");
        res.writeHead(200, {
          "Content-Type": file.type,
          "Content-Length": file.data.length,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=3600",
        });
        return res.end(file.data);
      }
      // People to suggest while an address is typed, and a draft to go on writing.
      if (p === "/api/mail/contacts") return json(res, 200, await contacts(account));
      if (p === "/api/mail/draft")
        return json(res, 200, await readDraft(account, url.searchParams.get("message") || ""));
    } catch (e) {
      return json(res, e instanceof SignedOut ? 401 : 502, { error: (e as Error).message });
    }
  }
  // Organising a conversation (read, archived, starred, the bin), and sending an email the person wrote. Sending is
  // only ever asked for by the Mail page's Send button (pressed by the page for the chat's mail_send only after the
  // person said yes to it, apps/mail.ts): no tool of the chat and no app reaches this.
  if (
    ["/api/mail/move", "/api/mail/send", "/api/mail/draft", "/api/mail/draft/delete"].includes(p) &&
    method === "POST"
  ) {
    // (A page of another site can't send JSON here unasked; a form could post text, so it's refused outright.)
    if (!/^application\/json\b/i.test(req.headers["content-type"] || ""))
      return json(res, 415, { error: "JSON only." });
    const b = await body(req),
      account = String(b.account || "");
    if (!gmailAccounts().some((a) => a.email === account && !a.expired))
      return json(res, 400, { error: "That account isn't connected (Settings → Accounts)." });
    try {
      if (p === "/api/mail/move") {
        await moveThread(account, String(b.id || ""), String(b.action || ""));
        return json(res, 200, { ok: true });
      }
      // (An email being written is kept under Gmail's Drafts, and taken out again when it's discarded.)
      if (p === "/api/mail/draft") return json(res, 200, await saveDraft(account, b as Outgoing));
      if (p === "/api/mail/draft/delete") {
        await deleteDraft(account, String(b.draftId || ""));
        return json(res, 200, { ok: true });
      }
      return json(res, 200, await sendMail(account, b as Outgoing));
    } catch (e) {
      return json(res, e instanceof SignedOut ? 401 : 400, { error: (e as Error).message });
    }
  }
  // Leaving mailing lists the person ticked in Mail → Subscriptions: one result per line as each is done. Only the
  // senders' own ways found in the mail are used (subscriptions.ts), never links sent from the page.
  if ((p === "/api/mail/unsubscribe" || p === "/api/mail/unsubscribe/opened") && method === "POST") {
    if (!/^application\/json\b/i.test(req.headers["content-type"] || ""))
      return json(res, 415, { error: "JSON only." });
    const b = await body(req);
    if (p === "/api/mail/unsubscribe/opened") {
      markOpened(String(b.account || ""), String(b.address || "").toLowerCase());
      return json(res, 200, { ok: true });
    }
    const picks = (Array.isArray(b.picks) ? b.picks : [])
      .slice(0, 500)
      .map((x: any) => ({ account: String(x?.account || ""), address: String(x?.address || "").toLowerCase() }))
      .filter((x: { address: string }) => x.address);
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" });
    const cancel = new AbortController();
    let finished = false;
    res.on("close", () => {
      if (!finished) cancel.abort(new Error("Cancelled"));
    });
    const send = (ev: object) => {
      try {
        res.write(`${JSON.stringify(ev)}
`);
      } catch {
        /* the page is gone */
      }
    };
    try {
      await unsubscribe(picks, { archive: b.archive === true }, (r) => send({ type: "result", ...r }), cancel.signal);
      send({ type: "done" });
    } catch (e) {
      send({ type: "error", error: (e as Error).message });
    }
    finished = true;
    return res.end();
  }
  // The model's help in Mail (writing, rewording, summing up): its text, as it's written, one JSON object per line.
  if (p === "/api/mail/ai" && method === "POST") {
    const b = await body(req);
    if (!MAIL_TASKS.includes(b.task)) return json(res, 400, { error: "No such task." });
    if (b.account && !gmailAccounts().some((a) => a.email === b.account && !a.expired))
      return json(res, 400, { error: "That account isn't connected (Settings → Accounts)." });
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" });
    const cancel = new AbortController();
    let finished = false;
    res.on("close", () => {
      if (!finished) cancel.abort(new Error("Cancelled"));
    });
    const send = (ev: object) => {
      try {
        res.write(`${JSON.stringify(ev)}\n`);
      } catch {
        /* the page is gone */
      }
    };
    try {
      await mailAi(b as MailAsk, (delta) => send({ type: "text", delta }), cancel.signal);
      send({ type: "done" });
    } catch (e) {
      if (!cancel.signal.aborted) send({ type: "error", error: (e as Error).message });
    }
    finished = true;
    return res.end();
  }
  // Ollama (Settings → AI models): installed and running, installing it, its models, the library, downloads.
  if (p === "/api/ollama" || p.startsWith("/api/ollama/"))
    return handleOllama(method || "GET", p, url.searchParams, method === "GET" ? null : await body(req), (status, b) =>
      json(res, status, b),
    );
  // Model servers on the person's other computers (Settings → Local models → Other computers): testing an address.
  if (p.startsWith("/api/machines/"))
    return handleMachines(method || "GET", p, method === "GET" ? null : await body(req), (status, b) =>
      json(res, status, b),
    );
  // Strata (Settings → AI models): installed and serving, installing it, getting and running a model, stopping it.
  if (p === "/api/strata" || p.startsWith("/api/strata/"))
    return handleStrata(method || "GET", p, method === "GET" ? null : await body(req), (status, b) =>
      json(res, status, b),
    );
  // SearXNG (Settings → Web search): how it stands, setting it up, starting it, taking it away.
  // Map data (Settings → Map data, server/maps/): the downloads, the areas kept offline, and the tiles the maps read.
  if (p === "/api/maps" || p.startsWith("/api/maps/")) {
    if (
      await handleMaps(
        req,
        res,
        p,
        url.searchParams,
        () => body(req),
        (status, b) => json(res, status, b),
      )
    )
      return;
  }
  if (p === "/api/searxng" || p.startsWith("/api/searxng/"))
    return handleSearxng(method || "GET", p, (status, b) => json(res, status, b));
  // Skills (Settings → Skills): the ones here, what a GitHub repository offers, getting one, switching it on and off.
  // Projects, and turns that run by themselves (shared/projects.ts).
  if (p === "/api/projects" || p.startsWith("/api/projects/")) {
    if (
      await handleProjects(
        method || "GET",
        p,
        method === "GET" || method === "DELETE" ? null : await body(req),
        (status, b) => json(res, status, b),
        { page: fromPage(req), query: url.searchParams },
      )
    )
      return;
  }
  // Reading aloud: text turned into speech here (speech.ts).
  if (p.startsWith("/api/voice/") && (await handleSpeech(method || "GET", p, req, res))) return;
  // Voice input: what's said into the microphone, turned into text here (voice.ts).
  if (p === "/api/voice" || p.startsWith("/api/voice/")) {
    if (await handleVoice(method || "GET", p, req, res)) return;
  }
  // Keep going (shared/loop.ts), and Sharpen: a rough message made into a clear ask.
  if (p.startsWith("/api/loop/")) {
    if (await handleLoop(method || "GET", p, method === "GET" ? null : await body(req), req, res)) return;
  }
  // What the person might write next, offered in the message box after an answer (suggest.ts).
  if (p === "/api/suggest" && method === "POST") {
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    return json(res, 200, await suggestNext(await body(req), gone.signal));
  }
  if (p === "/api/sharpen" && method === "POST") {
    try {
      return json(res, 200, await sharpen(await body(req)));
    } catch (e) {
      return json(res, 502, { error: (e as Error).message });
    }
  }
  // The built copy rebuilding itself (live.ts).
  if (p === "/api/live" || p.startsWith("/api/live/")) {
    if (handleLive(method || "GET", p, (status, b) => json(res, status, b))) return;
  }
  // The installed app: its updates (update.ts) and its window (desktop.ts).
  if (p === "/api/update" || p.startsWith("/api/update/")) {
    if (
      await handleUpdate(
        method || "GET",
        p,
        () => body(req),
        (status, b) => json(res, status, b),
      )
    )
      return;
  }
  if (p === "/api/desktop" || p.startsWith("/api/desktop/")) {
    if (
      await handleDesktop(
        method || "GET",
        p,
        (status, b) => json(res, status, b),
        () => body(req),
        isLocalHost(req),
      )
    )
      return;
  }
  if (method === "POST" && p === "/api/talk/log") {
    talkLogged(await body(req));
    return json(res, 200, { ok: true });
  }
  if (p === "/api/talk/warm" && method === "POST") return json(res, 200, await readAhead(await body(req)));
  if (
    await handleGames(
      method || "GET",
      p,
      () => body(req),
      (status, b) => json(res, status, b),
    )
  )
    return;
  if (p.startsWith("/api/talk/") && handleTalk(method || "GET", p, (status, b) => json(res, status, b))) return;
  if (p === "/api/runs" || p.startsWith("/api/runs/")) {
    if (await handleRuns(method || "GET", p, method === "POST" ? await body(req) : null, req, res)) return;
  }
  // Code mode: whether it can be used, an answer to a step that asks, and the folder it works in.
  if (p === "/api/code" && method === "GET")
    return json(res, 200, { available: !!findClaude(), recent: recentFolders() });
  if (p === "/api/code/approve" && method === "POST") return json(res, 200, { ok: approve(await body(req)) });
  if (p === "/api/code/mode" && method === "POST") return json(res, 200, { ok: setMode(await body(req)) });
  if (p === "/api/code/keys" || p === "/api/code/lsp" || p.startsWith("/api/code/lsp/")) {
    if (
      await handleEditor(
        method || "GET",
        p,
        url.searchParams,
        method === "GET" || method === "DELETE" ? null : await body(req),
        (status, b) => json(res, status, b),
      )
    )
      return;
  }
  if (p.startsWith("/api/code/x/")) {
    if (
      await handleExtras(
        method || "GET",
        p,
        url.searchParams,
        method === "GET" || method === "HEAD" ? null : await body(req),
        (status, b) => json(res, status, b),
      )
    )
      return;
  }
  if (p.startsWith("/api/code/")) {
    if (
      await handleWorkspace(
        method || "GET",
        p,
        url.searchParams,
        method === "GET" ? null : await body(req),
        (status, b) => json(res, status, b),
        req,
        res,
      )
    )
      return;
  }
  // Terminals (server/term.ts): the shells and the saved ones, the sessions, and starting and closing one. (The output
  // itself streams over the WebSocket below; this is the rest of it.)
  if (p === "/api/term" || p.startsWith("/api/term/")) {
    if (
      await handleTerm(
        method || "GET",
        p,
        url,
        method === "GET" || method === "DELETE" ? null : await body(req),
        (status, b) => json(res, status, b),
      )
    )
      return;
  }
  if (p === "/api/skills" || p.startsWith("/api/skills/"))
    return handleSkills(method || "GET", p, url.searchParams, method === "GET" ? null : await body(req), (status, b) =>
      json(res, status, b),
    );
  if (p === "/api/settings" && method === "GET") return json(res, 200, settingsView());
  if (p === "/api/settings" && method === "PUT") {
    const before = readSettings().apps.map((a) => a.url),
      s = writeSettings(await body(req));
    // An app taken out no longer has a port of its own.
    for (const gone of before.filter((u) => !s.apps.some((a) => a.url === u))) dropProxy(gone);
    return json(res, 200, settingsView(s));
  }
  // The picture behind the portal (Settings → Theme): kept in data/, served back to the page. One per kind (dark and
  // light); setting a new one replaces the old file, whatever its format was.
  if (p === "/api/wallpaper" && method === "POST") {
    const b = await body(req);
    const which = b.which === "light" ? "light" : b.which === "dark" ? "dark" : null;
    const m =
      typeof b.data === "string" ? b.data.match(/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!which || !m)
      return json(res, 400, {
        error: "Send `which` (dark or light) and a `data` URL of a JPEG, PNG, WebP or GIF picture.",
      });
    const buf = Buffer.from(m[2], "base64");
    if (!buf.length || buf.length > 18e6)
      return json(res, 413, { error: "That picture is empty or over 18 MB; pick a smaller one." });
    // The format is what the bytes say, not what they were sent as.
    const kind =
      buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
        ? "jpg"
        : buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
          ? "png"
          : buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP"
            ? "webp"
            : buf
                  .subarray(0, 6)
                  .toString("latin1")
                  .match(/^GIF8[79]a/)
              ? "gif"
              : null;
    if (!kind) return json(res, 400, { error: "That isn't a JPEG, PNG, WebP or GIF picture." });
    for (const ext of ["jpg", "png", "webp", "gif"])
      fs.rmSync(path.join(DATA, `wallpaper-${which}.${ext}`), { force: true });
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(path.join(DATA, `wallpaper-${which}.${kind}`), buf, { mode: 0o600 });
    return json(res, 200, { url: `/api/wallpaper/${which}.${kind}` });
  }
  if (method === "GET" && /^\/api\/wallpaper\/(dark|light)\.(jpe?g|png|webp|gif)$/.test(p)) {
    const [, which, ext] = p.match(/^\/api\/wallpaper\/(dark|light)\.(jpe?g|png|webp|gif)$/)!;
    const f = path.join(DATA, `wallpaper-${which}.${ext}`);
    if (!fs.existsSync(f)) return json(res, 404, { error: "No picture of that one is kept." });
    const type = ext.startsWith("jpg") || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": fs.statSync(f).size,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
    });
    return fs.createReadStream(f).pipe(res);
  }
  // How much of each connected AI is left (the Claude plan, a Gemini key's limits, OpenRouter's credit).
  if (p === "/api/limits" && method === "GET") return json(res, 200, await limits(url.searchParams.has("fresh")));
  // The warning in the chat's message box while the picked model's usage is critical.
  // The harness's own commands a chat in this folder can be sent ("/init", a skill of the person's): the message box lists them after "/".
  if (p === "/api/code/commands" && method === "GET") {
    const folder = url.searchParams.get("folder") || "",
      found = findModel(url.searchParams.get("model") || "");
    let dir = false;
    try {
      dir = !!folder && fs.statSync(folder).isDirectory();
    } catch {
      /* not there */
    }
    return json(res, 200, { commands: dir && found ? await harnessCommands(folder, found).catch(() => []) : [] });
  }
  if (p === "/api/usage" && method === "GET")
    return json(res, 200, { notice: await usageNotice(url.searchParams.get("model") || "").catch(() => null) });
  if (p === "/api/models" && method === "GET") return json(res, 200, await listModels());
  // The apps: the ones added by address (asked for their manifest) and the ones that are part of the portal.
  if (p === "/api/apps" && method === "GET") return json(res, 200, await appInfos(req));
  // Before an app is added: who answers at that address, and what it would like to be given.
  if (p === "/api/apps/check" && method === "POST") {
    const at = String((await body(req)).url || "")
      .trim()
      .replace(/\/+$/, "");
    if (!/^https?:\/\/[^\s/]+(:\d+)?$/.test(at))
      return json(res, 400, { error: "An address looks like http://127.0.0.1:5173 (no path after it)." });
    const { manifest, problem } = await manifestOf(at, true);
    return json(res, 200, {
      url: at,
      manifest,
      problem,
      local: /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(at),
    });
  }
  // The apps the portal knows where to get (their GitHub repositories): installing and updating one.
  if (p === "/api/apps/catalog" || p.startsWith("/api/apps/catalog/"))
    return handleCatalog(method || "GET", p, method === "GET" ? null : await body(req), (status, b) =>
      json(res, status, b),
    );
  // "Look for running apps": what answers as an app on this computer and isn't in the list yet.
  if (p === "/api/apps/find" && method === "GET") return json(res, 200, await findApps());
  // The Start button: an app that isn't running is started the way its entry says (hidden), and waited for.
  if (p === "/api/apps/start" && method === "POST") {
    const at = String((await body(req)).url || ""),
      entry = readSettings().apps.find((a) => a.url === at);
    if (!entry) return json(res, 400, { error: "No such app." });
    try {
      return json(res, 200, await startApp(entry));
    } catch (e) {
      return json(res, 502, { error: (e as Error).message });
    }
  }
  // The Restart button: the app is asked to restart itself (it may build first, so this can take a while), then
  // waited for until it answers again.
  if (p === "/api/apps/restart" && method === "POST") {
    const at = String((await body(req)).url || ""),
      app = (await liveApps()).find((a) => !a.builtIn && a.url === at);
    if (!app?.restart) return json(res, 400, { error: "This app can't be restarted from here." });
    try {
      return json(res, 200, await restartApp(app.url, app.name));
    } catch (e) {
      return json(res, 502, { error: (e as Error).message });
    }
  }
  // A button on a card that calls a tool directly (Apply, Accept).
  if (p === "/api/action" && method === "POST") {
    const b = await body(req);
    try {
      return json(res, 200, await runAction(b as ActionRef, String(b.model || ""), screenOf(b)));
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  }
  if (p === "/api/chats" && method === "GET") return json(res, 200, listChats(url.searchParams.get("q") || ""));
  // Summarize the older messages now (the ring in the message box), rather than when the context is full.
  const squeeze = p.match(/^\/api\/chats\/([\w-]+)\/compact$/);
  if (squeeze && method === "POST") {
    const b = await body(req),
      c = readChat(squeeze[1]),
      found = findModel(String(b.model || ""));
    if (!c || !found) return json(res, 400, { error: "A chat and a model are needed" });
    // A chat in code mode: its conversation is the harness's, which summarizes it itself (its /compact).
    if (b.code === true) {
      if (runStates().some((s) => s.chatId === c.id && s.state !== "idle"))
        return json(res, 409, { error: "It's working right now: summarize when it's through." });
      try {
        const r = await compactCode(c, found, AbortSignal.timeout(600_000), String(b.keep || "").slice(0, 2000));
        const now = readChat(c.id) || c,
          last = now.messages.at(-1);
        const summary =
          r.summary ||
          `Claude Code summarized the conversation so far${r.before && r.context ? `: about ${r.before.toLocaleString("en")} tokens before, ${r.context.used.toLocaleString("en")} now` : ""}.`;
        if (now.code) now.code = { ...now.code, session: r.session, ...(r.context ? { context: r.context } : {}) };
        if (last?.role === "assistant") (last.parts ||= []).push({ type: "summary", text: summary });
        writeChat(now);
        return json(res, 200, { done: true, summary, context: r.context || now.code?.context || null });
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
    }
    const done = await compactChat(c, found, AbortSignal.timeout(180_000), 1);
    if (done) {
      const last = c.messages.at(-1);
      if (last?.role === "assistant") (last.parts ||= []).push({ type: "summary", text: c.summary! });
      writeChat(c);
    }
    return json(res, 200, { done, summary: c.summary || "", context: contextUse(c, found.provider) });
  }
  // Continue in a new chat from here: the chat up to that message, as a new chat (of its project, when it's in one).
  const fork = p.match(/^\/api\/chats\/([\w-]+)\/fork$/);
  if (fork && method === "POST") {
    const c = readChat(fork[1]),
      at = Number((await body(req)).at);
    if (!c || !Number.isInteger(at) || !c.messages[at])
      return json(res, 400, { error: "That message isn't in the chat (any more)." });
    if (runStates().some((s) => s.chatId === c.id && s.state !== "idle" && s.state !== "error"))
      return json(res, 409, { error: "It's working right now: wait until it's through." });
    try {
      const into =
        c.project && readProject(c.project)
          ? readChat(await newProjectChat(c.project, { allow: c.code?.allow, place: "folder" })) || undefined
          : undefined;
      const made = forkChat(c, at, into);
      writeChat(made);
      return json(res, 200, { chatId: made.id, ...(made.project ? { project: made.project } : {}) });
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  }
  const one = p.match(/^\/api\/chats\/([\w-]+)$/);
  // (?model=…: with how full that model's context is with this chat.)
  if (one && method === "GET") {
    const c = readChat(one[1]),
      found = findModel(url.searchParams.get("model") || "");
    return c
      ? json(res, 200, { ...c, history: undefined, ...(found ? { context: contextUse(c, found.provider) } : {}) })
      : json(res, 404, { error: "No such chat" });
  }
  // (Everything of it: its copy, its project's list, Keep going's pictures, its browser. Refused while it works.)
  if (one && method === "DELETE") {
    try {
      await deleteChatFully(one[1]);
    } catch (e) {
      return json(res, (e as { status?: number }).status || 500, { error: (e as Error).message });
    }
    return json(res, 200, { ok: true });
  }
  if (one && method === "PATCH") {
    const c = readChat(one[1]),
      title = String((await body(req)).title || "")
        .trim()
        .slice(0, 80);
    if (!c || !title) return json(res, 400, { error: "A chat and a title are needed" });
    c.title = title;
    writeChat(c);
    return json(res, 200, { ok: true });
  }
  // One turn of the chat, streamed as one JSON object per line. The turn itself runs on the server by itself (runs.ts):
  // this is its start and a first look at it, so a page that goes away (closed, reloaded) doesn't stop it. Stopping
  // is POST /api/runs/<chat>/stop.
  if (p === "/api/chat" && method === "POST") {
    const turn = turnOf(await body(req));
    if (turn === "Nothing to send") return json(res, 400, { error: turn });
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" });
    const fail = (error: string) => {
      res.write(`${JSON.stringify({ type: "error", error } satisfies ChatEvent)}\n`);
      res.end();
    };
    if (typeof turn === "string") return fail(turn);
    let chatId: string;
    try {
      chatId = await startRun(turn);
    } catch (e) {
      return fail((e as Error).message);
    }
    return watchRun(chatId, req, res);
  }
  json(res, 404, { error: "Not found" });
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".woff2": "font/woff2",
};
/** No other website may show Archmarshal inside its own page, where a click meant for that page would land here. */
const NOT_FRAMED = { "X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": "frame-ancestors 'self'" };
function serveBuilt(pathname: string, res: Res) {
  // (PORTAL_DIST: another built page than ./dist, for trying a build beside the one in use.)
  const dist = process.env.PORTAL_DIST ? path.resolve(process.env.PORTAL_DIST) : path.join(ROOT, "dist");
  let file = path.join(dist, decodeURIComponent(pathname));
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory())
    file = path.join(dist, "index.html");
  if (!fs.existsSync(file)) {
    res.writeHead(404).end('No built page: run "npm run build" first, or use "npm run dev".');
    return;
  }
  res.writeHead(200, {
    "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
    ...NOT_FRAMED,
    ...(pathname.startsWith("/assets/") ? { "Cache-Control": "public, max-age=31536000, immutable" } : {}),
  });
  fs.createReadStream(file).pipe(res);
}

/** Listens on `from`, or the next port after it that's free (other projects on this computer use ports too). */
function listenFree(server: http.Server, from: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (port: number) => {
      const failed = (e: NodeJS.ErrnoException) =>
        e.code === "EADDRINUSE" && port < from + 200 ? attempt(port + 1) : reject(e);
      server.once("error", failed);
      server.listen(port, "127.0.0.1", () => {
        server.off("error", failed);
        resolve(port);
      });
    };
    attempt(from);
  });
}

async function main() {
  // (A request that can't be read, an address like "//" or a broken cookie, is refused: it must not end the program.)
  const server = http.createServer((req, res) => {
    answer(req, res).catch((e) => {
      console.error("[request]", (e as Error).message);
      if (!res.headersSent) json(res, 400, { error: "That request can't be read." });
      else res.end();
    });
  });
  const answer = async (req: Req, res: Res) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      // (Pairing a phone is answered before it's paired: remote.ts says what of it may come from where.)
      if (url.pathname.startsWith("/api/remote") && !(isLocalHost(req) && refused(req))) {
        try {
          if (await handleRemote(req, res, url.pathname, isLocalHost(req) && !refused(req), () => body(req))) return;
        } catch (e) {
          return json(res, 400, { error: (e as Error).message });
        }
      }
      if (refused(req)) return json(res, 403, { error: "This only answers on this computer." });
      // (Drive's files: its uploads are streamed, so it comes before anything reads the body.)
      if (url.pathname.startsWith("/api/drive/")) {
        await handleDrive(req, res, url, isLocalHost(req), () => body(req));
        return;
      }
      // Sharing Drive folders with other people (server/share/api.ts): the owner's own routes, behind the same
      // check as the rest of the API (this computer's page, or a paired phone).
      if (url.pathname === "/api/drive-shares" || url.pathname.startsWith("/api/drive-shares/")) {
        await handleDriveShares(req, res, url.pathname, isLocalHost(req), () => body(req));
        return;
      }
      try {
        await api(req, res, url);
      } catch (e) {
        if (!res.headersSent) json(res, 500, { error: (e as Error).message });
        else res.end();
      }
      return;
    }
    // The MCP server a project's code chat talks to the other chats through (server/code/mcp.ts): only the harness on
    // this computer, with its run's token.
    if (url.pathname.startsWith("/mcp/")) {
      if (refused(req) || !isLocalHost(req) || req.headers.origin) return json(res, 403, { error: "Not for you." });
      try {
        if (await handleMcp(req, res, url.pathname)) return;
      } catch (e) {
        if (!res.headersSent) json(res, 500, { error: (e as Error).message });
        else res.end();
        return;
      }
      return json(res, 404, { error: "No such token." });
    }
    // While developing, Vite serves the page (and passes /api on to this server); once built, it's served from here.
    if (PROD) return serveBuilt(url.pathname, res);
    res
      .writeHead(404, { "Content-Type": "text/plain" })
      .end("This is the API. The page is served by Vite while developing (npm run dev).");
  };
  // A terminal's output streams over a WebSocket (server/term.ts), and so does what a language server says
  // (server/code/editor.ts): this computer only, as the API is.
  server.on("upgrade", (req, socket, head) => {
    let url: URL;
    try {
      url = new URL(req.url || "/", "http://localhost");
    } catch {
      socket.destroy();
      return;
    }
    // The page's long-lived streams, all on one socket (server/eventsSocket.ts): whoever may use the API, a paired phone
    // too, since each stream is asked again with this request's own headers and checked as any request is.
    if (url.pathname === "/api/events/ws") {
      if (refused(req)) socket.destroy();
      else eventsUpgrade(req, socket, head, ports.api);
    }
    // (Never from a phone: a terminal is this computer's whole shell.)
    else if (!isLocalHost(req)) socket.destroy();
    else if (url.pathname.startsWith("/api/term/ws") && !refused(req)) termUpgrade(req, socket, head, url);
    else if (url.pathname === "/api/code/lsp/ws" && !refused(req)) lspUpgrade(req, socket, head, url);
    else socket.destroy();
  });
  try {
    ports.api = await listenFree(server, Number(process.env.PORT) || 8787);
  } catch (e) {
    console.error(`Could not start: ${(e as Error).message}`);
    process.exit(1);
  }
  // An update stops the server so the new version can take the port; the installed app notes where it runs and opens its window.
  // (And the public address of shared folders goes with it: server/share/funnel.ts.)
  onShutdown(async () => {
    await Promise.all([
      closeFunnel(),
      stopShareServer(),
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
    ]);
  });
  started(ports.api);
  // The apps' pages are shown through ports after the API's (or from APP_PORT), each started when first needed.
  startProxies(Number(process.env.APP_PORT) || ports.api + 1);
  // Apps marked to start with the portal, if they aren't running.
  startAppsMarked();
  // Sharing Drive folders: invites and sign-in codes go through Gmail when an account that can send is connected
  // (server/share/api.ts's wireShareMail; the share server itself is started when a share is made or set up).
  wireShareMail();
  // Sharing was on before: the share server and its public address back, for guests. (A test copy has no such state of
  // its own and does nothing; paused, nothing is started.)
  setTimeout(() => void restoreFunnel(), 3000);
  // The local model programs Settings says start by themselves (Ollama; Strata with the model it ran last).
  // (Not onto the card while a game runs: Strata's comes after it, games.ts.)
  startGames();
  setTimeout(async () => {
    const auto = readSettings().ai.autoStart;
    if (auto.ollama) void ensureOllama();
    if (auto.strata) {
      await firstLook();
      if (cardHeld()) afterGame();
      else void ensureStrata();
    }
  }, 2500);
  // SearXNG set up here: have Docker and it running by the time an app searches.
  setTimeout(startSearxngIfSetUp, 4000);
  setTimeout(startMaps, 5000);
  console.log(`${PROD ? `Running at http://localhost:${ports.api}` : `API on port ${ports.api}`} (data in ${DATA})`);
}

main();
