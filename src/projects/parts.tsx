// Small parts the left bar and a project's view share: the mark that says what a chat is doing, who helps whom, and
// a short word for how long ago.
import { LoaderCircle } from "lucide-react";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { formatShortAgo } from "../i18n/format";
import type { ChatRun, ProjectSummary } from "../../shared/projects";

/** What a chat is doing, at a glance: a spinner while it works, an amber dot when it waits for the person, a red one
 *  when its turn failed, a small dot when it finished since it was last looked at (`unread`), nothing when it's idle.
 *  It always takes the same room, so names line up. */
export function RunMark({ run, unread }: { run?: ChatRun; unread?: boolean }) {
  const { t } = useTranslation("common");
  const s = run?.state || "idle",
    doing = run?.doing;
  const why =
    s === "working"
      ? doing
        ? t("runMark.workingOn", { doing })
        : t("runMark.working")
      : s === "waiting"
        ? doing || t("runMark.waiting")
        : s === "error"
          ? doing
            ? t("runMark.errorWith", { doing })
            : t("runMark.error")
          : unread
            ? t("runMark.unread")
            : "";
  return (
    <span
      className={`row-mark ${s}${s === "idle" && unread ? " unread" : ""}`}
      title={why || undefined}
      role={why ? "img" : undefined}
      aria-label={why || undefined}
    >
      {s === "working" ? <LoaderCircle className="spin" /> : (s !== "idle" || unread) && <i />}
    </span>
  );
}

/** What a project's chats are doing, as one: a chat that waits comes first, then one that works, then one that failed. */
export const stateOfAll = (p: ProjectSummary, of: (chatId: string) => ChatRun["state"] | undefined) =>
  (["waiting", "working", "error"] as const).find((s) => p.chats.some((c) => of(c.id) === s)) || "idle";

type PChat = ProjectSummary["chats"][number];
/** A project's chats sorted out: the ones the person started (`own`), and for each of those the chats it started to
 *  help it, and the ones those started (`of`). */
export function helpersOf(p: ProjectSummary) {
  const by = new Map(p.chats.map((c) => [c.id, c]));
  const top = (c: PChat): PChat => {
    let at = c;
    for (let i = 0; i < 8 && at.startedBy && by.has(at.startedBy); i++) at = by.get(at.startedBy)!;
    return at;
  };
  const own: PChat[] = [],
    of = new Map<string, PChat[]>();
  for (const c of p.chats) {
    const t = top(c);
    if (t === c) own.push(c);
    else of.set(t.id, [...(of.get(t.id) || []), c]);
  }
  return { own, of, top: (id: string) => (by.has(id) ? top(by.get(id)!).id : id) };
}

/** "now", "5m", "2h", "Tue", "3 Dec", in the language shown (src/i18n/format.ts). */
export const shortAgo = (at: number) => formatShortAgo(at, i18n.t("common:time.now"));
