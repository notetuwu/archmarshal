// The review the Source control tab offers, by a model: asked first when it sends the diff over the internet.
import { findModel } from "../../ai";
import { keptAway } from "../../code/ask";
import { gitForOwn as G } from "../../code/gitdo";
import { readChat, readSettings } from "../../store";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, PROJECT, FOLDER, str, projectFor, folderFor, repoStatus, g, where, plural } from "./common";
import { toCommit } from "./stage";

// ---- The review ------------------------------------------------------------------------------------------------------

/** The model this chat answers with (its latest answer's), when it has one. */
const chatModel = (chatId: string) =>
  readChat(chatId)?.messages.findLast((m) => m.role === "assistant" && m.model)?.model || "";

export const review: OwnTool = {
  name: "changes_review",
  label: ["Review the changes", "Reviewing the changes", "Reviewed the changes"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.project),
  description:
    "Has a model review a project's changes that aren't committed yet (the staged ones; with nothing staged, every change), as the Source control tab's Review does: it's sent the diff and answers with problems it found, each with the file, the line, how serious and what's wrong. The model is this chat's own unless you name another (an id as provider::model). Files the project keeps from the model aren't sent. When it would send the diff to a model over the internet and this chat's own model isn't one, the user is asked first. It can take a few minutes.",
  parameters: {
    type: "object",
    properties: {
      project: PROJECT,
      folder: FOLDER,
      model: str("Optional: the model to review with (provider::model). Left out: this chat's own model."),
    },
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p);
    const mine = chatModel(ctx.chatId),
      id = text(a.model, 300) || mine || readSettings().ai.defaultModel || "";
    const found = findModel(id);
    if (!found)
      throw new Refused(
        id ? `${id} isn't among the models here.` : "There's no model to review with: name one (model).",
      );
    const files = toCommit(s),
      sent = files.filter((f) => !keptAway(root, f));
    if (!files.length) return { text: "There are no changes to review." };
    if (!sent.length)
      return {
        text: "Every changed file is kept from the model by the project's settings, so there's nothing it may look at.",
      };
    const name = `${found.model} (${found.provider.name})`;
    const doIt = async (): Promise<OwnResult> => {
      const rid = `own-${ctx.chatId}-${Date.now().toString(36)}`,
        stop = () => G.stopReview(rid);
      ctx.signal?.addEventListener("abort", stop, { once: true });
      try {
        const r = await g(() => G.review(G.root(root), { id: rid, model: id }));
        const head = `${name} reviewed the ${r.staged ? "staged changes" : "changes"} of ${where(p, root)} (it was sent the diff of ${plural(r.files.length, "file")}${r.left.length ? `; ${plural(r.left.length, "file was", "files were")} left out, too big` : ""}${r.keptAway ? `; ${plural(r.keptAway, "file is", "files are")} kept from the model and weren't sent` : ""}).`;
        if (!r.findings)
          return { text: `${head} It didn't answer in the form asked for; what it said:\n${r.said || "(nothing)"}` };
        if (!r.findings.length) return { text: `${head} It found nothing worth reporting.` };
        return {
          text: `${head} What it found, most serious first:\n${r.findings.map((f) => `- [${f.severity}] ${f.file}${f.line ? `:${f.line}` : ""}: ${f.issue}`).join("\n")}`,
        };
      } finally {
        ctx.signal?.removeEventListener("abort", stop);
      }
    };
    const own = findModel(mine);
    // (Not over the internet: a model on this computer or another of the person's, or a chat already online.)
    if (found.provider.place !== "online" || (own && own.provider.place === "online")) return doIt();
    return {
      ask: `Send the diff of ${plural(sent.length, "changed file")} of ${where(p, root)} to ${name}, over the internet, for a review? ${own ? "This chat's own model runs on this computer." : ""}`.trim(),
      go: doIt,
    };
  },
};
