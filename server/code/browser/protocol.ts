// Talking to the browser: one step and its answer, what it says by itself, and waiting for the page to settle.
import { BrowserSays, type Browser, sleep, short } from "./state";

/** One step to the browser; its answer, or an error when none comes in time. */
export function send(b: Browser, method: string, params: object = {}, ms = 10_000): Promise<any> {
  return new Promise((done, fail) => {
    if (b.gone) return fail(new BrowserSays("The browser was closed."));
    const id = ++b.next;
    const timer = setTimeout(() => {
      b.asks.delete(id);
      fail(new BrowserSays(`The browser didn't answer in time (${method}).`));
    }, ms);
    b.asks.set(id, { done, fail, timer });
    try {
      b.ws.send(JSON.stringify({ id, method, params }));
    } catch {
      clearTimeout(timer);
      b.asks.delete(id);
      fail(new BrowserSays("The browser was closed."));
    }
  });
}

/** What the browser says by itself: the page loaded, its console, its requests. */
export function heard(b: Browser, method: string, p: any) {
  const note = (list: string[], line: string) => {
    if (list.length < 60 && !list.includes(line)) list.push(line);
  };
  if (method === "Page.loadEventFired") b.onLoad?.();
  else if (method === "Page.frameNavigated" && !p.frame?.parentId) {
    // (Another page: what the last one's console said is no longer about this one. What was said while this one's
    // own request ran stays.)
    b.url = String(p.frame.url || "");
    b.frame = String(p.frame.id || b.frame);
  } else if (method === "Page.javascriptDialogOpening") {
    note(b.dialogs, `${p.type || "alert"}: ${short(p.message || "", 200)}`);
    void send(b, "Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
  } else if (method === "Runtime.consoleAPICalled" && (p.type === "error" || p.type === "assert")) {
    note(
      b.errors,
      short(
        (p.args || [])
          .map((a: any) =>
            a.value !== undefined
              ? typeof a.value === "string"
                ? a.value
                : JSON.stringify(a.value)
              : a.description || a.unserializableValue || "",
          )
          .join(" "),
      ),
    );
  } else if (method === "Runtime.exceptionThrown") {
    const d = p.exceptionDetails || {},
      at = d.url ? ` (${String(d.url).split("/").pop()}:${(d.lineNumber ?? 0) + 1})` : "";
    note(b.errors, short(`${String(d.exception?.description || d.text || "An error").split("\n")[0]}${at}`));
  } else if (method === "Log.entryAdded" && p.entry?.level === "error" && p.entry.source !== "network") {
    note(b.errors, short(`${p.entry.text}${p.entry.url ? ` (${String(p.entry.url).split("/").pop()})` : ""}`));
  } else if (method === "Network.requestWillBeSent") {
    // (The page's own request starts a new page: the last one's errors aren't about it.)
    if (p.type === "Document" && p.frameId === b.frame && !p.redirectResponse) {
      b.doc = p.requestId;
      b.status = 0;
      b.errors = [];
      b.failed = [];
      b.loading.clear();
    }
    // (A stream of events stays open for good: it isn't "still loading".)
    if (p.type !== "EventSource" && !/^(data|blob|about):/.test(p.request?.url || ""))
      b.loading.set(p.requestId, String(p.request?.url || ""));
    b.lastNet = Date.now();
  } else if (method === "Network.responseReceived") {
    const status = Number(p.response?.status) || 0;
    if (p.requestId === b.doc) b.status = status;
    // (A page without an icon of its own is no fault.)
    if (status >= 400 && !/\/favicon\.ico$/.test(String(p.response.url)))
      note(b.failed, `${status} ${short(p.response.url, 160)}`);
    if (p.type === "EventSource") b.loading.delete(p.requestId);
    b.lastNet = Date.now();
  } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
    const url = b.loading.get(p.requestId);
    b.loading.delete(p.requestId);
    b.lastNet = Date.now();
    if (method === "Network.loadingFailed" && !p.canceled && p.errorText !== "net::ERR_ABORTED" && url)
      note(
        b.failed,
        `${String(p.errorText || "failed")
          .replace(/^net::ERR_/, "")
          .toLowerCase()
          .replace(/_/g, " ")}: ${short(url, 160)}`,
      );
  }
}

/** Waits until the page has stopped loading things for a moment (five seconds at most). */
export async function settle(b: Browser, max = 5000) {
  const t0 = Date.now();
  await sleep(120);
  while (Date.now() - t0 < max && !b.gone) {
    if (!b.loading.size && Date.now() - b.lastNet > 350) break;
    await sleep(80);
  }
  // (One more look at the screen, so what was just drawn is there.)
  await send(
    b,
    "Runtime.evaluate",
    {
      expression: "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))",
      awaitPromise: true,
    },
    1500,
  ).catch(() => {});
}
