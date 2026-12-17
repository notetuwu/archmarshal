// The calls of the browser's and the loop's tools.
import { readChat } from "../../store";
import { loopItem, loopListText, loopNote, loopSaysDone, loopShot } from "../../loop";
import * as browser from "../browser";
import { Refused, type Content, type Token } from "./common";

/** No call to the browser takes longer than this (each of its steps has its own limit besides). */
export const late = <T>(work: Promise<T>, ms = 75_000): Promise<T> =>
  Promise.race([
    work,
    new Promise<T>((_, fail) =>
      setTimeout(
        () => fail(new Refused("The browser took too long. Try again, or open the page anew with browser_open.")),
        ms,
      ).unref(),
    ),
  ]);

/** The browser's and the loop's tools. Null: not one of them. */
export async function ownCall(t: Token, name: string, a: any): Promise<string | Content[] | null> {
  if (name.startsWith("browser_")) {
    try {
      if (name === "browser_open") return await late(browser.open(t.chatId, String(a?.url || "")));
      if (name === "browser_click")
        return await late(browser.click(t.chatId, { text: a?.text, selector: a?.selector }));
      if (name === "browser_type")
        return await late(browser.type(t.chatId, { selector: a?.selector, text: a?.text, enter: a?.enter === true }));
      if (name === "browser_scroll") return await late(browser.scroll(t.chatId, a?.to));
      if (name === "browser_text") return await late(browser.text(t.chatId));
      if (name === "browser_console") return await late(browser.consoleOf(t.chatId));
      if (name === "browser_viewport") return await late(browser.viewport(t.chatId, a?.width, a?.height));
      if (name === "browser_inspect")
        return await late(browser.inspect(t.chatId, { selector: a?.selector, x: a?.x, y: a?.y, props: a?.props }));
      if (name === "browser_screenshot") {
        const shot = await late(browser.screenshot(t.chatId, a?.full === true));
        // (Kept for the round, and for the step in the chat to show: served at /api/loop/<chat>/shot/<name>.)
        let kept = "";
        try {
          kept = loopShot(
            t.chatId,
            shot.png,
            `${shot.title || shot.url}${a?.full === true ? " (the whole page)" : ""}`,
          );
        } catch {
          /* shown to the model all the same */
        }
        const data = shot.image.toString("base64");
        // (Handed over first, and the answer held back a moment: the harness takes in what waits for the model when a
        // tool has answered, so the picture is there by then and reaches the model together with this answer.)
        if (t.apart) {
          t.apart({ name: kept || "the picture", data, type: shot.type });
          await new Promise((r) => setTimeout(r, 400));
        }
        return [
          {
            type: "text",
            text: `A picture of ${shot.title ? `“${shot.title}” ` : ""}(${shot.url}): ${shot.note}.${kept ? ` (kept as ${kept})` : ""}${t.apart ? " The picture itself comes with this answer, as a message from the app." : ""}`,
          },
          ...(t.apart ? [] : [{ type: "image" as const, data, mimeType: shot.type }]),
          ...(shot.look
            ? [
                {
                  type: "text" as const,
                  text: `Measured on the page (this holds whether or not you can see the picture):\n${shot.look}`,
                },
              ]
            : []),
        ];
      }
    } catch (e) {
      if (e instanceof browser.BrowserSays || e instanceof Refused) throw new Refused(e.message);
      // (Not something the model did: said so, so it doesn't go after the browser itself.)
      throw new Refused(
        `The browser couldn't do that: ${(e as Error).message}. That's on Archmarshal's side, not in your page. Open the page anew with browser_open; if that fails as well, don't try again and don't end browser processes: check your work another way (curl, the build, the tests) and tell the user.`,
      );
    }
    return null;
  }
  if (name.startsWith("loop_")) {
    if (!loopListText(t.chatId) && !readChat(t.chatId)?.loop)
      throw new Refused("This chat isn't in Keep going: there is no checklist to note anything on.");
    if (name === "loop_note") {
      const text = String(a?.text || "").trim();
      if (!text) throw new Refused("Say what to note (text).");
      loopNote(t.chatId, a?.kind === "question" ? "question" : "assumption", text);
      return `Noted${a?.kind === "question" ? " for the person to answer at the end" : ""}. Go on with the work; don't wait for an answer.`;
    }
    if (name === "loop_item") {
      const done = a?.done === true || a?.done === "true",
        item = loopItem(t.chatId, String(a?.id ?? "").trim(), done, String(a?.evidence || ""));
      if (item === null)
        throw new Refused(
          `There is no item "${String(a?.id ?? "").slice(0, 40)}" on the checklist. The list:\n${loopListText(t.chatId) || "(empty)"}`,
        );
      return `Noted for “${item}”: you say it's ${done ? "met" : "not met yet"}. The checks and the judge decide after this round.\n\nThe checklist now:\n${loopListText(t.chatId)}`;
    }
    if (name === "loop_done") {
      loopSaysDone(t.chatId, String(a?.summary || ""));
      return "Noted: you say everything is met. End your turn now with one or two sentences on what you did; the checks and the judge look next.";
    }
    return null;
  }
  return null;
}
