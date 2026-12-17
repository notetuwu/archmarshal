// The writer for C# classes and records.
import { type Named } from "./name-all";
import { type Options } from "./options";
import { blocks, core, fieldsOf, full, mixedNote, q, type F, type Words } from "./write-shared";
import { pascal, startable } from "./words";

export function csharp(n: Named, o: Options, form: "class" | "record"): string {
  const need = new Set<string>();
  const vis = o.exported ? "public" : "internal";
  const CS: Words = {
    prim: (a) => {
      if (a.k === "date" || a.k === "datetime" || a.k === "uuid") need.add("System");
      return a.k === "bool"
        ? "bool"
        : a.k === "int"
          ? "int"
          : a.k === "long"
            ? "long"
            : a.k === "float"
              ? "double"
              : a.k === "date"
                ? "DateOnly"
                : a.k === "datetime"
                  ? a.local
                    ? "DateTime"
                    : "DateTimeOffset"
                  : a.k === "uuid"
                    ? "Guid"
                    : "string";
    },
    arr: (t) => {
      need.add("System.Collections.Generic");
      return `List<${t}>`;
    },
    get unknown() {
      need.add("System.Text.Json");
      return "JsonElement";
    },
    nul: (t) => `${t}?`,
  };
  const out = n.decls.map((d) => {
    // (A member can't have the name of the type it's in.)
    const fs = fieldsOf(d, o, (key) => {
      const s = startable(pascal(key), "_", "Field");
      return s === d.name ? `${s}Value` : s;
    });
    if (fs.length) need.add("System.Text.Json.Serialization");
    const type = (f: F) => `${core(f.ty, CS)}${f.optional || f.nullable ? "?" : ""}`;
    const note = (f: F) => {
      const m = mixedNote(f.ty);
      return m ? ` // ${m}` : "";
    };
    if (form === "record") {
      const sorted = [...fs.filter((f) => !f.optional), ...fs.filter((f) => f.optional)];
      const rows = sorted.map(
        (f, i) =>
          `    [property: JsonPropertyName(${q(f.key)})] ${type(f)} ${f.name}${f.optional ? " = null" : ""}${i < sorted.length - 1 ? "," : ""}${note(f)}`,
      );
      return rows.length ? `${vis} record ${d.name}(\n${rows.join("\n")}\n);` : `${vis} record ${d.name}();`;
    }
    const rows = fs.map(
      (f) =>
        `    [JsonPropertyName(${q(f.key)})]\n    public ${f.optional ? "" : "required "}${type(f)} ${f.name} { get; ${o.readonly ? "init" : "set"}; }${note(f)}`,
    );
    return `${vis} class ${d.name}\n{\n${rows.join("\n\n")}${rows.length ? "\n" : ""}}`;
  });
  if (n.alias) out.unshift(`// What was pasted is a ${full(n.root, CS)}.`);
  const usings = [...need]
    .sort()
    .map((u) => `using ${u};`)
    .join("\n");
  return blocks([usings, ...out]);
}
