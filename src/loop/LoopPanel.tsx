// Keep going, watched: above the conversation of a chat that has a loop. A slim strip says at a glance how it's going
// (in words, the round, how much of the list is met, how long it has worked) with Pause and Stop; a click opens the
// rest: the list of what "done" means (to tick, reword, drop and add to), the rounds with what each changed, how its
// checks went and what it looked like, and what it assumed or would have asked.
// The parts of it are in panel/.
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import type { LoopItem } from "../../shared/loop";
import { openPictures } from "../PictureView";
import { loopChange, loopDo, ownItem, shotUrl } from "./actions";
import { askLoop, setLoop, useLoop } from "./store";
import { useLoud } from "./opts";
import { CATCH_UP, loopLikely, loopOpen, loopWords } from "./words";
import { Checklist } from "./panel/Checklist";
import { Folds } from "./panel/Folds";
import { Goal } from "./panel/Goal";
import { LoopSay } from "./panel/LoopSay";
import { Rounds } from "./panel/Rounds";
import { hintOf, resumeOf, type Copy } from "./panel/status";
import { Strip, type Act } from "./panel/Strip";

const OPEN = "portal-loop-open";
const keptOpen = (): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(OPEN) || "{}") || {};
  } catch {
    return {};
  }
};

/** `copy`: where the chat's separate copy stands ("open": its changes can be reviewed and brought over with the bar
 *  above this panel). */
export function LoopPanel({ chatId, copy }: { chatId: string; copy?: Copy }) {
  const { t } = useTranslation("projects");
  const l = useLoop(chatId);
  const root = useRef<HTMLDivElement>(null);
  const [byHand, setByHand] = useState<boolean | undefined>(() => keptOpen()[chatId]);
  const [loud, toggleLoud] = useLoud(chatId);
  const [doing, setDoing] = useState(""),
    [note, setNote] = useState("");
  const [looking, setLooking] = useState(false);
  const [allRounds, setAllRounds] = useState(false);
  if (!l) return null;
  // (Open while it runs, shut once it's over, until the person says otherwise for this chat.)
  const open = byHand ?? loopOpen(l);
  const toggle = () => {
    const to = !open;
    setByHand(to);
    try {
      localStorage.setItem(OPEN, JSON.stringify({ ...keptOpen(), [chatId]: to }));
    } catch {
      /* storage blocked */
    }
  };
  const { words, why } = loopWords(l);
  const failed = (e: unknown) => {
    setNote((e as Error).message || t("loopPanel.failed"));
    window.setTimeout(() => setNote(""), 9000);
    askLoop(chatId, true);
  };
  const act: Act = (what, more) => {
    if (doing) return;
    setDoing(what);
    setNote("");
    loopDo(chatId, what, more)
      .catch(failed)
      .finally(() => setDoing(""));
  };
  const { more, goOn } = resumeOf(t, l);
  const host = () => root.current?.closest(".pj-host") || document;
  /** "Show it": to the step that waits. When none is on the page (this page missed the turn it's in), the chat's view
   *  is told to look at its turn anew, and the step is gone to as soon as it's there. */
  const toApproval = async () => {
    if (looking) return;
    const find = () => host().querySelector(".steps-step.asking"),
      wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let el = find();
    if (!el) {
      setLooking(true);
      await wait(500);
      if (!(el = find())) window.dispatchEvent(new CustomEvent(CATCH_UP, { detail: chatId }));
      for (let i = 0; i < 40 && !el; i++) {
        await wait(400);
        el = find();
      }
      setLooking(false);
    }
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
    else {
      setNote(t("loopPanel.noStep"));
      window.setTimeout(() => setNote(""), 12_000);
    }
  };
  const toRound = (r: number) =>
    host().querySelector(`[data-loop-round="${r}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  /** The list as the person changed it: shown at once, then told to the server (which has the last word). */
  const save = (items: LoopItem[]) => {
    setLoop(chatId, { ...l, items });
    loopChange(chatId, { items }).catch(failed);
  };
  const change = (id: string, to: Partial<LoopItem>) => save(l.items.map((i) => (i.id === id ? { ...i, ...to } : i)));
  const rounds = [...l.rounds].sort((a, b) => b.n - a.n);
  // (All the pictures of every round, the newest first: a round's last picture, then the one before it, and so on back
  // to the oldest round's first.)
  const shots = rounds.flatMap((r) => [...(r.shots || [])].reverse().map((s) => ({ ...s, round: r.n })));
  /** A click on one of them opens them all, to click through (newest first). */
  const view = (name: string) =>
    openPictures(
      shots.map((s) => ({
        src: shotUrl(chatId, s.name),
        title: t("loopPanel.roundRow.label", { n: s.round }),
        caption: s.of,
      })),
      Math.max(
        0,
        shots.findIndex((s) => s.name === name),
      ),
    );
  const hint = hintOf(t, l, why, copy);

  return (
    <div
      className={`loop ${l.status}${loopLikely(l) ? " likely" : ""}${open ? " open" : ""}`}
      data-loop-chat={chatId}
      ref={root}
    >
      <Strip {...{ l, open, toggle, words, hint, looking, toApproval, loud, toggleLoud, doing, act, more, goOn }} />
      {note && (
        <div className="loop-note" role="alert">
          <TriangleAlert /> <span>{note}</span>
        </div>
      )}
      {open && (
        <div className="loop-body">
          {l.goal && <Goal text={l.goal} />}
          <LoopSay {...{ l, copy, words, why, doing, act, more }} />
          <Checklist l={l} onChange={change} onAdd={(text) => save([...l.items, ownItem(text)])} />
          {rounds.length > 0 && (
            <Rounds
              l={l}
              chatId={chatId}
              rounds={rounds}
              allRounds={allRounds}
              onAll={() => setAllRounds(true)}
              onShow={toRound}
              onShot={view}
            />
          )}
          <Folds l={l} chatId={chatId} failed={failed} />
        </div>
      )}
    </div>
  );
}
