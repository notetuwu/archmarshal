// The examples page's script (build.ts puts it into index.html): the office as the app draws it, with made-up chats.
import { roomSvg, sizeFor, unitsFor, type RoomLook, type Seat, type SeatState } from "../../src/projects/office-art";
import { cellFor, pixelRoom } from "../../src/projects/office-pixel";
import { ROOM_COLOURS, ROOM_KINDS, type RoomColour, type RoomKind } from "../../shared/office";

interface Chat { id: string; title: string; state: SeatState; doing?: string; last?: string; by?: string; sub?: boolean }
interface Room { look: RoomLook & { short?: string }; chats: Chat[] }
const STATE: Record<SeatState, string> = { working: "working", waiting: "waiting for you", error: "hit an error", done: "finished", idle: "out of the office" };
const c = (title: string, state: SeatState, doing = "", last = "", by = "", sub = false): Chat => ({ id: title.toLowerCase().replace(/\W+/g, "-"), title, state, doing, last, by, sub });
const board = (...chats: Chat[]): Room => ({ look: { name: "Board of directors", short: "Board", kind: "board", colour: "gold" }, chats });
const room = (name: string, kind: RoomKind, colour: RoomColour, ...chats: Chat[]): Room => ({ look: { name, kind, colour }, chats });

const THEME = "Redo the theme settings", RELEASE = "Get 0.5 ready", MAIL = "Mail overhaul", CHECK = "Check everything before 0.5";
const SCENES: Record<string, { name: string; say: string; rooms: Room[] }> = {
  start: { name: "Without departments", say: "How every project starts: the chats you opened on the board, the agents they started in the sweatshop.", rooms: [
    board(c(THEME, "working", "Reading the plan", "Two agents are on it: one does the wallpaper picker, one the left bar."), c(RELEASE, "waiting", "Has a question", "Should the release notes mention the office?")),
    room("Sweatshop", "general", "slate", c("Wallpaper picker", "working", "Editing src/WallpaperPicker.tsx", "The picker shows the picture at its real size now.", THEME), c("Left bar jumps when it folds", "waiting", "Waiting for your OK: npx vite build", "Fixed. I'd like to build it and look.", THEME), c("Release notes", "working", "Writing docs/release-notes/0.5.0.md", "", RELEASE), c("Find the flaky test", "idle", "", "It was a clock that ran backwards.", RELEASE)),
  ] },
  rooms: { name: "With departments", say: "The same project divided into rooms. A chat sits where the words in its title belong.", rooms: [
    board(c(THEME, "working", "Reading the plan"), c(RELEASE, "waiting", "Has a question"), c(MAIL, "done", "", "Sorting and the summaries are in.")),
    room("Interface", "design", "violet", c("Wallpaper picker", "working", "Editing src/WallpaperPicker.tsx", "", THEME), c("Left bar jumps when it folds", "waiting", "Waiting for your OK: npx vite build", "", THEME), c("Icons for the skills page", "idle", "", "Nine icons, all on one grid.", THEME)),
    room("Mail", "mail", "blue", c("Mail summary in German", "working", "Writing server/mail-ai.ts", "", MAIL), c("Sort mail by sender", "done", "", "Done, and kept per account.", MAIL)),
    room("Server", "server", "teal", c("Strata idle stop", "working", "Running npx tsc", "", RELEASE), c("Faster start", "error", "The model stopped answering", "", RELEASE)),
    room("Docs", "writing", "amber", c("Release notes", "working", "Writing docs/release-notes/0.5.0.md", "", RELEASE)),
  ] },
  swarm: { name: "A swarm", say: "Four chats of yours, one at work: it sent out subagents. They sit with the agents while its turn runs, then leave.", rooms: [
    board(c(CHECK, "working", "Waiting for eight helpers"), c(THEME, "idle"), c(RELEASE, "idle"), c(MAIL, "idle")),
    room("Sweatshop", "general", "slate", ...["left bar", "mail", "voice", "theme", "docs", "server", "terminal", "search"].map((x, i) => c(`Check ${x}`, (["working", "working", "done", "working", "working", "waiting", "working", "error"] as SeatState[])[i], ["Reading src/Sidebar.tsx", "Reading server/mail-ai.ts", "", "Searching for --accent", "Read docs/ui.md", "Waiting for your OK: npx tsx tests/runs.test.ts", "Reporting back", "Stopped"][i], "", CHECK, true))),
  ] },
  states: { name: "Every state", say: "Typing, hand up and a question, hands on the head, a tick on the screen, and a dark desk.", rooms: [
    board(...(Object.keys(STATE) as SeatState[]).map((s) => c(`A director who is ${STATE[s]}`, s))),
    room("Agents", "code", "green", ...(Object.keys(STATE) as SeatState[]).map((s) => c(`An agent who is ${STATE[s]}`, s))),
  ] },
  people: { name: "The people", say: "Everyone gets their looks from their chat, and keeps them.", rooms: [room("People", "general", "teal", ...Array.from({ length: 24 }, (_, i) => c(`Person ${i + 1}`, "working")))] },
  night: { name: "Nobody in", say: "All chats idle. The board keeps a seat for every chat you started.", rooms: [board(c(THEME, "idle"), c(RELEASE, "idle"), c(MAIL, "idle")), room("Sweatshop", "general", "slate", c("Wallpaper picker", "idle"), c("Release notes", "idle"))] },
};
const LOOKS: Record<RoomKind, string> = { general: "Office", code: "Code", design: "Design studio", writing: "Writing", data: "Charts", test: "Test lab", server: "Server room", mail: "Mail room", maps: "Maps", sound: "Sound studio" };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (x) => `&#${x.charCodeAt(0)};`);
const pen = document.createElement("canvas").getContext("2d")!;
const text = (w: string, size: number) => { pen.font = `700 ${size}px ${getComputedStyle(document.body).fontFamily}`; return pen.measureText(w).width; };
let scene = "rooms", neon = false, width = 300, open = "";
const seat = (x: Chat): Seat => ({ id: x.id, state: x.state, label: `${x.title}, ${STATE[x.state]}` });

function draw() {
  close();
  const all = scene === "looks", list = all ? ROOM_KINDS.map((k, i) => room(LOOKS[k], k, ROOM_COLOURS[i % ROOM_COLOURS.length], c(`${k} one`, "working"), c(`${k} two`, "working"))) : SCENES[scene].rooms;
  const pane = $("pane"), floor = $("floor");
  pane.className = `of${neon ? "" : " pixel"}${all ? " all" : ""}`;
  pane.style.width = all ? "" : `${width}px`;
  const px = all ? 300 : floor.clientWidth, high = floor.parentElement!.clientHeight - 16, units = unitsFor(px), unit = px / units, counts = list.map((r) => r.chats.length);
  const size = all ? 1 : sizeFor(counts, units, high / unit, 8 / unit), cell = cellFor(px, devicePixelRatio || 1, all ? [99] : counts, all ? 0 : high);
  floor.innerHTML = list.map((r, i) => {
    const seats = r.chats.map(seat), look = neon && units < 360 && r.look.short ? { ...r.look, name: r.look.short } : r.look;
    return `<div class="of-frame">${neon ? roomSvg(look, seats, units, size, `x${i}`, text) : pixelRoom(look, seats, Math.floor(px / cell), cell)}</div>`;
  }).join("");
  const chats = list.flatMap((r) => r.chats);
  $("head").innerHTML = (Object.keys(STATE) as SeatState[]).map((s) => [s, chats.filter((x) => x.state === s).length] as const).filter(([, n]) => n).map(([s, n]) => `<span class="of-key ${s}"><i></i><b>${n}</b><span class="of-key-word">${STATE[s]}</span></span>`).join("");
  $("say").textContent = all ? "The ten looks a department can have, in the eight colours." : SCENES[scene].say;
  $("width-box").hidden = all;
  for (const b of document.querySelectorAll<HTMLElement>("[data-scene]")) b.classList.toggle("on", b.dataset.scene === scene);
  for (const b of document.querySelectorAll<HTMLElement>("[data-style]")) b.classList.toggle("on", (b.dataset.style === "neon") === neon);
}

const chatOf = (id: string) => Object.hasOwn(SCENES, scene) ? SCENES[scene].rooms.flatMap((r) => r.chats.map((x) => ({ x, r }))).find((e) => e.x.id === id) : undefined;
const deskAt = (e: Event) => (e.target as Element).closest?.<SVGGElement>(".of-desk") || null;
function close() { open = ""; $("card").hidden = true; $("tip").hidden = true; document.querySelectorAll(".of-desk.on").forEach((d) => d.classList.remove("on")); }
function show(id: string) {
  const at = chatOf(id), desk = document.querySelector<SVGGElement>(`.of-desk[data-chat="${CSS.escape(id)}"]`), card = $("card");
  close();
  if (!at || !desk) return;
  const { x, r } = at, boss = x.by ? `<button type="button" class="link-btn of-boss" data-go="${esc(x.by.toLowerCase().replace(/\W+/g, "-"))}">Started by ${esc(x.by)}</button>` : "";
  open = id; desk.classList.add("on"); card.hidden = false;
  card.innerHTML = `<header><h3>${esc(x.title)}</h3><button type="button" class="icon-btn" aria-label="Close" data-close>✕</button></header><div class="of-card-state ${x.state}"><i></i><b>${STATE[x.state]}</b></div>${x.doing ? `<div class="of-doing">${esc(x.doing)}</div>` : ""}${x.last ? `<p class="of-last">${esc(x.last)}</p>` : ""}${boss}<footer><span class="of-role">${r.look.kind === "board" ? "On the board" : x.sub ? "Subagent" : esc(r.look.name)}</span><button type="button" class="btn small primary">Open chat</button></footer>`;
  const b = desk.getBoundingClientRect(), p = $("pane").getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight;
  card.style.left = `${p.right + 8 + w < innerWidth ? p.right + 8 : Math.max(8, b.left - w - 10)}px`;
  card.style.top = `${Math.max(8, Math.min(b.top, innerHeight - h - 8))}px`;
}
$("floor").addEventListener("click", (e) => { const id = deskAt(e)?.dataset.chat; if (id && id !== open) show(id); else close(); });
$("floor").addEventListener("keydown", (e) => { const id = deskAt(e)?.dataset.chat; if (id && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); show(id); } });
$("floor").addEventListener("pointermove", (e) => {
  const at = chatOf(deskAt(e)?.dataset.chat || ""), tip = $("tip");
  tip.hidden = !at || at.x.id === open;
  if (!at || tip.hidden) return;
  tip.innerHTML = `<b>${esc(at.x.title)}</b><span>${esc(at.x.doing || STATE[at.x.state])}</span>`;
  tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 270)}px`; tip.style.top = `${e.clientY > innerHeight - 90 ? e.clientY - 62 : e.clientY + 18}px`;
});
$("floor").addEventListener("pointerleave", () => { $("tip").hidden = true; });
$("card").addEventListener("click", (e) => { const el = e.target as HTMLElement; if (el.closest("[data-close]")) close(); const go = el.closest<HTMLElement>("[data-go]")?.dataset.go; if (go) show(go); });
addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
$("scenes").innerHTML = [...Object.entries(SCENES).map(([id, s]) => [id, s.name]), ["looks", "Every room"]].map(([id, name]) => `<button type="button" data-scene="${id}">${name}</button>`).join("");
document.addEventListener("click", (e) => { const b = (e.target as Element).closest?.<HTMLElement>("[data-scene], [data-style]"); if (!b) return; if (b.dataset.scene) scene = b.dataset.scene; if (b.dataset.style) neon = b.dataset.style === "neon"; draw(); });
$<HTMLInputElement>("width").addEventListener("input", (e) => { width = Number((e.target as HTMLInputElement).value); $("width-say").textContent = `${width} px`; draw(); });
addEventListener("resize", draw);
draw();
