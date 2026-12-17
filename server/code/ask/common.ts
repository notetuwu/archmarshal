// What the quick questions' parts share: the error with a status, and the limits.

export type Reply = (status: number, body: unknown) => void;
export class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** How long an answer may take, how long one is kept after it ends, and how long it goes on with nobody asking. */
export const PATIENCE = 180_000,
  KEEP = 120_000,
  UNWATCHED = 45_000;
/** What's taken of what the page sends, at most (characters). */
export const MAX = { code: 16_000, before: 6_000, after: 3_000, q: 4_000, a: 12_000, turns: 12 };
