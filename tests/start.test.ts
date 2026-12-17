// What Archmarshal shows when it opens (src/start.ts): the address, then the tab's own memory, then the setting.
// Run: npx tsx tests/start.test.ts
import { hashOf, keepPlace, opening, placeOf } from "../src/start";
import type { StartSettings } from "../shared/types";

const store = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    clear: () => m.clear(),
  };
};
const g = globalThis as any;
g.sessionStorage = store();
g.localStorage = store();
g.location = { hash: "", pathname: "/", search: "" };
g.history = {
  state: null,
  replaceState: (_s: unknown, _t: string, url: string) => {
    g.location.hash = url.startsWith("#") ? url : "";
  },
};

let failed = 0;
const same = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failed++;
    console.log(`WRONG ${name}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
  }
};
const fresh = (hash = "") => {
  g.sessionStorage.clear();
  g.location.hash = hash;
};
const S = (show: StartSettings["show"], more: Partial<StartSettings> = {}): StartSettings => ({
  show,
  project: "",
  app: "",
  ...more,
});

// Addresses
same("project address", placeOf("#project/proj-one-01"), { kind: "project", id: "proj-one-01" });
same("chat address", placeOf("#chat/abc-123"), { kind: "chat", id: "abc-123" });
same("mail address", placeOf("#mail"), { kind: "mail" });
same("no address", placeOf(""), null);
same("not a place", placeOf("#portal-open=x"), null);
same("round trip", placeOf(hashOf({ kind: "app", id: "http://127.0.0.1:5173" })), {
  kind: "app",
  id: "http://127.0.0.1:5173",
});
same("new chat has no address", hashOf({ kind: "chat", id: null }), "");

// The default: a new chat, as it always was.
g.localStorage.clear();
fresh();
same("default", opening(S("new")), { view: { kind: "chat", id: null }, from: "setting" });
// The setting, in a new tab.
same("project setting", opening(S("project", { project: "p-000001" })), {
  view: { kind: "project", id: "p-000001" },
  from: "setting",
});
same("app setting", opening(S("app", { app: "trip" })), { view: { kind: "app", id: "trip" }, from: "setting" });
same("mail setting", opening(S("app", { app: "mail" })), { view: { kind: "mail" }, from: "setting" });
same("project setting with none picked", opening(S("project")), { view: { kind: "chat", id: null }, from: "setting" });
same("left off, nothing kept in this browser", opening(S("last")), {
  view: { kind: "chat", id: null },
  from: "setting",
});
// Where this browser left off: a test isn't kept.
keepPlace({ kind: "project", id: "p-000002" });
keepPlace({ kind: "chat", id: "test-chat" }, true);
fresh();
same("left off (not the test after it)", opening(S("last")), {
  view: { kind: "project", id: "p-000002" },
  from: "last",
});
// A reload: the tab's own memory beats the setting, a new chat too.
fresh();
keepPlace({ kind: "chat", id: null });
same("reload on a new chat, project setting", opening(S("project", { project: "p-000001" })), {
  view: { kind: "chat", id: null },
  from: "tab",
});
keepPlace({ kind: "search" });
same("reload on search (its address)", opening(S("app", { app: "trip" })), {
  view: { kind: "search" },
  from: "address",
});
// The address beats both.
g.location.hash = "#chat/c-0000001";
same("address over tab and setting", opening(S("project", { project: "p-000001" })), {
  view: { kind: "chat", id: "c-0000001" },
  from: "address",
});
fresh("#app/trip");
same("address in a new tab", opening(S("last")), { view: { kind: "app", id: "trip" }, from: "address" });

console.log(failed ? `${failed} wrong` : "All right.");
process.exit(failed ? 1 : 0);
