// An answer in the conversation: its trail of steps, its texts, the cards of its tools, what it made, its sources,
// and Read aloud and "Continue in a new chat" under it.
import { useLayoutEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Copy, LoaderCircle, Split, TriangleAlert } from "lucide-react";
import type { AppInfo, Research } from "../../shared/types";
import { CardView } from "../cards";
import { ofHelper } from "../code/Helpers";
import { StepsFiles } from "../code/StepsCode";
import { openMenu } from "../ContextMenu";
import { MadeCard, OwnAsk } from "../Made";
import { openPictures } from "../PictureView";
import { TestsLine } from "../projects/tests";
import { isSkillNotice } from "../SkillNotice";
import { isStep, Trail, type Step } from "../Trail";
import { usePaced } from "../voice/pace";
import { answerText, ReadAloudButton, useReadAloudShown } from "../voice/ReadAloud";
import { picSrc, split } from "./helpers";
import { PartView } from "./PartView";
import { Sources } from "./Sources";
import type { Arts, Host, Shown } from "./types";

export function Answer({
  m,
  at,
  apps,
  arts,
  host,
  quiet,
  fork,
  readKey,
  onGrow,
}: {
  m: Shown;
  at: number;
  apps: AppInfo[];
  arts: Arts;
  host: Host;
  /** Only its steps and the last thing it said show. */ quiet?: boolean;
  /** "Continue in a new chat from here" under it, on the pointer (and whether that's being done). */ fork?: {
    busy: boolean;
    go: () => void;
  };
  /** What it's known by for reading aloud (Read aloud under it), and in conversation mode for drawing it as it's said. */ readKey: string;
  /** It grew without the chat's messages changing (drawn as it's said): the chat follows it down when it was at the end. */ onGrow?: () => void;
}) {
  const { t } = useTranslation("chat");
  // In conversation mode, what the voice hasn't said yet isn't drawn (voice/pace.ts); the message itself is whole.
  const { parts, paced } = usePaced(readKey, m.parts || []);
  useLayoutEffect(() => {
    if (paced) onGrow?.();
  });
  const aloud = useReadAloudShown(readKey, m);
  const lastText = quiet ? parts.map((p) => p.type).lastIndexOf("text") : -1;
  // Deep research: its sources number the report's citations, and are all listed under it.
  const research = parts.find((p): p is Research => p.type === "research");
  // What it did (thought, used a tool, researched) is a trail of steps; a text or a tool's card ends the trail, and
  // the next step starts a new one.
  const shown: ReactNode[] = [];
  let run: Step[] = [];
  const trail = () => {
    if (run.length) shown.push(<Trail key={`t${run[0].at}`} steps={run} live={!!m.live} apps={apps} />);
    run = [];
  };
  parts.forEach((p, i) => {
    const last = !!m.live && i === parts.length - 1;
    // (Quiet: what it said between its steps is left out, so the steps around it read as one run.)
    if (quiet && p.type === "text" && i !== lastText) return;
    if (p.type === "queued") {
      trail();
      shown.push(
        <div key={i} className="rc-msg me queued-in" title={t("answer.queuedTip")}>
          {(p.images || []).length > 0 && (
            <div className="sent-files">
              {p.images!.map((x, n) => (
                <button
                  key={n}
                  type="button"
                  className="sent-pic"
                  title={t("attach.pictureTip")}
                  onClick={() =>
                    openPictures(
                      p.images!.map((y) => ({ src: picSrc(y) })),
                      n,
                    )
                  }
                >
                  <img src={picSrc(x)} alt="" />
                </button>
              ))}
            </div>
          )}
          {split(p.text).said}
        </div>,
      );
      return;
    }
    // (A helper's own steps are shown with the helper, in the map the message box's pill opens: code/Helpers.tsx.)
    if (p.type === "code" && ofHelper(p)) return;
    if (!isStep(p)) {
      trail();
      shown.push(<PartView key={i} p={p} at={`${at}.${i}`} open={last} arts={arts} sources={research?.sources} />);
      return;
    }
    run.push({ p, at: i, now: p.type === "thinking" ? last : p.status === "running" || p.status === "asking" });
    if (p.type === "tool" && p.card && !isSkillNotice(p)) {
      trail();
      if (host)
        shown.push(
          <CardView
            key={`c${i}`}
            card={p.card}
            host={{ ...host, partId: p.id, app: apps.find((a) => a.id === p.app) }}
          />,
        );
    }
    // Archmarshal's own tools (Made.tsx): the OK one waits for in a plain chat, and what one made, to open.
    if (p.type === "tool" && p.status === "asking") {
      trail();
      shown.push(<OwnAsk key={`a${i}`} part={p} chatId={host?.chatId ?? null} />);
    }
    if (p.type === "tool" && p.shots) {
      const all = p.shots.map((x) => ({ src: picSrc(x) }));
      trail();
      shown.push(
        <div key={`s${i}`} className="sent-files screen-shots">
          {all.map((x, n) => (
            <button
              key={n}
              type="button"
              className="sent-pic"
              title={t("attach.pictureTip")}
              onClick={() => openPictures(all, n)}
            >
              <img src={x.src} alt="" />
            </button>
          ))}
        </div>,
      );
    }
    if ((p.type === "tool" || p.type === "code") && p.made) {
      trail();
      shown.push(<MadeCard key={`m${i}`} made={p.made} />);
    }
  });
  trail();
  return (
    <>
      <div
        className="rc-msg ai"
        onContextMenu={(e) => {
          const all = answerText(m);
          openMenu(
            e,
            [
              all && {
                icon: Copy,
                label: t("common:contextMenu.copyAnswer"),
                run: () => void navigator.clipboard?.writeText(all).catch(() => {}),
              },
              fork && { icon: Split, label: t("common:contextMenu.fork"), off: fork.busy, run: fork.go },
            ],
            true,
          );
        }}
      >
        {shown}
        {(m.live || paced) && (!parts.length || (m.live && m.says)) && (
          <span className="muted dots">{(m.live && m.says) || t("answer.thinking")}</span>
        )}
        {m.error && (
          <div className="msg-error">
            <TriangleAlert /> <span>{m.error}</span>
          </div>
        )}
        {m.cut && !m.live && (
          <div className="msg-error">
            <TriangleAlert /> <span>{t("answer.cutOff")}</span>
          </div>
        )}
        {research && <Sources r={research} />}
        {!m.live && <StepsFiles parts={parts} />}
        {!m.live && host && <TestsLine chatId={host.chatId} at={m.at} onSay={host.onSay} />}
      </div>
      {(fork || aloud) && (
        <div className={`rc-acts ai${fork?.busy ? " shown" : ""}`}>
          {aloud && <ReadAloudButton readKey={readKey} markdown={m.live ? "" : answerText(m)} />}
          {fork && (
            <button type="button" className="icon-btn" disabled={fork.busy} onClick={fork.go} title={t("fork.tip")}>
              {fork.busy ? <LoaderCircle className="spin" /> : <Split />}
            </button>
          )}
        </div>
      )}
    </>
  );
}
