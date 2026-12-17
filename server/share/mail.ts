// The mail hook: the share server never sends anything itself. An invite link or a sign-in code goes to whatever
// `sendMail` the mail piece has wired in (Gmail, later); until then the invite or code is still issued, and the
// caller gets the link or sees that mail wasn't delivered. Only hashes and addresses are kept here — the tokens go
// to the guest and nowhere else.
import type { SendMail } from "../../shared/drive-share";
import { rememberKnown } from "./known";
import { shareOf } from "./store";
import { issueInvite } from "./tokens";

let sendMail: SendMail | null = null;
let publicBase = "",
  localBase = "";

/** The mail setup wires itself in here (or null to take itself out). */
export const setSendMail = (fn: SendMail | null) => {
  sendMail = fn;
};
/** The address the share server is published at (the funnel's, once piece 2 has it), for the links and the Origin check. */
export const setPublicBase = (url: string) => {
  publicBase = String(url || "")
    .trim()
    .replace(/\/+$/, "");
};
/** This computer's own address of the share server, set when it starts (a link opened here works too). */
export const setLocalBase = (url: string) => {
  localBase = String(url || "")
    .trim()
    .replace(/\/+$/, "");
};
/** The address an invite link is written with: the public one, or this computer's. "" when neither is known. */
export const baseFor = () => publicBase || localBase;
/** A link for apps (applinks.ts) as it's handed out: the public address only (a program elsewhere can't reach this
 *  computer's), the token in the fragment, so it's never in a request line or a log. "" while there's no public address. */
export const appLinkUrl = (token: string) => (publicBase ? `${publicBase}/app#${token}` : "");

/** Hands one email to the hook: true when it was there to take it. */
export async function deliverMail(mail: { to: string; subject: string; text: string }): Promise<boolean> {
  if (!sendMail) return false;
  try {
    await sendMail(mail);
    return true;
  } catch (e) {
    console.error("[share] mail", e);
    return false;
  }
}

/** Issues a single-use invite for a share (seven days, one use) and hands the hook the link. The token and link
 *  come back whatever the mail does — the caller can show or send them itself; `sent` says whether the hook took it.
 *  Null when the share isn't there any more. */
export async function sendInvite(
  shareId: string,
): Promise<{ token: string; expires: number; link: string; sent: boolean } | null> {
  const share = shareOf(shareId);
  if (!share) return null;
  const { token, expires } = issueInvite(shareId);
  rememberKnown(share.email); // the address an invite went out for, on the list (server/share/known.ts), whatever the mail does
  const base = baseFor();
  const link = base ? `${base}/inv/${token}` : "";
  // Only mail a link that is really public (the funnel's address). A local one (127.0.0.1) would be useless to the
  // guest, so it isn't mailed — the caller shows it here with a warning to set up sharing first.
  const sent =
    publicBase && link
      ? await deliverMail({
          to: share.email,
          subject: "A folder was shared with you",
          text: `A folder on Archmarshal was shared with you (${share.email}). Open your invite link — it works once, for seven days:\n\n${link}\n`,
        })
      : false;
  return { token, expires, link, sent };
}
