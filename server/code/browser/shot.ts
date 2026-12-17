// Taking a picture of the page (what shows in the window, or the whole page), as PNG or JPEG for a model.
import { LONGEST, TALLEST, HEAVY, type Browser } from "./state";
import { send, settle } from "./protocol";
import { use } from "./session";
import { titleOf } from "./open";
import { lookAt } from "./look";

export interface Shot {
  png: Buffer;
  image: Buffer;
  type: "image/png" | "image/jpeg";
  width: number;
  height: number;
  title: string;
  url: string;
  note: string;
}

export async function shoot(b: Browser, full: boolean): Promise<Shot> {
  const m = await send(b, "Page.getLayoutMetrics");
  const view = m.cssVisualViewport || { clientWidth: b.width, clientHeight: b.height, pageX: 0, pageY: 0 },
    content = m.cssContentSize || { width: b.width, height: b.height };
  const whole = Math.ceil(content.height),
    w = Math.ceil(full ? Math.max(view.clientWidth, Math.min(content.width, 2400)) : view.clientWidth),
    h = Math.ceil(full ? Math.min(Math.max(whole, view.clientHeight), TALLEST) : view.clientHeight);
  const scale = Math.min(1, LONGEST / Math.max(w, h));
  const clip = { x: full ? 0 : view.pageX, y: full ? 0 : view.pageY, width: w, height: h, scale };
  const take = async (format: "png" | "jpeg") =>
    Buffer.from(
      (
        await send(
          b,
          "Page.captureScreenshot",
          { format, ...(format === "jpeg" ? { quality: 82 } : {}), clip, captureBeyondViewport: full },
          25_000,
        )
      ).data,
      "base64",
    );
  const png = await take("png"),
    heavy = png.length > HEAVY;
  const image = heavy ? await take("jpeg") : png;
  const note = full
    ? whole > TALLEST
      ? `the first ${TALLEST} of its ${whole} px in height`
      : `the whole page, ${w}×${h} px`
    : `what shows in the window, ${w}×${h} px${whole > h + 40 ? `, of a page ${whole} px high (scrolled to ${Math.round(view.pageY)}; "full": true takes all of it)` : ""}`;
  return {
    png,
    image,
    type: heavy ? "image/jpeg" : "image/png",
    width: Math.round(w * scale),
    height: Math.round(h * scale),
    title: await titleOf(b),
    url: b.url,
    note,
  };
}

/** A picture of the page as it is now (`full`: the whole page, not just what shows in the window), and a description
 *  of it made without looking (`look`, for a model that can't see pictures). */
export function screenshot(chatId: string, full = false): Promise<Shot & { look: string }> {
  return use(chatId, false, async (b) => {
    await settle(b, 2500);
    const shot = await shoot(b, full);
    return { ...shot, look: await lookAt(b).catch(() => "") };
  });
}
