// Reading what Gmail hands back: senders, headers, and the parts of an email.
/** "Ann Lee <ann@x.org>" as a name and an address. */
export function sender(from: string) {
  const address = (from.match(/<([^>]+)>\s*$/)?.[1] || (from.includes("@") ? from : "")).trim();
  return {
    name:
      from
        .replace(/\s*<[^>]*>\s*$/, "")
        .replace(/^"|"$/g, "")
        .trim() || address,
    address,
  };
}
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
export const plain = (s: unknown) =>
  String(s || "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_m, e: string) => ENT[e])
    .replace(/[​-‏͏]/g, "")
    .trim();
export const header = (m: any, name: string) =>
  plain((m.payload?.headers || []).find((h: any) => String(h.name).toLowerCase() === name)?.value);

export const partsOf = (m: any) => {
  const parts: any[] = [];
  const walk = (p: any) => {
    if (!p) return;
    parts.push(p);
    for (const c of p.parts || []) walk(c);
  };
  walk(m.payload);
  return parts;
};

/** The name a part is shown under inside the email's own text ("cid:…"), if it has one. */
export const contentId = (p: any) =>
  String((p.headers || []).find((h: any) => String(h.name).toLowerCase() === "content-id")?.value || "").replace(
    /^<|>$/g,
    "",
  );
