// The writers for TypeScript (interface and type), Zod, JSDoc and JSON Schema.
import { blocks, core, fieldsOf, full, lines, q, type F, type Words } from "./write-shared";
import { isNum, type Ty } from "./shape";
import { type Decl, type Named } from "./name-all";
import { type Options } from "./options";

export const TS: Words = {
  prim: (a) => (a.k === "bool" ? "boolean" : isNum(a.k) ? "number" : "string"),
  arr: (t) => (/[ |]/.test(t) ? `(${t})[]` : `${t}[]`),
  union: (p) => p.join(" | "),
  unknown: "unknown",
  nul: (t, ty) => (ty.alts.length ? `${t} | null` : "null"),
};
export const tsKey = (key: string) => (/^[A-Za-z_$][\w$]*$/.test(key) ? key : q(key));

export function typescript(n: Named, o: Options, form: "interface" | "type"): string {
  const ex = o.exported ? "export " : "",
    ro = o.readonly ? "readonly " : "";
  const out = n.decls.map((d) => {
    const body = fieldsOf(d, o, (k) => k).map(
      (f) => `  ${ro}${tsKey(f.key)}${f.optional ? "?" : ""}: ${full(f.ty, TS)};`,
    );
    const inner = body.length ? `{\n${body.join("\n")}\n}` : "{}";
    return form === "interface" ? `${ex}interface ${d.name} ${inner}` : `${ex}type ${d.name} = ${inner};`;
  });
  if (n.alias) out.unshift(`${ex}type ${n.alias} = ${full(n.root, TS)};`);
  return blocks(out);
}

export function zod(n: Named, o: Options): string {
  const ex = o.exported ? "export " : "";
  const Z: Words = {
    prim: (a) =>
      a.k === "bool"
        ? "z.boolean()"
        : a.k === "float"
          ? "z.number()"
          : isNum(a.k)
            ? "z.number().int()"
            : a.k === "date"
              ? "z.string().date()"
              : a.k === "datetime"
                ? `z.string().datetime({ ${a.local ? "local" : "offset"}: true })`
                : a.k === "uuid"
                  ? "z.string().uuid()"
                  : "z.string()",
    arr: (t) => `z.array(${t})`,
    union: (p) => `z.union([${p.join(", ")}])`,
    unknown: "z.unknown()",
    nul: (t, ty) => (ty.alts.length ? `${t}.nullable()` : "z.null()"),
    ref: (name) => `${name}Schema`,
  };
  const field = (f: F) =>
    f.optional && f.nullable && f.ty.alts.length
      ? `${core(f.ty, Z)}.nullish()`
      : `${full(f.ty, Z)}${f.optional ? ".optional()" : ""}`;
  const out = n.deps.map((d) => {
    const body = fieldsOf(d, o, (k) => k).map((f) => `  ${tsKey(f.key)}: ${field(f)},`);
    return `${ex}const ${d.name}Schema = z.object({${body.length ? `\n${body.join("\n")}\n` : ""}})${o.readonly ? ".readonly()" : ""};\n${ex}type ${d.name} = z.infer<typeof ${d.name}Schema>;`;
  });
  if (n.alias)
    out.push(
      `${ex}const ${n.alias}Schema = ${full(n.root, Z)};\n${ex}type ${n.alias} = z.infer<typeof ${n.alias}Schema>;`,
    );
  return blocks([`import { z } from "zod";`, ...out]);
}

export function jsdoc(n: Named, o: Options): string {
  const out = n.decls.map((d) => {
    const fs = fieldsOf(d, o, (k) => k);
    // (A key that isn't a name can't be a @property; the whole type is written as an object instead.)
    if (fs.some((f) => !/^[A-Za-z_$][\w$]*$/.test(f.key)))
      return `/**\n * @typedef {{\n${fs.map((f) => ` *   ${tsKey(f.key).replace(/\*\//g, "*\\/")}${f.optional ? "?" : ""}: ${full(f.ty, TS)},`).join("\n")}\n * }} ${d.name}\n */`;
    return lines([
      "/**",
      ` * @typedef {Object} ${d.name}`,
      ...fs.map((f) => ` * @property {${full(f.ty, TS)}} ${f.optional ? `[${f.key}]` : f.key}`),
      " */",
    ]);
  });
  if (n.alias) out.unshift(`/** @typedef {${full(n.root, TS)}} ${n.alias} */`);
  return blocks(out);
}

/** JSON with two spaces, small leaves on one line ({ "type": "string" }). */
export function pretty(v: unknown, ind: string): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  const flat = (x: unknown) => x === null || typeof x !== "object";
  if (Array.isArray(v)) {
    if (v.every(flat)) {
      const one = `[${v.map((x) => JSON.stringify(x)).join(", ")}]`;
      if (one.length + ind.length <= 96) return one;
    }
    return `[\n${v.map((x) => `${ind}  ${pretty(x, `${ind}  `)}`).join(",\n")}\n${ind}]`;
  }
  const entries = Object.entries(v as Record<string, unknown>);
  if (!entries.length) return "{}";
  if (
    entries.every(([, x]) => flat(x) || (Array.isArray(x) && x.every(flat) && x.length <= 4)) &&
    entries.length <= 3 &&
    ind
  ) {
    const one = `{ ${entries.map(([k, x]) => `${JSON.stringify(k)}: ${Array.isArray(x) ? `[${x.map((y) => JSON.stringify(y)).join(", ")}]` : JSON.stringify(x)}`).join(", ")} }`;
    if (one.length + ind.length <= 96) return one;
  }
  return `{\n${entries.map(([k, x]) => `${ind}  ${JSON.stringify(k)}: ${pretty(x, `${ind}  `)}`).join(",\n")}\n${ind}}`;
}

export function jsonSchema(n: Named, o: Options): string {
  type S = Record<string, unknown>;
  const of = (ty: Ty): S => {
    const parts: S[] = ty.alts.map((a): S =>
      a.k === "arr"
        ? { type: "array", items: of(a.of) }
        : a.k === "obj"
          ? { $ref: `#/$defs/${a.name}` }
          : a.k === "bool"
            ? { type: "boolean" }
            : a.k === "float"
              ? { type: "number" }
              : isNum(a.k)
                ? { type: "integer" }
                : // (JSON Schema's date-time has a time zone in it, so a time without one is plain text.)
                  a.k === "str" || (a.k === "datetime" && a.local)
                  ? { type: "string" }
                  : { type: "string", format: a.k === "datetime" ? "date-time" : a.k },
    );
    if (ty.null) parts.push({ type: "null" });
    if (!parts.length) return {};
    if (parts.length === 1) return parts[0];
    return parts.every((p) => Object.keys(p).length === 1 && typeof p.type === "string")
      ? { type: parts.map((p) => p.type) }
      : { anyOf: parts };
  };
  const decl = (d: Decl): S => {
    const fs = fieldsOf(d, o, (k) => k),
      required = fs.filter((f) => !f.optional).map((f) => f.key);
    return {
      type: "object",
      properties: Object.fromEntries(fs.map((f) => [f.key, of(f.ty)])),
      ...(required.length ? { required } : {}),
    };
  };
  const rootDecl = n.alias ? null : n.decls[0];
  const defs = n.decls.filter((d) => d !== rootDecl);
  const doc: S = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: n.alias || n.rootName,
    ...(rootDecl ? decl(rootDecl) : of(n.root)),
    ...(defs.length ? { $defs: Object.fromEntries(defs.map((d) => [d.name, decl(d)])) } : {}),
  };
  return pretty(doc, "") + "\n";
}
