// A project's tests as the person set them, checked before they're kept (the project's PATCH).
import { SEND_BACK_MOST, TEST_MINUTES, type ProjectTests } from "../../../shared/tests";

/** A project's tests as the person set them, checked (the PATCH): null to switch them off, or what's wrong. */
export function testsOf(b: unknown): ProjectTests | null | string {
  if (b === null) return null;
  const t = b as Partial<ProjectTests> | undefined;
  if (!t || typeof t !== "object" || typeof t.command !== "string")
    return "Say the test command (or null to switch the tests off).";
  const command = t.command.trim();
  if (!command) return null;
  if (command.length > 1000 || command.includes("\0") || /[\r\n]/.test(command))
    return "The test command is one line of at most 1,000 characters.";
  const sendBack = Math.round(Number(t.sendBack) || 0),
    minutes = Math.round(Number(t.minutes) || TEST_MINUTES);
  if (sendBack < 0 || sendBack > SEND_BACK_MOST)
    return `Failures go back by themselves at most ${SEND_BACK_MOST} times.`;
  if (minutes < 1 || minutes > 120) return "The time limit is between 1 and 120 minutes.";
  return {
    command,
    ...(t.afterTurn === true ? { afterTurn: true } : {}),
    ...(sendBack ? { sendBack } : {}),
    ...(minutes !== TEST_MINUTES ? { minutes } : {}),
  };
}
