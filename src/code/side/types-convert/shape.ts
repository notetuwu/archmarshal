// Shapes: what each read value is (shapeOf), what fits two of them (merge), and a shape as text (sig).
import type { Node } from "./read-scan";

export type PrimKind = "bool" | "int" | "long" | "float" | "str" | "date" | "datetime" | "uuid";
export type Alt =
  | { k: PrimKind; /** A time without a time zone was seen. */ local?: boolean }
  | { k: "arr"; of: Ty }
  | { k: "obj"; fields: Map<string, { ty: Ty; missing: boolean }>; name: string };
/** What a value can be: any of `alts` (none: nothing is known), or null, or not there at all (undefined). */
export interface Ty {
  null: boolean;
  undef: boolean;
  alts: Alt[];
}

export const NUMS: PrimKind[] = ["int", "long", "float"],
  TEXTS: PrimKind[] = ["str", "date", "datetime", "uuid"];
export const isNum = (k: string) => NUMS.includes(k as PrimKind);
export const DATE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
export const DATETIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/i;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const nothing = (): Ty => ({ null: false, undef: false, alts: [] });

export function shapeOf(n: Node, formats: boolean): Ty {
  const one = (a: Alt): Ty => ({ null: false, undef: false, alts: [a] });
  switch (n.k) {
    case "null":
      return { ...nothing(), null: true };
    case "undef":
      return { ...nothing(), undef: true };
    case "bool":
      return one({ k: "bool" });
    case "num":
      return one({ k: !n.int ? "float" : Math.abs(n.v) > 2147483647 ? "long" : "int" });
    case "str": {
      if (n.when) return one({ k: formats ? "datetime" : "str" });
      if (formats) {
        if (DATE.test(n.v)) return one({ k: "date" });
        const m = DATETIME.exec(n.v);
        if (m) return one({ k: "datetime", local: !m[1] });
        if (UUID.test(n.v)) return one({ k: "uuid" });
      }
      return one({ k: "str" });
    }
    case "arr": {
      const of = n.items.map((x) => shapeOf(x, formats)).reduce(merge, nothing());
      // (A hole in a list is a null there: a list has no "not there".)
      return one({ k: "arr", of: { ...of, null: of.null || of.undef, undef: false } });
    }
    case "obj":
      return one({
        k: "obj",
        name: "",
        fields: new Map(n.entries.map(([key, v]) => [key, { ty: shapeOf(v, formats), missing: false }])),
      });
  }
}

/** What fits both, put into `a` (which is changed, and returned; `b` is used up: both are fresh from shapeOf, so
 *  nothing else holds them). Numbers widen (an integer and a float are a float), a date and other text are text, two
 *  objects become one with every key of either (a key only one has is `missing`), two lists a list of what fits both. */
export function merge(a: Ty, b: Ty): Ty {
  const alts = a.alts;
  for (const y of b.alts) {
    const at = alts.findIndex(
      (x) =>
        x.k === y.k ||
        (isNum(x.k) && isNum(y.k)) ||
        (TEXTS.includes(x.k as PrimKind) && TEXTS.includes(y.k as PrimKind)),
    );
    const x = alts[at];
    if (!x) alts.push(y);
    else if (x.k === "arr" && y.k === "arr") merge(x.of, y.of);
    else if (x.k === "obj" && y.k === "obj") {
      for (const [key, f] of x.fields) {
        const g = y.fields.get(key);
        if (g) {
          merge(f.ty, g.ty);
          f.missing ||= g.missing;
        } else f.missing = true;
      }
      for (const [key, g] of y.fields) if (!x.fields.has(key)) x.fields.set(key, { ty: g.ty, missing: true });
    } else if (isNum(x.k))
      alts[at] = { k: NUMS[Math.max(NUMS.indexOf(x.k as PrimKind), NUMS.indexOf(y.k as PrimKind))] };
    else if (x.k !== y.k) alts[at] = { k: "str" };
    else if (x.k === "datetime") alts[at] = { k: "datetime", local: !!(x.local || (y as { local?: boolean }).local) };
  }
  a.null ||= b.null;
  a.undef ||= b.undef;
  return a;
}

/** A shape as text, the same for the same shape (names aside): tells whether two objects can share a type. */
export function sig(ty: Ty): string {
  const alt = (a: Alt): string =>
    a.k === "arr"
      ? `[${sig(a.of)}]`
      : a.k === "obj"
        ? `{${[...a.fields]
            .map(([k, f]) => `${JSON.stringify(k)}${f.missing ? "?" : ""}:${sig(f.ty)}`)
            .sort()
            .join(",")}}`
        : a.k === "datetime" && a.local
          ? "localtime"
          : a.k;
  return `${ty.alts.map(alt).sort().join("|")}${ty.null ? "|null" : ""}${ty.undef ? "|undef" : ""}`;
}
