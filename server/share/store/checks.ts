// Checks and errors shares and overrides share: the powers asked for, a file that can only be looked at, a folder
// closed above.
import { segments } from "../../drive/safe";
import { cleanPowers, type GuestPower } from "../../../shared/drive-share";
import type { OverrideRecord } from "../../../shared/drive-share";

/** The powers a share or an override is asked to grant (`undefined`: none were named); an error for a name that isn't one. */
export function powersAsked(x: unknown): GuestPower[] | undefined {
  if (x === undefined || x === null) return undefined;
  const p = cleanPowers(x);
  if (!Array.isArray(x) || p.length !== x.length)
    throw Object.assign(new Error('What a guest may also do is a list of "delete", "rename", "move" and "mkdir".'), {
      status: 400,
    });
  return p;
}
export const FILE_ONLY = () =>
  Object.assign(
    new Error("A file can only be looked at: share its folder to let them add, delete, rename or move things."),
    { status: 400 },
  );

export const closedAt = (o: OverrideRecord, email: string) =>
  Object.assign(
    new Error(
      `"${segments(o.rel).pop() || "The drive"}" is closed to ${email}, and so is everything in it. Open that one to them first.`,
    ),
    { status: 409 },
  );
