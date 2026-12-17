// How a project's office is divided: its rooms, each with a name, a look, a colour, and the words that say which chats
// sit there; none at all is one open office. "Suggest rooms" has a model divide it after what the project's chats and
// folders are about (server/office.ts); what it says lands in these fields, and nothing is kept before Save.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, LoaderCircle, Plus, Sparkles, TriangleAlert, X } from "lucide-react";
import {
  MAX_ROOMS,
  ROOM_COLOURS,
  ROOM_KINDS,
  onBoard,
  seatOf,
  type OfficeRoom,
  type ProjectOffice,
  type RoomColour,
  type RoomKind,
} from "../../shared/office";
import type { ProjectSummary } from "../../shared/projects";
import { post } from "../api";
import { accentOf } from "./office-art";
import { cellFor, paintOf } from "./office-pixel";
import { Room } from "./Office";

const KINDS: Record<RoomKind, string> = {
  general: "office.kind.general",
  code: "office.kind.code",
  design: "office.kind.design",
  writing: "office.kind.writing",
  data: "office.kind.data",
  test: "office.kind.test",
  server: "office.kind.server",
  mail: "office.kind.mail",
  maps: "office.kind.maps",
  sound: "office.kind.sound",
};
const COLOURS: Record<RoomColour, string> = {
  green: "office.colour.green",
  violet: "office.colour.violet",
  blue: "office.colour.blue",
  amber: "office.colour.amber",
  rose: "office.colour.rose",
  teal: "office.colour.teal",
  lime: "office.colour.lime",
  slate: "office.colour.slate",
};
interface Draft {
  id: string;
  name: string;
  kind: RoomKind;
  colour: RoomColour;
  words: string;
}
const draftOf = (r: OfficeRoom): Draft => ({ ...r, words: r.words.join(", ") });

export function OfficeSetup({
  project,
  office,
  model,
  modelName,
  onSave,
  onClose,
}: {
  project: ProjectSummary;
  office: ProjectOffice;
  model: string;
  modelName: string;
  onSave: (o: ProjectOffice) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t } = useTranslation("projects");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const [rooms, setRooms] = useState<Draft[]>(() => office.rooms.map(draftOf));
  const [open, setOpen] = useState(() => office.open || { kind: "general" as RoomKind, colour: "slate" as RoomColour });
  const [neon, setNeon] = useState(office.style === "neon"),
    dotOf = (c: RoomColour) => (neon ? accentOf(c) : paintOf(c));
  /** The room whose look is being chosen ("": the open office), or null. */
  const [looking, setLooking] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "suggest" | "save">(""),
    [note, setNote] = useState(""),
    [fine, setFine] = useState(false);
  const asked = useRef<AbortController | null>(null),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      asked.current?.abort();
    };
  }, []);

  const change = (id: string, what: Partial<Draft>) =>
    setRooms((all) => all.map((r) => (r.id === id ? { ...r, ...what } : r)));
  const whole = (): OfficeRoom[] =>
    rooms
      .filter((r) => r.name.trim())
      .map((r) => ({
        ...r,
        name: r.name.trim(),
        words: r.words
          .split(/[,;\n]/)
          .map((w) => w.trim())
          .filter(Boolean),
      }));
  const add = () => {
    const used = new Set(rooms.map((r) => r.colour)),
      id = `r${Date.now().toString(36)}`;
    setRooms([
      ...rooms,
      { id, name: "", kind: "general", colour: ROOM_COLOURS.find((c) => !used.has(c)) || "slate", words: "" },
    ]);
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>(`[data-room="${id}"] input`)?.focus());
  };
  const suggest = async () => {
    setBusy("suggest");
    setNote("");
    setFine(false);
    try {
      const { rooms: found } = await post<{ rooms: OfficeRoom[] }>(`/api/projects/${project.id}/office/suggest`, {
        model,
      });
      if (!alive.current) return;
      const mark = Date.now().toString(36);
      if (found.length) {
        setRooms(found.map((r, i) => ({ ...draftOf(r), id: `r${mark}${i}` })));
        setLooking(null);
      } else setFine(true);
    } catch (e) {
      if (alive.current) setNote((e as Error).message);
    }
    if (alive.current) setBusy("");
  };
  const save = async () => {
    setBusy("save");
    setNote("");
    const ok = await onSave({ ...(neon ? { style: "neon" as const } : {}), rooms: whole(), open, seats: office.seats });
    if (!alive.current) return;
    setBusy("");
    if (!ok) setNote(t("office.setup.notSaved"));
  };
  // How many agents each room would have, as it stands in the fields.
  const trial: ProjectOffice = {
    rooms: whole().map((r) => ({ ...r, words: r.words.map((w) => w.toLowerCase()) })),
    seats: office.seats,
  };
  const byId = new Map(project.chats.map((c) => [c.id, c])),
    counts = new Map<string, number>();
  for (const c of project.chats)
    if (!onBoard(c)) {
      const at = seatOf(c, trial, byId);
      counts.set(at, (counts.get(at) || 0) + 1);
    }

  /** What a room looks like: the button that shows it, and under the row the choice itself. */
  const lookButton = (id: string, v: { kind: RoomKind; colour: RoomColour }) => (
    <button
      type="button"
      className="btn of-look"
      aria-expanded={looking === id}
      title={t("office.setup.lookTip")}
      onClick={() => setLooking((l) => (l === id ? null : id))}
    >
      <i style={{ background: dotOf(v.colour) }} />
      <span>{t(KINDS[v.kind])}</span>
      <ChevronDown />
    </button>
  );
  const lookChoice = (
    name: string,
    v: { kind: RoomKind; colour: RoomColour },
    set: (w: { kind?: RoomKind; colour?: RoomColour }) => void,
  ) => (
    <div className="of-choice">
      <Room
        look={{ name, ...v }}
        seats={[]}
        width={389}
        neon={neon}
        px={389}
        cell={cellFor(389, window.devicePixelRatio || 1, [0])}
      />
      <div className="of-chips" role="radiogroup" aria-label={t("office.setup.look")}>
        {ROOM_KINDS.map((k) => (
          <button
            type="button"
            key={k}
            role="radio"
            aria-checked={v.kind === k}
            className={`chip${v.kind === k ? " on" : ""}`}
            onClick={() => set({ kind: k })}
          >
            {t(KINDS[k])}
          </button>
        ))}
      </div>
      <div className="of-chips" role="radiogroup" aria-label={t("office.setup.colour")}>
        {ROOM_COLOURS.map((c) => (
          <button
            type="button"
            key={c}
            role="radio"
            aria-checked={v.colour === c}
            className={`of-dot${v.colour === c ? " on" : ""}`}
            title={t(COLOURS[c])}
            aria-label={t(COLOURS[c])}
            style={{ background: dotOf(c) }}
            onClick={() => set({ colour: c })}
          />
        ))}
      </div>
    </div>
  );

  return (
    <dialog
      ref={dialog}
      className="dialog wide of-setup"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        className="dialog-in"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void save();
        }}
      >
        <div className="dialog-head">
          <h3>{t("office.setup.title")}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={onClose}>
            <X />
          </button>
        </div>
        <p className="muted of-say">{t("office.setup.hint")}</p>
        <div className="of-style">
          <span>{t("office.setup.style")}</span>
          <div className="seg">
            <button type="button" className={neon ? "" : "on"} aria-pressed={!neon} onClick={() => setNeon(false)}>
              {t("office.setup.pixel")}
            </button>
            <button type="button" className={neon ? "on" : ""} aria-pressed={neon} onClick={() => setNeon(true)}>
              {t("office.setup.neon")}
            </button>
          </div>
        </div>
        <div className="of-rows">
          {rooms.map((r) => (
            <div key={r.id} className="of-row" data-room={r.id}>
              <div className="of-row-line">
                <input
                  value={r.name}
                  maxLength={24}
                  placeholder={t("office.setup.name")}
                  aria-label={t("office.setup.name")}
                  onChange={(e) => change(r.id, { name: e.target.value })}
                />
                {lookButton(r.id, r)}
                <span className="of-count">{t("office.setup.chats", { count: counts.get(r.id) || 0 })}</span>
                <button
                  type="button"
                  className="icon-btn"
                  title={t("office.setup.remove")}
                  onClick={() => setRooms(rooms.filter((x) => x.id !== r.id))}
                >
                  <X />
                </button>
              </div>
              <input
                value={r.words}
                placeholder={t("office.setup.words")}
                aria-label={t("office.setup.wordsAria", { name: r.name })}
                onChange={(e) => change(r.id, { words: e.target.value })}
              />
              {looking === r.id && lookChoice(r.name || t("office.setup.name"), r, (w) => change(r.id, w))}
            </div>
          ))}
          <div className="of-row">
            <div className="of-row-line">
              <b className="of-row-name">{rooms.length ? t("office.others") : t("office.sweatshop")}</b>
              {lookButton("", open)}
              <span className="of-count">{t("office.setup.chats", { count: counts.get("") || 0 })}</span>
              <span className="of-row-gap" />
            </div>
            {looking === "" &&
              lookChoice(rooms.length ? t("office.others") : t("office.sweatshop"), open, (w) =>
                setOpen((o) => ({ ...o, ...w })),
              )}
          </div>
        </div>
        <div className="of-setup-acts">
          <button type="button" className="btn small" disabled={rooms.length >= MAX_ROOMS} onClick={add}>
            <Plus /> {t("office.setup.add")}
          </button>
          <button
            type="button"
            className="btn small"
            disabled={!!busy || !model}
            title={t("office.setup.suggestTip", { model: modelName })}
            onClick={suggest}
          >
            {busy === "suggest" ? <LoaderCircle className="spin" /> : <Sparkles />}{" "}
            {busy === "suggest" ? t("office.setup.suggesting") : t("office.setup.suggest")}
          </button>
        </div>
        {fine && <p className="muted of-say">{t("office.setup.noneNeeded")}</p>}
        {note && (
          <div className="msg-error">
            <TriangleAlert /> <span>{note}</span>
          </div>
        )}
        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>
            {t("common:actions.cancel")}
          </button>
          <button type="submit" className="btn primary" disabled={!!busy}>
            {t("common:actions.save")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
