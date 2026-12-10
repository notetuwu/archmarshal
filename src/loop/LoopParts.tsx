// Keep going in the conversation itself: the slim line that marks where a round starts (the loop's own message to the
// builder, never a bubble of the person's), and the picture a browser step took, in its card.
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { ChatMessage } from "../../shared/types";
import { roundTitle, shotUrl, useLoop } from "./loop";

/** "Round 3", centred between two hairlines; a click opens what the builder was told for that round. */
export function RoundMark({ m }: { m: ChatMessage }) {
  const title = roundTitle(m.from), n = /round\s+(\d+)/i.exec(title)?.[1];
  const label = title[0].toUpperCase() + title.slice(1), head = `Message from ${m.from?.title}:`;
  const text = (m.text || "").startsWith(head) ? m.text!.slice(head.length).trim() : (m.text || "").trim();
  return (
    <details className="loop-roundmark" data-loop-round={n}>
      <summary title={text ? "Show what it was told for this round" : undefined}><span>{label}{text && <ChevronRight />}</span></summary>
      {text && <div className="loop-roundmark-text">{text}</div>}
    </details>
  );
}

/** A screenshot a step took, small; a click shows it large in a tab of its own. A chat with a loop keeps its pictures
 *  with the loop; any other chat's are asked of code mode. */
export function StepShot({ chatId, name }: { chatId: string; name: string }) {
  const loop = useLoop(chatId);
  const [bad, setBad] = useState(false);
  if (bad) return null;
  const src = loop ? shotUrl(chatId, name) : `/api/code/shot?${new URLSearchParams({ chat: chatId, name })}`;
  return <a className="cs-thumb loop-stepshot" href={src} target="_blank" rel="noreferrer" title="The picture it took of the page. Click to see it large."><img src={src} alt="What the page looked like" loading="lazy" draggable={false} onError={() => setBad(true)} /></a>;
}
