// What a turn is offered: the apps that can help right now, Archmarshal's own tools, and the conductor's tasks.
import type { Chat, Provider } from "../../shared/types";
import type { LiveTool } from "../apps/app";
import { liveApps } from "../apps/registry";
import { mailApp } from "../apps/mail";
import { talkApp, tuck } from "../talk";
import { ownApp } from "../own/tools";
import type { TurnRequest } from "./types";

/** What a turn is offered: the apps that can help right now (switched on, running, and for this model: mail isn't shown
 *  to a model over the internet unless that's allowed), Archmarshal's own tools (own/tools.ts), and for the conductor its
 *  tasks beside them, with what it rarely needs as a list (talk.ts, tuck). */
export async function offer(
  chat: Chat,
  found: { provider: Provider; model: string },
  req: Pick<TurnRequest, "talk" | "tools" | "code" | "from" | "allow">,
) {
  const { talk } = req;
  // (Mail gives the conductor its own set and guide, for driving it by voice: apps/mail.ts.)
  const everyApp = (talk || (req.tools && !req.code) ? await liveApps() : []).map((a) =>
    talk && a.id === "mail" ? mailApp("talk") : a,
  );
  const usable = everyApp.filter((a) => a.enabled && a.running && (!a.offeredTo || a.offeredTo(found.provider)));
  // The apps this model isn't given (Mail, for a model over the internet, unless Settings allows it): it's told, so it
  // says so instead of handing the request to a task that isn't given them either. (Seen on 2026-12-13: asked by voice
  // to find mail, a model without Mail's tools started a background task that could find nothing.)
  const withheld = everyApp
    .filter((a) => a.enabled && a.running && a.offeredTo && !a.offeredTo(found.provider))
    .map((a) => a.name);
  const kept = withheld.length
    ? `\n\nNot open to you: ${withheld.join(", ")}. The user hasn't allowed models over the internet there. Asked for something in ${withheld.length > 1 ? "them" : "it"}, say that in a sentence, and that Settings can allow it or a model on this computer can do it; don't start a task for it, and don't guess what's in there. You can still take the user there with go_to.`
    : "";
  const me = {
    id: `${found.provider.id}::${found.model}`,
    local: found.provider.place === "here" && !/[:-]cloud$/i.test(found.model),
  }; // (Ollama also passes on to models of its own online.)
  const apps = talk?.just
    ? []
    : talk
      ? tuck([talkApp(chat.id, talk), ownApp("talk", !talk.news, req.allow, me), ...usable])
      : req.tools && !req.code
        ? [...usable, ownApp("chat", !req.from, req.allow, me)]
        : [];
  // (Tools that are only for buttons on cards are never offered to the model.)
  const tools: LiveTool[] = apps.flatMap((a) => a.tools.filter((t) => !t.hidden && !t.listed));
  return { everyApp, usable, kept, apps, tools };
}
