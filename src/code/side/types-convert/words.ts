// Names from keys: a key's words, PascalCase, camelCase and snake_case, the singular of a plural.

/** A key's words, in small letters: "user_id", "userId", "User-ID" → user, id. */
export function wordsOf(key: string): string[] {
  return key
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}
export const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
export const pascal = (key: string) => wordsOf(key).map(cap).join("");
export const camel = (key: string) =>
  wordsOf(key)
    .map((w, i) => (i ? cap(w) : w))
    .join("");
export const snake = (key: string) => wordsOf(key).join("_");
export const plainIdent = (s: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(s);
/** A name that may not start with a digit and may not be empty. */
export const startable = (name: string, lead: string, fallback: string) =>
  !name ? fallback : /^\p{N}/u.test(name) ? lead + name : name;

export const SINGULAR: Record<string, string> = {
  people: "person",
  children: "child",
  men: "man",
  women: "woman",
  feet: "foot",
  teeth: "tooth",
  mice: "mouse",
  geese: "goose",
  indices: "index",
  matrices: "matrix",
  vertices: "vertex",
  criteria: "criterion",
  media: "medium",
};
/** One of them: "addresses" → "address", "categories" → "category". The word itself when it isn't a plural. */
export function singular(w: string): string {
  const low = w.toLowerCase();
  if (SINGULAR[low]) return SINGULAR[low];
  if (low.length < 3) return w;
  if (/ies$/.test(low) && low.length > 4) return w.slice(0, -3) + "y";
  if (/(ss|ch|sh|x|zz)es$/.test(low)) return w.slice(0, -2);
  if (/[^aeo]uses$/.test(low)) return w.slice(0, -2);
  if (/(ss|us|is|ews|series|species)$/.test(low)) return w;
  if (/s$/.test(low)) return w.slice(0, -1);
  return w;
}
/** A type's name for the elements of the list under a key: "line_items" → LineItem; "data" → DataItem. */
export function elementName(hint: string): string {
  const ws = wordsOf(hint);
  if (!ws.length) return "Item";
  const last = ws[ws.length - 1],
    one = singular(last);
  return one === last ? `${ws.map(cap).join("")}Item` : [...ws.slice(0, -1), one].map(cap).join("");
}
