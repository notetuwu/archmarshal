// A complete app in one file, to copy from: a notes list. No dependencies; run it with `node server.mjs`, then add
// http://127.0.0.1:4100 under Settings → Apps. It shows everything an app can do:
//   - a manifest (who it is, its tools, example questions)
//   - tools the chat's model calls (add_note, list_notes), returning text for the model and a card for the person
//   - buttons on a card: one that pins a note as what the chat is about, one that calls a tool directly (delete)
//   - a page of its own, shown inside the portal in the portal's colours, that reacts when the chat changed something
//   - a tool that shows the page at what was asked for (show_notes returns `open`), and a page that tells the portal
//     what it shows (`portal-view`), so "that one" means something to the model and the tool gets it as context.view
// docs/apps.md explains each part.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const PORT = Number(process.env.PORT) || 4100;
const FILE = path.join(import.meta.dirname, "notes.json");
let notes = (() => {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return [];
  }
})();
const save = () => fs.writeFileSync(FILE, JSON.stringify(notes, null, 2));

const MANIFEST = {
  protocol: 1,
  id: "notes",
  name: "Notes",
  version: "1.0.0",
  icon: "file",
  description: "A list of short notes.",
  page: "/",
  guide:
    "notes_add_note keeps something the user wants to remember; notes_list_notes answers what's kept (optionally only those containing a word); notes_show_notes shows the Notes page itself, filtered or at one note.",
  examples: ["Note that the plumber comes on Friday at 9.", "What notes do I have?"],
  tools: [
    {
      name: "add_note",
      label: "Writing it down",
      description: "Keeps a short note for the user.",
      parameters: {
        type: "object",
        properties: { text: { type: "string", description: "The note, in a sentence." } },
        required: ["text"],
      },
    },
    {
      name: "list_notes",
      label: "Looking at your notes",
      description: "Lists the user's notes, newest first. Shown to them as a card.",
      parameters: {
        type: "object",
        properties: { containing: { type: "string", description: "Only notes with this word. Leave out for all." } },
      },
    },
    // Shows the page (its answer has `open`), at a word or at one note; `saying` is what conversation mode says aloud
    // when the model calls it without a word of its own first.
    {
      name: "show_notes",
      label: "Showing your notes",
      saying: "Showing your notes",
      description:
        "Shows the user the Notes page, optionally only the notes with a word, or with one note picked out (by its id, as the page says what's on screen).",
      parameters: {
        type: "object",
        properties: {
          containing: { type: "string", description: "Only notes with this word. Leave out for all." },
          note: { type: "string", description: "The id of one note to pick out." },
        },
      },
    },
    // Only for the Delete button on the card (hidden: the model is never offered it).
    {
      name: "delete_note",
      hidden: true,
      description: "Deletes a note (the button on the list).",
      parameters: { type: "object", properties: { id: { type: "string" } } },
    },
  ],
};

/** The notes as a card: a list, each note with two buttons. */
function listCard(word = "") {
  const shown = notes.filter((n) => !word || n.text.toLowerCase().includes(word.toLowerCase()));
  return {
    kicker: "List",
    title: `${shown.length} note${shown.length === 1 ? "" : "s"}`,
    ...(word ? { text: `containing "${word}"` } : {}),
    rows: shown.map((n) => ({
      title: n.text,
      right: n.at.slice(0, 10),
      actions: [
        // Pins this note above the message box; `value` comes back as context.focus in every later tool call.
        { do: "ask", label: "Ask about this note", focus: { label: n.text.slice(0, 40), value: { note: n.id } } },
        // Calls a tool directly, without the model. The card it returns replaces this one.
        { do: "call", label: "Delete", tool: "delete_note", args: { id: n.id, word }, confirm: "Delete this note?" },
      ],
    })),
    actions: [{ do: "open", label: "Open Notes" }],
  };
}

const TOOLS = {
  add_note({ text }) {
    if (!String(text || "").trim()) throw new Error("A note needs some text.");
    notes.unshift({
      id: Math.random().toString(36).slice(2, 10),
      text: String(text).trim().slice(0, 500),
      at: new Date().toISOString(),
    });
    save();
    return { text: `Noted: "${notes[0].text}". There are ${notes.length} notes now.`, card: listCard() };
  },
  list_notes({ containing }, context) {
    // (When the person picked a note with "Ask about this note", context.focus is that button's value.)
    const about = notes.find((n) => n.id === context.focus?.note);
    const word = String(containing || "");
    return {
      text: `${about ? `The user is asking about the note "${about.text}" (written ${about.at}).\n` : ""}Their notes${word ? ` containing "${word}"` : ""} (shown to them as a card, so don't repeat the list):\n${
        notes
          .filter((n) => !word || n.text.toLowerCase().includes(word.toLowerCase()))
          .map((n) => `- ${n.at.slice(0, 10)}: ${n.text}`)
          .join("\n") || "(none)"
      }`,
      card: listCard(word),
    };
  },
  show_notes({ containing, note }, context) {
    const word = String(containing || ""),
      picked = notes.find((n) => n.id === note);
    if (note && !picked)
      throw new Error(
        `There's no note ${note}.${context.view ? ` On screen now: ${context.view.items?.map((i) => `${i.id} "${i.label}"`).join(", ") || context.view.text}` : ""}`,
      );
    const shown = notes.filter((n) => !word || n.text.toLowerCase().includes(word.toLowerCase()));
    // `open` shows the page now, handed this (as "portal-open"), when the person asked in their own message.
    return {
      text: `The Notes page shows ${shown.length} note${shown.length === 1 ? "" : "s"}${word ? ` containing "${word}"` : ""}${picked ? `, with "${picked.text}" picked out` : ""}.`,
      open: { containing: word, note: picked?.id || "" },
    };
  },
  delete_note({ id, word }) {
    const gone = notes.find((n) => n.id === id);
    notes = notes.filter((n) => n.id !== id);
    save();
    return {
      text: gone ? `The user deleted the note "${gone.text}".` : "That note was already gone.",
      card: listCard(String(word || "")),
    };
  },
};

// The page. Inside the portal, `window.__PORTAL__` is set and the variables below (--bg, --ink, --accent…) are the
// portal's; on its own, the fallbacks after the commas apply.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Notes</title><style>
  body { margin: 0; padding: 32px; background: var(--bg, #fff); color: var(--ink, #222); font: var(--font-size, 15px)/1.5 var(--font, system-ui, sans-serif); }
  h1 { font-size: 1.4em; } li { padding: 10px 14px; margin: 8px 0; list-style: none; background: var(--panel, #f4f4f4); border: 1px solid var(--line, #ddd); border-radius: var(--radius, 8px); }
  li.picked { border-color: var(--accent, #c00); } small { color: var(--muted, #777); float: right; } ul { padding: 0; max-width: 640px; }
</style></head><body><h1>Notes</h1><p id="where"></p><ul id="list"></ul><script>
  let picked = "", word = "";
  // A target handed over before the page was loaded comes in the address.
  try { const t = JSON.parse(decodeURIComponent((location.hash.match(/portal-open=([^&]*)/) || [])[1] || "null")); if (t) { picked = t.note || ""; word = t.containing || ""; } } catch {}
  const load = () => fetch("/api/notes").then((r) => r.json()).then((all) => {
    const notes = all.filter((n) => !word || n.text.toLowerCase().includes(word.toLowerCase()));
    document.getElementById("list").innerHTML = notes.map((n) => '<li class="' + (n.id === picked ? "picked" : "") + '"><small>' + n.at.slice(0, 10) + "</small>" + n.text.replace(/</g, "&lt;") + "</li>").join("") || "<li>No notes yet. Ask the chat to note something.</li>";
    // What's on screen, for the portal: the chat then knows what "the second one" is.
    const p = notes.find((n) => n.id === picked);
    if (parent !== window) parent.postMessage({ type: "portal-view", app: "notes", view: {
      title: word ? 'Notes containing "' + word + '"' : "All notes",
      text: notes.length + " note" + (notes.length === 1 ? "" : "s") + " listed, newest first." + (p ? ' Picked out: "' + p.text + '".' : ""),
      items: notes.slice(0, 20).map((n) => ({ id: n.id, label: n.text.slice(0, 100) })),
    } }, "*");
  });
  document.getElementById("where").textContent = window.__PORTAL__ ? "Shown inside " + window.__PORTAL__.name + ", in its colours." : "Running on its own.";
  addEventListener("message", (e) => {
    const d = e.data || {};
    if (d.type === "portal-theme") document.getElementById("portal-theme").textContent = d.css;   // the look changed
    if (d.type === "portal-refresh") load();                                                      // the chat changed the notes
    if (d.type === "portal-open") { picked = (d.target || {}).note || ""; word = (d.target || {}).containing || ""; load(); }   // a target to show
  });
  if (parent !== window) parent.postMessage({ type: "portal-app-ready", app: "notes" }, "*");
  load();
</script></body></html>`;

const json = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};
http
  .createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    if (req.method === "GET" && url.pathname === "/api/portal/manifest") return json(res, 200, MANIFEST);
    const tool = url.pathname.match(/^\/api\/portal\/tools\/(\w+)$/);
    if (req.method === "POST" && tool) {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { args = {}, context = {} } = JSON.parse(raw || "{}");
      if (!TOOLS[tool[1]]) return json(res, 404, { error: "No such tool." });
      // A tool that fails answers with an error the model (and the person) can read.
      try {
        return json(res, 200, TOOLS[tool[1]](args, context));
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
    }
    if (req.method === "GET" && url.pathname === "/api/notes") return json(res, 200, notes);
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(PAGE);
    }
    json(res, 404, { error: "Not found" });
  })
  .listen(PORT, "127.0.0.1", () => console.log(`Notes app on http://127.0.0.1:${PORT}`));
