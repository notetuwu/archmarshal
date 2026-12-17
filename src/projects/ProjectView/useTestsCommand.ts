// The palette's command for a project's tests (Run the tests), there while this project's page is shown and the
// project has a test command: it runs them and opens the head's pop-up (a new number each time).
import { useState, type RefObject } from "react";
import type { ProjectTests } from "../../../shared/tests";
import { useCommands } from "../../commands";
import { runTests } from "../tests";

export function useTestsCommand(pjEl: RefObject<HTMLDivElement | null>, projectId: string, tests: ProjectTests | null) {
  const [showTests, setShowTests] = useState(0);
  useCommands(
    pjEl,
    tests
      ? {
          "project.tests": () => {
            runTests(projectId).catch(() => {});
            setShowTests((n) => n + 1);
          },
        }
      : {},
  );
  return showTests;
}
