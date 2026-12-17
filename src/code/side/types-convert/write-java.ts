// The writer for Java records.
import { type Named } from "./name-all";
import { type Options } from "./options";
import { blocks, core, fieldsOf, mixedNote, q, type Words } from "./write-shared";
import { camel, startable } from "./words";

export const JAVA_KEYWORDS = new Set(
  "abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null var record yield".split(
    " ",
  ),
);

export function java(n: Named, o: Options): string {
  const need = new Set<string>();
  const make = (boxed: boolean): Words => ({
    prim: (a) => {
      if (a.k === "date") {
        need.add("java.time.LocalDate");
        return "LocalDate";
      }
      if (a.k === "datetime") {
        const t = a.local ? "LocalDateTime" : "OffsetDateTime";
        need.add(`java.time.${t}`);
        return t;
      }
      if (a.k === "uuid") {
        need.add("java.util.UUID");
        return "UUID";
      }
      return a.k === "bool"
        ? boxed
          ? "Boolean"
          : "boolean"
        : a.k === "int"
          ? boxed
            ? "Integer"
            : "int"
          : a.k === "long"
            ? boxed
              ? "Long"
              : "long"
            : a.k === "float"
              ? boxed
                ? "Double"
                : "double"
              : "String";
    },
    arr: (_t, of) => {
      need.add("java.util.List");
      return `List<${core(of, BOXED)}>`;
    },
    unknown: "Object",
    nul: (t) => t,
  });
  const BOXED: Words = make(true),
    PLAIN = make(false);
  const nameOf = (key: string) => {
    const s = startable(camel(key), "_", "field");
    return JAVA_KEYWORDS.has(s) ? `${s}_` : s;
  };
  const out = n.decls.map((d, i) => {
    const fs = fieldsOf(d, o, nameOf);
    const rows = fs.map((f, k) => {
      if (f.renamed) need.add("com.fasterxml.jackson.annotation.JsonProperty");
      const note = [f.optional ? "may be left out" : f.nullable ? "may be null" : "", mixedNote(f.ty)]
        .filter(Boolean)
        .join("; ");
      return `    ${f.renamed ? `@JsonProperty(${q(f.key)}) ` : ""}${core(f.ty, f.optional || f.nullable ? BOXED : PLAIN)} ${f.name}${k < fs.length - 1 ? "," : ""}${note ? ` // ${note}` : ""}`;
    });
    // (One file holds one public type: the first one.)
    const vis = o.exported && i === 0 ? "public " : "";
    return rows.length ? `${vis}record ${d.name}(\n${rows.join("\n")}\n) {}` : `${vis}record ${d.name}() {}`;
  });
  if (n.alias) {
    const t = core(n.root, BOXED);
    out.unshift(`// What was pasted is a ${t}.`);
  }
  return blocks([
    [...need]
      .sort()
      .map((u) => `import ${u};`)
      .join("\n"),
    ...out,
  ]);
}
