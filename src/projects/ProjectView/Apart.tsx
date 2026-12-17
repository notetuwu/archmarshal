// Above a chat that works in a separate copy of the project: one line that says so and how much it changed, with the
// way to look at that (Changes.tsx) and to bring it into the project, or to throw it away.
import { askConfirm } from "../../Ask";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Ellipsis, Files, LoaderCircle, Trash2, TriangleAlert, X } from "lucide-react";
import { api, post } from "../../api";
import { useAway } from "../useAway";
import type { Diff } from "./diff";
import type { PChat } from "./types";
import { Changes } from "./Changes";

/** Above a chat that works in a separate copy of the project: one line that says so and how much it changed, with
 *  the way to look at that and to bring it into the project. Once it's brought over, the line says so until the
 *  project is opened again. */
export function Apart({
  project,
  chat,
  busy,
  onChanged,
}: {
  project: string;
  chat: PChat;
  busy: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation("projects");
  const at = `/api/projects/${project}/chats/${chat.id}`,
    ended = chat.place.ended;
  const [diff, setDiff] = useState<Diff | null>(null);
  const [review, setReview] = useState(false);
  const [doing, setDoing] = useState<"" | "merge" | "discard">("");
  const [note, setNote] = useState<{ text: string; files?: string[] } | null>(null);
  const [menu, setMenu] = useState(false),
    menuEl = useAway(menu, () => setMenu(false));
  /** It was brought over (or thrown away) while this view was open: said until the project is opened again. */
  const [just, setJust] = useState("");
  // What it changed, read when it's shown and again whenever it stops working.
  const read = useCallback(() => {
    if (!ended) api<Diff>(`${at}/diff`).then(setDiff, () => setDiff(null));
  }, [at, ended]);
  useEffect(() => {
    read();
  }, [busy, read]);
  const bring = async () => {
    if (doing) return;
    setDoing("merge");
    setNote(null);
    try {
      const res = await fetch(`${at}/merge`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }),
        r = await res.json().catch(() => null);
      if (res.ok) {
        setJust("merged");
        setReview(false);
        onChanged();
      }
      // (The server says why: lines changed on both sides, or edits in the folder that aren't committed.)
      else
        setNote(
          r?.conflicts?.length
            ? { text: r?.error || t("apart.conflict"), files: r.conflicts }
            : { text: r?.error || t("apart.error") },
        );
    } catch (e) {
      setNote({ text: (e as Error).message });
    }
    setDoing("");
  };
  const discard = async () => {
    setMenu(false);
    if (
      doing ||
      !(await askConfirm({
        ask: t("apart.discardConfirm", { title: chat.title }),
        ok: t("common:ask.discard"),
        danger: true,
      }))
    )
      return;
    setDoing("discard");
    setNote(null);
    try {
      await post(`${at}/discard`, {});
      setJust("discarded");
      setReview(false);
      onChanged();
    } catch (e) {
      setNote({ text: (e as Error).message });
    }
    setDoing("");
  };
  if (ended && !just) return null;
  if (ended || just)
    return (
      <div className="pj-apart done">
        <Files />
        <span className="pj-apart-what">{(just || ended) === "merged" ? t("apart.merged") : t("apart.discarded")}</span>
      </div>
    );
  const n = diff?.files.length || 0;
  return (
    <div className={`pj-apart${note ? " warn" : ""}`}>
      <div className="pj-apart-line">
        <Files />
        <span className="pj-apart-what" title={t("apart.workingTip")}>
          {t("apart.working")}
          {diff && <> · {n ? t("apart.changed", { count: n }) : t("apart.nothingYet")}</>}
        </span>
        <button type="button" className="btn small" disabled={!n} onClick={() => setReview(true)}>
          {t("apart.review")}
        </button>
        <button
          type="button"
          className="btn small primary"
          disabled={!n || busy || !!doing}
          title={busy ? t("apart.mergeBusyTip") : t("apart.mergeTip")}
          onClick={bring}
        >
          {doing === "merge" && <LoaderCircle className="spin" />} {t("apart.merge")}
        </button>
        <div className="menu-wrap" ref={menuEl}>
          <button
            type="button"
            className="icon-btn"
            title={t("common:actions.more")}
            aria-haspopup="menu"
            onClick={() => setMenu((m) => !m)}
          >
            <Ellipsis />
          </button>
          {menu && (
            <div className="menu down pj-pop right" role="menu">
              <button type="button" role="menuitem" className="menu-item" disabled={busy} onClick={discard}>
                <Trash2 />
                <span className="grow">{t("apart.discard")}</span>
              </button>
            </div>
          )}
        </div>
      </div>
      {note && (
        <div className="pj-apart-note">
          <TriangleAlert />
          <span>
            {note.text}
            {note.files && (
              <>
                {" "}
                {note.files.map((f) => (
                  <code key={f}>{f}</code>
                ))}
              </>
            )}
          </span>
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={() => setNote(null)}>
            <X />
          </button>
        </div>
      )}
      {review && diff && (
        <Changes
          title={chat.title}
          diff={diff}
          busy={busy || !!doing}
          onBring={bring}
          onDiscard={discard}
          onClose={() => setReview(false)}
        />
      )}
    </div>
  );
}
