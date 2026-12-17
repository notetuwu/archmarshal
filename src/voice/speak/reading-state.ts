// Which answer is being read aloud now, who's told when that changes, and the answers not to take up again.

/** The answer being read (its key, "chat:index"), and what of it was handed to speak() so far. */
export const rs: { reading: { key: string; said: string } | null } = { reading: null };
export const readingWatchers = new Set<(key: string | null) => void>();
export function setReading(r: typeof rs.reading) {
  rs.reading = r;
  for (const f of readingWatchers) f(r?.key ?? null);
}
/** Answers whose reading was stopped while they were being written: they aren't taken up again. */
export const hushed = new Set<string>();
