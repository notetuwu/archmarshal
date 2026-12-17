// Invites and sign-in codes sent through the owner's Gmail, and the owner's theme handed to the guests' page.
import { gmailAccounts, sendMail } from "../../google";
import { readSettings } from "../../store";
import { setThemeSource } from "../page";
import { setSendMail } from "../server";
/** The account mail would go through: the first connected that can send (read-only accounts can't). "" for none. */
export const mailAccount = () => gmailAccounts().find((a) => !a.expired && !a.readOnly)?.email || "";

/** Wires Gmail into the share server's mail hook (called once at start, server/main.ts): invites and sign-in codes
 *  go out through the first account that can send. Checked when the mail is handed over, so an account connected or
 *  forgotten since is what counts; with none connected (or one that can only read) the hook says so, the mail isn't
 *  delivered, and the invite's link is still answered with (sendInvite returns it whatever the mail does). */
export function wireShareMail() {
  // (And the look: the guest's page wears the owner's theme — handed over, as the share server reads no settings.)
  setThemeSource(() => readSettings().theme);
  setSendMail(async (mail) => {
    const from = mailAccount();
    if (!from) throw new Error("No Gmail account is connected that can send mail (Settings → Accounts).");
    await sendMail(from, { to: mail.to, subject: mail.subject, text: mail.text });
  });
}
