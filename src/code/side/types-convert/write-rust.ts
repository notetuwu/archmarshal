// The writer for Rust structs with serde.
import { type Named } from "./name-all";
import { type Options } from "./options";
import { blocks, core, fieldsOf, full, lines, loose, mixedNote, q, type Words } from "./write-shared";
import { cap, snake, startable } from "./words";

export const RUST_KEYWORDS = new Set(
  "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while abstract become box do final macro override priv try typeof unsized virtual yield".split(
    " ",
  ),
);

export function rust(n: Named, o: Options): string {
  const pub = o.exported ? "pub " : "";
  const RS: Words = {
    prim: (a) =>
      a.k === "bool"
        ? "bool"
        : a.k === "int" || a.k === "long"
          ? "i64"
          : a.k === "float"
            ? "f64"
            : a.k === "date"
              ? "chrono::NaiveDate"
              : a.k === "datetime"
                ? a.local
                  ? "chrono::NaiveDateTime"
                  : "chrono::DateTime<chrono::Utc>"
                : a.k === "uuid"
                  ? "uuid::Uuid"
                  : "String",
    arr: (t) => `Vec<${t}>`,
    unknown: "serde_json::Value",
    // (serde_json's Value has a null of its own.)
    nul: (t, ty) => (loose(ty) ? t : `Option<${t}>`),
  };
  const nameOf = (key: string) => {
    const s = startable(snake(key), "_", "field");
    return RUST_KEYWORDS.has(s) ? `${s}_` : s;
  };
  /** What serde makes of a field's name under rename_all = "camelCase". */
  const serdeCamel = (name: string) =>
    name
      .split("_")
      .filter(Boolean)
      .map((w, i) => (i ? cap(w) : w))
      .join("");
  const out = n.decls.map((d) => {
    const fs = fieldsOf(d, o, nameOf);
    // (When the keys are camelCase throughout, one line says so instead of a rename on every field.)
    const camelAll = fs.length > 0 && fs.every((f) => serdeCamel(f.name) === f.key) && fs.some((f) => f.name !== f.key);
    const body = fs.flatMap((f) => {
      const some = (f.optional || f.nullable) && !loose(f.ty),
        note = mixedNote(f.ty);
      const attrs = [
        (camelAll ? serdeCamel(f.name) : f.name) !== f.key ? `rename = ${q(f.key)}` : "",
        f.optional ? (some ? `default, skip_serializing_if = "Option::is_none"` : "default") : "",
      ]
        .filter(Boolean)
        .join(", ");
      const type = some ? `Option<${core(f.ty, RS)}>` : core(f.ty, RS);
      return [
        attrs ? `    #[serde(${attrs})]` : null,
        `    ${pub}${f.name}: ${type},${note ? ` // ${note}` : ""}`,
      ].filter((x): x is string => !!x);
    });
    return lines([
      "#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]",
      camelAll ? `#[serde(rename_all = "camelCase")]` : null,
      body.length ? `${pub}struct ${d.name} {` : `${pub}struct ${d.name} {}`,
      ...body,
      body.length ? "}" : null,
    ]);
  });
  if (n.alias) out.unshift(`${pub}type ${n.alias} = ${full(n.root, RS)};`);
  return blocks([n.decls.length ? "use serde::{Deserialize, Serialize};" : "", ...out]);
}
