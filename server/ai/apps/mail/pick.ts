// The conversation the person means: by its number in the list shown, next or previous, an id, or the one open.
import { readThread } from "../../google";
import { deskState } from "../../mail-desk";
import { OwnRefused } from "../../own/tools";
import type { RunContext } from "../app";
import { accounts, text } from "./util";
import { shownList } from "./query";
/** The conversation meant: by its number in the list shown, "next"/"previous" from the one open, its id, the one the
 *  person picked to ask about, or the one open in Mail. */
export async function pick(
  which: unknown,
  account: unknown,
  ctx: RunContext,
): Promise<{ account: string; id: string; at: number; of: number }> {
  const said = text(which, 60).toLowerCase(),
    list = shownList(),
    open = deskState().open;
  const at = (i: number) => {
    if (!list[i])
      throw new OwnRefused(
        list.length
          ? `There's no number ${i + 1}: the list has ${list.length}. Name one from 1 to ${list.length}.`
          : "Nothing is listed yet: search first with mail_search.",
      );
    return { account: list[i].account, id: list[i].id, at: i + 1, of: list.length };
  };
  const ordinal = [
    "first",
    "second",
    "third",
    "fourth",
    "fifth",
    "sixth",
    "seventh",
    "eighth",
    "ninth",
    "tenth",
  ].indexOf(said.replace(/\s*(one|email|mail)$/, ""));
  if (/^\d{1,2}$/.test(said)) return at(Number(said) - 1);
  if (ordinal >= 0) return at(ordinal);
  if (said === "last" || said === "oldest") return at(list.length - 1);
  if (said === "newest" || said === "latest" || said === "top") return at(0);
  if (said === "next" || said === "previous" || said === "prev" || said === "back") {
    const now = open ? list.findIndex((t) => t.id === open.id && t.account === open.account) : -1;
    if (now < 0) return at(0);
    const to = said === "next" ? now + 1 : now - 1;
    if (to < 0 || to >= list.length)
      throw new OwnRefused(`That was the ${to < 0 ? "first" : "last"} in the list (${now + 1} of ${list.length}).`);
    return at(to);
  }
  if (said && /^[\w-]{6,40}$/.test(said)) {
    const hit = list.find((t) => t.id === said);
    if (hit) return at(list.indexOf(hit));
    // (An id from an earlier answer: the conversation, or the conversation an email is in.)
    for (const a of accounts(account)) {
      try {
        const t = await readThread(a, said, true);
        return { account: a, id: t.id, at: 0, of: list.length };
      } catch {
        /* not in this one */
      }
      try {
        const t = await readThread(a, said);
        return { account: a, id: t.id, at: 0, of: list.length };
      } catch {
        /* nor so */
      }
    }
    throw new OwnRefused(`There's no email ${said}. Give its number in the list instead.`);
  }
  const picked = ctx.focus as { account?: string; id?: string } | undefined;
  if (!said && picked?.account && picked.id) {
    const t = await readThread(picked.account, picked.id, true);
    return { account: picked.account, id: t.id, at: 0, of: list.length };
  }
  if (!said && open) {
    const i = list.findIndex((t) => t.id === open.id && t.account === open.account);
    return { account: open.account, id: open.id, at: i + 1, of: list.length };
  }
  throw new OwnRefused(
    said
      ? `"${said}" isn't one I can find: give its number in the list (1 to ${list.length}).`
      : "Which email? Give its number in the list shown (mail_search first).",
  );
}
