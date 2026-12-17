// What Ollama's Find tab keeps while the page is open (also while another tab shows): what's typed, what the library
// found, and the sizes of the models opened.
import { useState } from "react";
import type { Lib, Tag } from "./types";

export function useLibrary() {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Lib[] | null>(null);
  const [tags, setTags] = useState<Record<string, Tag[] | "loading">>({});
  return { q, setQ, found, setFound, tags, setTags };
}
export type Library = ReturnType<typeof useLibrary>;
