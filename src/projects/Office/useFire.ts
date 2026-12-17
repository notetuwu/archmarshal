// Fire, on a desk's card in the office: the chat is deleted for good, as the left bar's Delete does, after the person
// said yes; and what the card says while that's done or when it failed.
import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { askConfirm } from "../../Ask";
import type { ChatRun } from "../../../shared/projects";
import type { PChat } from "./types";

/** `desks`: who sits where (the fired chat and its helpers leave theirs); `done`: closes the card once it's done. */
export function useFire({
  runs,
  titleOf,
  onFire,
  desks,
  done,
}: {
  runs: Record<string, ChatRun>;
  titleOf: (c: PChat) => string;
  onFire: (chat: string) => Promise<void>;
  desks: RefObject<Map<string, string[]> | null>;
  done: () => void;
}) {
  const { t } = useTranslation("projects");
  const [firing, setFiring] = useState(false),
    [fireNote, setFireNote] = useState("");
  // Not while it works or waits for them: that's stopped first.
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
      done();
    } catch (e) {
      setFireNote((e as Error).message || t("office.fireFailed"));
    }
    setFiring(false);
  };

  return { firing, fireNote, setFireNote, busyNow, fire };
}
