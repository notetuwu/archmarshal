// The writer for Python: TypedDict, dataclass and Pydantic model.
import { type Named } from "./name-all";
import { type Options } from "./options";
import { fieldsOf, full, lines, q, type F, type Words } from "./write-shared";
import { isNum } from "./shape";
import { snake, startable } from "./words";

export const PY_KEYWORDS = new Set(
  "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(
    " ",
  ),
);
/** Names a Pydantic model has itself. */
export const PYDANTIC_OWN = new Set([
  "copy",
  "json",
  "dict",
  "schema",
  "validate",
  "construct",
  "model_config",
  "model_fields",
  "model_dump",
  "model_validate",
]);

export function python(n: Named, o: Options, form: "typeddict" | "dataclass" | "pydantic"): string {
  const need = new Set<string>();
  const raw = form === "typeddict";
  const PY: Words = {
    prim: (a) => {
      if (a.k === "bool") return "bool";
      if (isNum(a.k)) return a.k === "float" ? "float" : "int";
      // (A TypedDict describes the data as it's read, where a date is still text.)
      if (raw || a.k === "str") return "str";
      if (a.k === "uuid") {
        need.add("uuid");
        return "UUID";
      }
      need.add("dt");
      return a.k === "date" ? "dt.date" : "dt.datetime";
    },
    arr: (t) => `list[${t}]`,
    union: (p) => p.join(" | "),
    unknown: "Any",
    nul: (t, ty) => (ty.alts.length ? `${t} | None` : "None"),
  };
  const pyIdent = (key: string) => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(key);
  const valid = (key: string) =>
    pyIdent(key) && !PY_KEYWORDS.has(key) && !(form === "pydantic" && (key.startsWith("_") || PYDANTIC_OWN.has(key)));
  const nameOf = (key: string) => {
    if (valid(key)) return key;
    const s = startable(snake(key), "n_", "field");
    return valid(s) ? s : `${s}_`;
  };
  const out = n.deps.map((d) => {
    const fs = fieldsOf(d, o, raw ? (k) => k : nameOf);
    if (form === "typeddict") {
      const type = (f: F) => {
        let t = full(f.ty, PY);
        if (o.readonly) {
          need.add("ReadOnly");
          t = `ReadOnly[${t}]`;
        }
        if (f.optional) {
          need.add("NotRequired");
          t = `NotRequired[${t}]`;
        }
        return t;
      };
      if (!fs.length) return `class ${d.name}(TypedDict):\n    pass`;
      // (Keys that aren't names can only be written the other way, as a dict of them.)
      if (fs.some((f) => !pyIdent(f.key) || PY_KEYWORDS.has(f.key)))
        return `${d.name} = TypedDict("${d.name}", {\n${fs.map((f) => `    ${q(f.key)}: ${type(f)},`).join("\n")}\n})`;
      return `class ${d.name}(TypedDict):\n${fs.map((f) => `    ${f.key}: ${type(f)}`).join("\n")}`;
    }
    const typed = (f: F) => `${full(f.ty, PY)}${f.optional && !f.nullable && f.ty.alts.length ? " | None" : ""}`;
    if (form === "dataclass") {
      // (Fields with a default come after the ones without, as Python wants.)
      const sorted = [...fs.filter((f) => !f.optional), ...fs.filter((f) => f.optional)];
      const body = sorted.map(
        (f) => `    ${f.name}: ${typed(f)}${f.optional ? " = None" : ""}${f.renamed ? `  # ${q(f.key)}` : ""}`,
      );
      return `@dataclass${o.readonly ? "(frozen=True)" : ""}\nclass ${d.name}:\n${body.length ? body.join("\n") : "    pass"}`;
    }
    const aliased = fs.some((f) => f.renamed);
    const config = [o.readonly && "frozen=True", aliased && "populate_by_name=True"].filter(Boolean).join(", ");
    if (config) need.add("ConfigDict");
    if (aliased) need.add("Field");
    const body = fs.map(
      (f) =>
        `    ${f.name}: ${typed(f)}${f.renamed ? ` = Field(${f.optional ? "default=None, " : ""}alias=${q(f.key)})` : f.optional ? " = None" : ""}`,
    );
    return lines([
      `class ${d.name}(BaseModel):`,
      config ? `    model_config = ConfigDict(${config})` : null,
      config && body.length ? "" : null,
      ...body,
      !config && !body.length ? "    pass" : null,
    ]);
  });
  if (n.alias) out.push(`${n.alias} = ${full(n.root, PY)}`);
  // (Whether Any is used is told from what was written: a field that is only ever null is None, not Any.)
  if (out.some((x) => /\bAny\b/.test(x))) need.add("Any");
  const typing = [
    need.has("Any") && "Any",
    need.has("NotRequired") && "NotRequired",
    need.has("ReadOnly") && "ReadOnly",
    raw && n.decls.length > 0 && "TypedDict",
  ]
    .filter(Boolean)
    .join(", ");
  const head = lines([
    need.has("dt") ? "import datetime as dt" : null,
    form === "dataclass" ? "from dataclasses import dataclass" : null,
    typing ? `from typing import ${typing}` : null,
    need.has("uuid") ? "from uuid import UUID" : null,
  ]);
  // (What isn't Python's own comes after a line of space.)
  const theirs =
    form === "pydantic" && n.decls.length
      ? `from pydantic import ${["BaseModel", need.has("ConfigDict") && "ConfigDict", need.has("Field") && "Field"].filter(Boolean).join(", ")}`
      : "";
  return [[head, theirs].filter(Boolean).join("\n\n"), ...out].filter(Boolean).join("\n\n\n") + "\n";
}
