// Drive, part of the portal like Mail: folders on this computer as a file explorer (server/drive/, src/drive/). It's
// a place with a page of its own in the left bar's apps; it has no tools for the chat yet.
import type { LiveApp } from "./app";

export function driveApp(): LiveApp {
  return {
    id: "drive",
    name: "Drive",
    description:
      "Folders on this computer as a file explorer: drives, pinned folders, upload, previews, and deleting into a trash.",
    icon: "folder",
    builtIn: true,
    url: "",
    page: "",
    version: "",
    guide: "",
    enabled: true,
    running: true,
    problem: "",
    wants: [],
    restart: false,
    examples: [],
    grants: { models: false, gmail: false, drive: false, cloud: false },
    tools: [],
  };
}
