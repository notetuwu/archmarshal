// What the writers share: how a language writes a type (Words), a type's fields as it names them, small text helpers.
import { type Alt, type PrimKind, type Ty } from "./shape";
import { type Decl } from "./name-all";
import { type Options } from "./options";

/** How one language writes a type. `arr` gets the element's type both written and as it is. */
export interface Words {
  prim(a: { k: PrimKind; local?: boolean }): string;
  arr(inner: string, of: Ty): string;
  /** None: the language has no "one of these", and `unknown` is written instead. */
  union?(parts: string[]): string;
  unknown: string;
  nul(t: string, ty: Ty): string;
  ref?(name: string): string;
}
export function core(ty: Ty, w: Words): string {
  if (!ty.alts.length) return w.unknown;
  const parts = ty.alts.map((a) =>
    a.k === "arr" ? w.arr(full(a.of, w), a.of) : a.k === "obj" ? (w.ref ? w.ref(a.name) : a.name) : w.prim(a),
  );
  return parts.length === 1 ? parts[0] : w.union ? w.union([...new Set(parts)]) : w.unknown;
}
export const full = (ty: Ty, w: Words): string => (ty.null ? w.nul(core(ty, w), ty) : core(ty, w));
/** Whether a type is written as the language's "anything" (nothing known, or several things where there's no union). */
export const loose = (ty: Ty) => ty.alts.length !== 1;

/** For a language without unions: what the mixed values were, to say in a comment beside the field. */
export function mixedNote(ty: Ty): string {
  const say = (a: Alt): string =>
    a.k === "arr"
      ? "list"
      : a.k === "obj"
        ? a.name
        : a.k === "bool"
          ? "boolean"
          : a.k === "int" || a.k === "long"
            ? "integer"
            : a.k === "float"
              ? "number"
              : a.k === "str"
                ? "string"
                : a.k === "date"
                  ? "date"
                  : a.k === "datetime"
                    ? "time"
                    : "UUID";
  if (ty.alts.length > 1) return ty.alts.map(say).join(" or ");
  const a = ty.alts[0];
  return a?.k === "arr" ? mixedNote(a.of) : "";
}

export interface F {
  key: string;
  name: string;
  ty: Ty;
  optional: boolean;
  nullable: boolean;
  renamed: boolean;
}
/** A type's fields as a language writes them: each with its name there (made valid, and different from the others'),
 *  whether it may be left out, and whether it may be null (`ty.null` says the same). */
export function fieldsOf(
  d: Decl,
  o: Options,
  nameOf: (key: string) => string,
  finish: (name: string) => string = (x) => x,
): F[] {
  const taken = new Set<string>();
  return [...d.obj.fields].map(([key, f]) => {
    let optional = f.missing || f.ty.undef,
      nullable = f.ty.null;
    if (optional && o.missing === "nullable") {
      optional = false;
      nullable = true;
    }
    const base = nameOf(key);
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}${n}`;
    taken.add(name);
    // (`finish`: what a language puts around a name that is one of its own words, once the name is settled.)
    name = finish(name);
    return { key, name, ty: { ...f.ty, null: nullable, undef: false }, optional, nullable, renamed: name !== key };
  });
}
export const q = (s: string) => JSON.stringify(s);
export const lines = (parts: (string | false | null | undefined)[]) =>
  parts.filter((p): p is string => typeof p === "string").join("\n");
export const blocks = (parts: string[]) => parts.filter(Boolean).join("\n\n") + "\n";
export const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - s.length));
