// Keep going in the conversation itself: the slim line that marks where a round starts (the loop's own message to the
// builder, never a bubble of the person's), and the picture a browser step took, in its card.
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { ChatMessage } from "../../shared/types";
import { openShotGallery } from "../PictureView";
import { roundTitle, shotUrl } from "./loop";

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

/** A screenshot a step took, small; a click shows it large, with the chat's other pictures to click through. (The
 *  loop's route has the pictures of every chat that looked at a page, with a loop or without.) */
export function StepShot({ chatId, name, all }: { chatId: string; name: string; all?: { name: string; of?: string }[] }) {
  const [bad, setBad] = useState(false);
  if (bad) return null;
  const src = shotUrl(chatId, name);
  return <button type="button" className="cs-thumb loop-stepshot" title="The picture it took of the page. Click to see it large." onClick={() => openShotGallery(chatId, all, name)}><img src={src} alt="What the page looked like" loading="lazy" draggable={false} onError={() => setBad(true)} /></button>;
}
