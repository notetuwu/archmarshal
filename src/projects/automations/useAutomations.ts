// Whether a project's automations are open (their dialog), and the palette's command that opens it, there while this
// project's page is shown.
import { useState, type RefObject } from "react";
import { useCommands } from "../../commands";

export function useAutomations(pjEl: RefObject<HTMLDivElement | null>) {
  const [open, setOpen] = useState(false);
  useCommands(pjEl, { "project.automations": () => setOpen(true) });
  return { open, setOpen };
}
