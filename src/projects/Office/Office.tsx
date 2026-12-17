// The office itself: the head, the rooms with everyone at their desks, the name shown on hovering a desk, the card
// a click opens beside it, and the dialog that divides the office into rooms.
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectOffice } from "../../../shared/office";
import { unitsFor, type SeatState } from "../office-art";
import { keptDesks, deskKey } from "./desks";
import { everyone } from "./everyone";
import { seatRooms, sizesFor } from "./seat";
import { useCard } from "./useCard";
import { useFloorSize } from "./useFloorSize";
import { useFire } from "./useFire";
import type { OfficeProps, PChat } from "./types";
import { DeskCard } from "./DeskCard";
import { OfficeHead } from "./OfficeHead";
import { OfficeSetup } from "./OfficeSetup";
import { DeskTip } from "./DeskTip";
import { Floor } from "./Floor";
import "./office-floor.css";
import "./office-moves.css";
import "./office-card.css";
import "./office-setup.css";

export function Office({ project, runs, office, isNew, model, modelName, onSave, onOpen, onFire, shown }: OfficeProps) {
  const { t } = useTranslation("projects");
  const floor = useRef<HTMLDivElement>(null),
    card = useRef<HTMLDivElement>(null);
  const { px, high } = useFloorSize(floor);
  const [tip, setTip] = useState<{ id: string; x: number; y: number } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [moving, setMoving] = useState(false),
    [setup, setSetup] = useState(false);

  // Everyone: the project's chats, and the helpers that those at work have in this turn (everyone.ts).
  const { chats, bosses, past, all } = useMemo(() => everyone(project.chats, runs), [project.chats, runs]);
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
  const { firing, fireNote, setFireNote, busyNow, fire } = useFire({
    runs,
    titleOf,
    onFire,
    desks,
    done: () => close(),
  });
  const width = unitsFor(px),
    neon = kept.style === "neon";
  // The board comes first, always: the chats the person started. Under it the agents, the chats those started.
  const { rooms, away } = seatRooms({
    chats,
    byId,
    kept,
    stateOf,
    desks: desks.current,
    width,
    neon,
    names: {
      board: t("office.board"),
      boardLong: t("office.boardLong"),
      others: t("office.others"),
      sweatshop: t("office.sweatshop"),
    },
  });
  const { size, cell } = sizesFor(rooms, away, px, high, width);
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
  useCard(open, card, floor, close);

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
  return (
    <div className={`of${neon ? "" : " pixel"}`}>
      <OfficeHead
        count={count}
        empty={!project.chats.length}
        onSetup={() => {
          close();
          setSetup(true);
        }}
      />
      <Floor
        floor={floor}
        rooms={rooms}
        away={away}
        px={px}
        width={width}
        size={size}
        cell={cell}
        neon={neon}
        stateOf={stateOf}
        titleOf={titleOf}
        onScroll={() => {
          if (open) close();
          setTip(null);
        }}
        setTip={setTip}
        pickDesk={pickDesk}
      />
      {hovered && <DeskTip tip={tip!} who={hovered} titleOf={titleOf} stateOf={stateOf} doing={doing} />}
      {at && (
        <DeskCard
          at={at}
          card={card}
          byId={byId}
          bosses={bosses}
          all={all}
          kept={kept}
          titleOf={titleOf}
          stateOf={stateOf}
          doing={doing}
          roomName={roomName}
          busyNow={busyNow}
          moving={moving}
          setMoving={setMoving}
          setOpen={setOpen}
          firing={firing}
          fireNote={fireNote}
          fire={fire}
          move={move}
          close={close}
          onOpen={onOpen}
        />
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
