// How a project's office is divided: its rooms, each with a name, a look, a colour, and the words that say which chats
// sit there; none at all is one open office. "Suggest rooms" has a model divide it after what the project's chats and
// folders are about (server/office.ts); what it says lands in these fields, and nothing is kept before Save.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle, Plus, Sparkles, TriangleAlert, X } from "lucide-react";
import {
  MAX_ROOMS,
  ROOM_COLOURS,
  type OfficeRoom,
  type ProjectOffice,
  type RoomColour,
  type RoomKind,
} from "../../../shared/office";
import type { ProjectSummary } from "../../../shared/projects";
import { post } from "../../api";
import { accentOf } from "../office-art";
import { paintOf } from "../office-pixel";
import { draftOf, roomCounts, wholeRooms, type Draft } from "./setup-rooms";
import { OpenRow, RoomRow } from "./RoomRow";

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
  const whole = () => wholeRooms(rooms);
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
  const counts = roomCounts(project.chats, whole(), office.seats);
  const look = { looking, setLooking, dotOf };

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
            <RoomRow
              key={r.id}
              r={r}
              count={counts.get(r.id) || 0}
              look={look}
              neon={neon}
              change={change}
              onRemove={() => setRooms(rooms.filter((x) => x.id !== r.id))}
            />
          ))}
          <OpenRow
            name={rooms.length ? t("office.others") : t("office.sweatshop")}
            open={open}
            setOpen={setOpen}
            count={counts.get("") || 0}
            look={look}
            neon={neon}
          />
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
