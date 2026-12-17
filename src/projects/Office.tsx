// A project's office, a tab of the code view's side bar: its chats as people at their desks, live. At the top is the
// board: the chats the person started. Under it the agents, the chats those started: all in one room (the sweatshop)
// until the person divides it into departments (OfficeSetup.tsx). Who works types, who waits for the person has an arm
// up, who hit an error holds their head; a finished chat's chair is empty with a tick on the screen, and an idle one's
// desk is dark. Hovering names someone; a click opens a card beside the desk with what it's doing, and Fire, which
// deletes that chat. The chat itself only opens from the card's button. A chat's helpers (Claude's subagents) stay at
// their desks after its turn, as the board's chats do (ProjectSummary's helpers), and everyone keeps their desk from one
// visit to the next (kept in the browser, per project). The pictures: office-art.ts.
import { askConfirm } from "../Ask";
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Pencil, Trash2, X } from "lucide-react";
import type { ChatRun, ProjectSummary } from "../../shared/projects";
import { onBoard, seatOf, type ProjectOffice } from "../../shared/office";
import { agoWords } from "./Overview";
import { OfficeSetup } from "./OfficeSetup";
import { cellFor, pixelRoom } from "./office-pixel";
import { roomSvg, sizeFor, unitsFor, type RoomLook, type Seat, type SeatState } from "./office-art";
import "./office.css";

type PChat = ProjectSummary["chats"][number];
export interface OfficeProps {
  project: ProjectSummary;
  runs: Record<string, ChatRun>;
  /** The office as it's kept; undefined: not set up. */
  office?: ProjectOffice;
  /** Finished since the person last looked at it. */
  isNew: (chat: PChat) => boolean;
  /** The model that suggests rooms (what the project's chats start with), and what it's called. */
  model: string;
  modelName: string;
  /** Keeps it; false: that failed (the project's page says why). */
  onSave: (office: ProjectOffice) => Promise<boolean>;
  onOpen: (chat: string) => void;
  /** Deletes the chat for good (as the left bar's Delete); throws with why it couldn't. */
  onFire: (chat: string) => Promise<void>;
  /** The tab is the one in front. */
  shown: boolean;
}

/** The order the states are listed in, and their texts' keys. */
const STATES: Record<SeatState, string> = {
  working: "office.state.working",
  waiting: "office.state.waiting",
  error: "office.state.error",
  done: "office.state.done",
  idle: "office.state.idle",
};
/** The board's place among the rooms (no room of the person's has such an id). */
const BOARD = "#board";
/** An idle chat keeps its desk this long; of older ones a room shows only as many as make up a small row. */
const RECENT = 14 * 24 * 3600_000,
  AT_LEAST = 4,
  AT_MOST = 12;
/** Who sat at which desk of which room, kept in the browser per project, so a reload seats everyone as before. */
const deskKey = (project: string) => `office-desks:${project}`;
function keptDesks(project: string): Map<string, string[]> {
  try {
    const v = JSON.parse(localStorage.getItem(deskKey(project)) || "{}");
    return new Map(Object.entries(v).filter((e): e is [string, string[]] => Array.isArray(e[1])));
  } catch {
    return new Map();
  }
}

/** How wide words are in the page's font, in bold. */
let pen: CanvasRenderingContext2D | null = null;
export function textWidth(words: string, size: number): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return words.length * size * 0.6;
  pen.font = `700 ${size}px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(words).width;
}

/** A room's picture. The same picture isn't put in the page again, so what moves in it goes on. */
export const Room = memo(function Room({
  look,
  seats,
  width,
  size = 1,
  neon,
  px,
  cell,
}: {
  look: RoomLook & { short?: string };
  seats: Seat[];
  width: number;
  size?: number;
  neon: boolean;
  /** Its width on the screen, and the pixel art's cell (cellFor). */ px: number;
  cell: number;
}) {
  const ids = `of${useId().replace(/[^\w-]/g, "")}`;
  const svg = neon
    ? roomSvg(look, seats, width, size, ids, textWidth)
    : pixelRoom(look, seats, Math.floor(px / cell), cell);
  return useMemo(
    () => <div className="of-frame" role="group" aria-label={look.name} dangerouslySetInnerHTML={{ __html: svg }} />,
    [svg, look.name],
  );
});

export function Office({ project, runs, office, isNew, model, modelName, onSave, onOpen, onFire, shown }: OfficeProps) {
  const { t } = useTranslation("projects");
  const floor = useRef<HTMLDivElement>(null),
    card = useRef<HTMLDivElement>(null);
  const [px, setPx] = useState(0),
    [high, setHigh] = useState(0);
  const [tip, setTip] = useState<{ id: string; x: number; y: number } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [moving, setMoving] = useState(false),
    [setup, setSetup] = useState(false);
  const [firing, setFiring] = useState(false),
    [fireNote, setFireNote] = useState("");

  // The rooms are laid out for the width the side bar has now, with desks as big as its height allows.
  useLayoutEffect(() => {
    const el = floor.current;
    if (!el) return;
    const read = () => {
      const w = el.clientWidth;
      if (w) {
        setPx(w);
        setHigh(el.parentElement!.clientHeight - 16);
      }
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el.parentElement!);
    return () => watch.disconnect();
  }, []);

  // Everyone: the project's chats, and the helpers (Claude's subagents) that those at work have in this turn. A helper
  // is drawn as an agent its chat started; once the turn is over it stays at its desk, idle, as long as an idle agent
  // would (the chat's helpers of the last two weeks, from what its answers kept).
  const { chats, bosses, past, all } = useMemo(() => {
    const chats = [...project.chats],
      bosses = new Map<string, string>(),
      past = new Set<string>(),
      all = { ...runs };
    for (const c of project.chats) {
      const live = runs[c.id]?.helpers || [];
      for (const h of live) {
        const id = `${c.id}/${h.id}`;
        bosses.set(id, c.id);
        chats.push({
          id,
          title: h.name,
          updatedAt: h.since,
          model: c.model,
          place: c.place,
          run: c.run,
          startedBy: c.id,
          color: c.color,
        });
        all[id] = {
          chatId: id,
          state: h.state === "done" ? "idle" : h.state,
          since: h.since,
          ...(h.doing ? { doing: h.doing } : {}),
        };
      }
      for (const h of c.helpers || []) {
        const id = `${c.id}/${h.id}`;
        if (bosses.has(id)) continue;
        bosses.set(id, c.id);
        past.add(id);
        chats.push({
          id,
          title: h.name,
          updatedAt: h.at,
          model: c.model,
          place: c.place,
          run: c.run,
          startedBy: c.id,
          color: c.color,
        });
      }
    }
    return { chats, bosses, past, all };
  }, [project.chats, runs]);
  const byId = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats]);
  const stateOf = (c: PChat): SeatState => {
    const s = all[c.id]?.state;
    return s === "working" || s === "waiting" || s === "error"
      ? s
      : (bosses.has(c.id) && !past.has(c.id)) || isNew(c)
        ? "done"
        : "idle";
  };
  const kept: ProjectOffice = office || { rooms: [] };
  const titleOf = (c: PChat) => c.title || t("page.newChat");

  // Who sits where. Everyone keeps their desk, from one visit to the next too: a newcomer takes the next one.
  const desks = useRef<Map<string, string[]> | null>(null);
  desks.current ??= keptDesks(project.id);
  const now = Date.now();
  const seated = new Map<string, PChat[]>([
    ...kept.rooms.map((r) => [r.id, []] as [string, PChat[]]),
    ["", []],
    [BOARD, []],
  ]);
  for (const c of chats) seated.get(onBoard(c) ? BOARD : seatOf(c, kept, byId))!.push(c);
  let away = 0;
  // (The board has a seat for every chat the person started, idle or not. An agents' room keeps its idle ones a while.)
  const people = (room: string): PChat[] => {
    const all = seated.get(room)!,
      busy = all.filter((c) => stateOf(c) !== "idle"),
      top = room === BOARD;
    const rest = all
      .filter((c) => !busy.includes(c))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, top ? undefined : Math.max(0, AT_MOST - busy.length));
    const here = [...busy, ...rest.filter((c, i) => top || now - c.updatedAt < RECENT || busy.length + i < AT_LEAST)],
      ids = new Set(here.map((c) => c.id));
    away += all.length - here.length;
    const was = (desks.current!.get(room) || []).filter((id) => ids.has(id));
    const order = [...was, ...here.map((c) => c.id).filter((id) => !was.includes(id))];
    desks.current!.set(room, order);
    return order.map((id) => byId.get(id)!);
  };
  const look = kept.open || { kind: "general" as const, colour: "slate" as const };
  const width = unitsFor(px),
    neon = kept.style === "neon";
  // The board comes first, always: the chats the person started. Under it the agents, the chats those started.
  const rooms: { id: string; look: RoomLook & { short?: string }; chats: PChat[] }[] = [
    {
      id: BOARD,
      look: {
        name: neon && width < 360 ? t("office.board") : t("office.boardLong"),
        short: t("office.board"),
        kind: "board",
        colour: "gold",
      },
      chats: people(BOARD),
    },
  ];
  for (const r of kept.rooms)
    rooms.push({ id: r.id, look: { name: r.name, kind: r.kind, colour: r.colour }, chats: people(r.id) });
  // (The open office: every agent's when there are no rooms, else only there while someone sits in it.)
  const others = people("");
  if (!kept.rooms.length || others.length)
    rooms.push({
      id: "",
      look: { name: kept.rooms.length ? t("office.others") : t("office.sweatshop"), ...look },
      chats: others,
    });
  const unit = px / width || 1;
  const size = sizeFor(
    rooms.map((r) => r.chats.length),
    width,
    (high - (away ? 24 : 0)) / unit,
    8 / unit,
  );
  const cell = cellFor(
    px,
    window.devicePixelRatio || 1,
    rooms.map((r) => r.chats.length),
    high - (away ? 24 : 0),
  );
  const count = (s: SeatState) => chats.filter((c) => stateOf(c) === s).length;

  // (Kept once the seating changed: only the rooms there are now.)
  const seating = JSON.stringify(Object.fromEntries(rooms.map((r) => [r.id, desks.current!.get(r.id) || []])));
  useEffect(() => {
    try {
      localStorage.setItem(deskKey(project.id), seating);
    } catch {
      /* full, or not allowed */
    }
  }, [project.id, seating]);

  const at = open ? byId.get(open) : undefined;
  const close = () => {
    setOpen(null);
    setMoving(false);
    setFireNote("");
  };
  useEffect(() => {
    if (!shown) {
      close();
      setTip(null);
    }
  }, [shown]);
  const deskOf = (e: { target: EventTarget | null }) =>
    (e.target as Element | null)?.closest?.<SVGGElement>(".of-desk") || null;
  const deskEl = (id: string) =>
    floor.current?.querySelector<SVGGElement>(`.of-desk[data-chat="${CSS.escape(id)}"]`) || null;

  // The card stands beside its desk: at the right, or the left, or under or over it where neither has room.
  useLayoutEffect(() => {
    const box = card.current,
      desk = open ? deskEl(open) : null;
    floor.current?.querySelectorAll(".of-desk.on").forEach((d) => {
      if (d !== desk) d.classList.remove("on");
    });
    if (open && !desk) return close();
    if (!box || !desk) return;
    desk.classList.add("on");
    const b = desk.querySelector(".of-ring")!.getBoundingClientRect(),
      pane = floor.current!.getBoundingClientRect(),
      w = box.offsetWidth,
      h = box.offsetHeight;
    // (Clear of the side bar, so the other desks stay in reach.)
    const right = pane.right + 8 + w < innerWidth - 8,
      left = b.left - 10 - w > 8;
    const x = right ? pane.right + 8 : left ? b.left - w - 10 : (b.left + b.right - w) / 2;
    const y = right || left ? b.top : b.bottom + 10 + h < innerHeight - 8 ? b.bottom + 10 : b.top - h - 10;
    box.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(y, innerHeight - h - 8))}px`;
  });
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node) && !(floor.current?.contains(e.target as Node) && deskOf(e)))
        close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        const d = deskEl(open);
        close();
        d?.focus();
      }
    };
    const gone = () => close();
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
      window.removeEventListener("resize", gone);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickDesk = (id: string, byKey = false) => {
    setTip(null);
    setMoving(false);
    setFireNote("");
    setOpen((o) => (o === id ? null : id));
    if (byKey) requestAnimationFrame(() => card.current?.querySelector<HTMLElement>(".of-open")?.focus());
  };
  const move = (chat: string, room: string) => {
    setMoving(false);
    void onSave({ ...kept, seats: { ...kept.seats, [chat]: room } });
  };
  const hovered = tip && tip.id !== open ? byId.get(tip.id) : undefined;
  const roomName = (id: string) => kept.rooms.find((r) => r.id === id)?.name || t("office.others");
  const doing = (c: PChat) => (all[c.id]?.state !== "idle" ? all[c.id]?.doing : "") || "";
  // Fire: the chat is deleted for good, as the left bar's Delete does, after the person said yes. Not while it works or
  // waits for them: that's stopped first.
  const busyNow = (c: PChat) => {
    const s = runs[c.id]?.state;
    return s === "working" || s === "waiting";
  };
  const fire = async (c: PChat) => {
    if (
      busyNow(c) ||
      !(await askConfirm({ ask: t("office.fireConfirm", { title: titleOf(c) }), ok: t("office.fireOk"), danger: true }))
    )
      return;
    setFiring(true);
    setFireNote("");
    try {
      await onFire(c.id);
      desks.current!.forEach((ids, room) =>
        desks.current!.set(
          room,
          ids.filter((id) => id !== c.id && !id.startsWith(`${c.id}/`)),
        ),
      );
      close();
    } catch (e) {
      setFireNote((e as Error).message || t("office.fireFailed"));
    }
    setFiring(false);
  };

  return (
    <div className={`of${neon ? "" : " pixel"}`}>
      <div className="of-head">
        {(Object.keys(STATES) as SeatState[]).map((s) => {
          const n = count(s);
          return (
            n > 0 && (
              <span key={s} className={`of-key ${s}`} title={`${n} ${t(STATES[s])}`}>
                <i />
                <b>{n}</b>
                <span className="of-key-word">{t(STATES[s])}</span>
              </span>
            )
          );
        })}
        {!project.chats.length && <span>{t("office.empty")}</span>}
        <span className="fill" />
        <button
          type="button"
          className="icon-btn"
          title={t("office.setupTip")}
          aria-label={t("office.setupTip")}
          onClick={() => {
            close();
            setSetup(true);
          }}
        >
          <Pencil />
        </button>
      </div>
      <div
        className="of-floor"
        onScroll={() => {
          if (open) close();
          setTip(null);
        }}
        onPointerMove={(e) => {
          const id = deskOf(e)?.dataset.chat;
          setTip(id ? { id, x: e.clientX, y: e.clientY } : null);
        }}
        onPointerLeave={() => setTip(null)}
        onClick={(e) => {
          const id = deskOf(e)?.dataset.chat;
          if (id) pickDesk(id);
        }}
        onKeyDown={(e) => {
          const id = deskOf(e)?.dataset.chat;
          if (id && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            pickDesk(id, true);
          }
        }}
      >
        <div className="of-rooms" ref={floor}>
          {px > 0 &&
            rooms.map((r) => (
              <Room
                key={r.id}
                look={r.look}
                width={width}
                size={size}
                neon={neon}
                px={px}
                cell={cell}
                seats={r.chats.map((c) => {
                  const s = stateOf(c);
                  return { id: c.id, state: s, label: `${titleOf(c)}, ${t(STATES[s])}` };
                })}
              />
            ))}
          {away > 0 && <p className="of-away">{t("office.away", { count: away })}</p>}
        </div>
      </div>
      {hovered &&
        createPortal(
          <div
            className="of-tip"
            style={{
              left: Math.min(tip!.x + 14, innerWidth - 270),
              top: tip!.y > innerHeight - 90 ? tip!.y - 62 : tip!.y + 18,
            }}
          >
            <b>{titleOf(hovered)}</b>
            <span>{doing(hovered) || t(STATES[stateOf(hovered)])}</span>
          </div>,
          document.body,
        )}
      {at &&
        createPortal(
          <div className="of-card" ref={card} role="dialog" aria-label={titleOf(at)}>
            <header>
              <h3>{titleOf(at)}</h3>
              <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={close}>
                <X />
              </button>
            </header>
            <div className={`of-card-state ${stateOf(at)}`}>
              <i />
              <b>{t(STATES[stateOf(at)])}</b>
              <span>
                {stateOf(at) === "working" || stateOf(at) === "waiting"
                  ? t("office.started", { when: agoWords(all[at.id]?.since) })
                  : agoWords(all[at.id]?.since || at.updatedAt)}
              </span>
            </div>
            {doing(at) && <div className="of-doing">{doing(at)}</div>}
            {at.last?.text && (
              <p className="of-last">
                {at.last.from === "user" ? t("office.lastYou", { text: at.last.text }) : at.last.text}
              </p>
            )}
            {!onBoard(at) && byId.has(at.startedBy!) && (
              <button
                type="button"
                className="link-btn of-boss"
                onClick={() => {
                  setMoving(false);
                  setOpen(at.startedBy!);
                }}
              >
                {t("office.startedBy", { title: titleOf(byId.get(at.startedBy!)!) })}
              </button>
            )}
            {fireNote && <div className="msg-error of-fire-note">{fireNote}</div>}
            {moving && (
              <div className="of-move" role="menu" aria-label={t("office.moveTip")}>
                {[...kept.rooms.map((r) => r.id), ""].map((id) => {
                  const here = seatOf(at, kept, byId) === id;
                  return (
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={here}
                      key={id}
                      className={`menu-item${here ? " on" : ""}`}
                      onClick={() => move(at.id, id)}
                    >
                      <span className="grow">{roomName(id)}</span>
                      {here && <Check className="tick" />}
                    </button>
                  );
                })}
              </div>
            )}
            <footer>
              {onBoard(at) ? (
                <span className="of-role">{t("office.boardMember")}</span>
              ) : bosses.has(at.id) ? (
                <span className="of-role">{t("office.subagent")}</span>
              ) : kept.rooms.length > 0 ? (
                <button
                  type="button"
                  className="btn small of-room-btn"
                  title={t("office.moveTip")}
                  aria-expanded={moving}
                  onClick={() => setMoving((m) => !m)}
                >
                  <span>{roomName(seatOf(at, kept, byId))}</span>
                  <ChevronDown />
                </button>
              ) : (
                <span />
              )}
              <span className="of-acts">
                {!bosses.has(at.id) && (
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={firing || busyNow(at)}
                    title={busyNow(at) ? t("office.fireBusy") : t("office.fireTip")}
                    aria-label={t("office.fire")}
                    onClick={() => void fire(at)}
                  >
                    <Trash2 />
                  </button>
                )}
                <button
                  type="button"
                  className="btn small primary of-open"
                  onClick={() => {
                    const id = bosses.get(at.id) || at.id;
                    close();
                    onOpen(id);
                  }}
                >
                  {t("office.open")}
                </button>
              </span>
            </footer>
          </div>,
          document.body,
        )}
      {setup && (
        <OfficeSetup
          project={project}
          office={kept}
          model={model}
          modelName={modelName}
          onClose={() => setSetup(false)}
          onSave={async (o) => {
            const ok = await onSave(o);
            if (ok) {
              desks.current!.clear();
              setSetup(false);
            }
            return ok;
          }}
        />
      )}
    </div>
  );
}
