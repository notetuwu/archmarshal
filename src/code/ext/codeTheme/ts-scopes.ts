// TypeScript's scope names as a VS Code theme sees them: each name with ".ts" after it, and a whole stack under
// "source.ts". Used to write the kinds of code and the samples shortly.

/** "a b" → "a.ts b.ts". */
export const S = (s: string) =>
  s
    .split(" ")
    .map((x) => `${x}.ts`)
    .join(" ");
/** A stack of TypeScript's scopes, as a theme reads it ("source.ts a.ts b.ts"). */
export const ts = (s: string) =>
  `source.ts ${s
    .split(" ")
    .map((x) => `${x}.ts`)
    .join(" ")}`;
