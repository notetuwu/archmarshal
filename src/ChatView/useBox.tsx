// The message box's helpers: what they might write next (Tab takes it), the "/" commands, the skill a model
// suggested (a notice above the box), what the chat is about, and the attached pictures in the viewer.
import type { Focus, Picture } from "../../shared/types";
import { act } from "../cards";
import { loopOpen } from "../loop/loop";
import { openPictures } from "../PictureView";
import { isSkillNotice, noticeDone, SkillNotice } from "../SkillNotice";
import { useSlash } from "../slash";
import { useSuggest } from "../Suggest";
import type { C7 } from "./ctx";
import type { Late } from "./late";
import { picSrc } from "./helpers";
import { chatCommands } from "./slashCommands";
import type { Attached } from "./types";

export function useBox(c: C7, late: Late) {
  const { messages, side, loaded, code, loop, talk, busy, text, setText, model, id, box, send, setFocus } = c;
  const { noticed, setNoticed, onOpenApp, attached } = c;
  // What they might write next, offered in the empty box after an answer (Tab takes it).
  const lastShown = messages[messages.length - 1];
  const suggest = useSuggest({
    can: !side && loaded && !code.answering && !code.loop && !loopOpen(loop) && !talk.on,
    busy,
    text,
    setText,
    model,
    chatId: id,
    box,
    answered: lastShown?.role === "assistant" && !lastShown.error && !lastShown.live && !lastShown.cut,
  });
  const slash = useSlash({
    text,
    setText,
    own: chatCommands(c),
    folder: code.on && code.folder ? code.folder : "",
    model,
    onSend: (t) => void send(t, []),
  });
  late.slash = slash;
  /** "Ask about this trip": the chat is about it from the next message on, and the box is ready to type in. */
  const pick = (f: Focus) => {
    setFocus(f);
    box.current?.focus();
  };

  // A skill the model suggested in the latest answer: a notice above the message box, once the answer is whole.
  const latest = messages[messages.length - 1];
  const suggested =
    !busy && latest?.role === "assistant" && !latest.live
      ? [...(latest.parts || [])].reverse().find(isSkillNotice)
      : undefined;
  const settle = (partId: string) => {
    noticeDone(partId);
    setNoticed((now) => new Set(now).add(partId));
  };
  const notice = suggested && !noticed.has(suggested.id) && (
    <SkillNotice
      card={suggested.card}
      onDismiss={() => settle(suggested.id)}
      onAction={(a) => {
        settle(suggested.id);
        act(a, {
          appId: suggested.app,
          title: suggested.card.title,
          host: { onOpenApp, onFocus: pick, onSay: (t) => send(t, []) },
        });
      }}
    />
  );

  /** The attached pictures, in order; a click on one opens them all in the viewer, at the one clicked. */
  const pics = attached.filter((f): f is Extract<Attached, { picture: Picture }> => "picture" in f);
  const viewPic = (f: Extract<Attached, { picture: Picture }>) =>
    openPictures(
      pics.map((a) => ({ src: picSrc(a.picture), title: a.name })),
      pics.indexOf(f),
    );
  return { suggest, slash, pick, notice, viewPic };
}
