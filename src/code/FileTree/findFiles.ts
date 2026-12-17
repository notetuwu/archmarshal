// Finding files by name: the best matches of what's typed among a folder's files.
import { fuzzy } from "../files";

export function findFiles(query: string, files: string[]): string[] {
  const q = query.trim();
  if (!q) return [];
  const scored: [number, string][] = [];
  for (const f of files) {
    const s = fuzzy(q, f);
    if (s >= 0) scored.push([s, f]);
  }
  return scored
    .sort((a, b) => b[0] - a[0] || a[1].localeCompare(b[1]))
    .slice(0, 60)
    .map((x) => x[1]);
}
