// The writer for Kotlin data classes.
import { type Named } from "./name-all";
import { type Options } from "./options";
import { blocks, core, fieldsOf, full, mixedNote, q, type Words } from "./write-shared";
import { camel, startable } from "./words";

export const KOTLIN_KEYWORDS = new Set(
  "as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while".split(
    " ",
  ),
);

export function kotlin(n: Named, o: Options): string {
  const need = new Set<string>();
  const vis = o.exported ? "" : "internal ";
  const KT: Words = {
    prim: (a) => {
      if (a.k === "date") {
        need.add("kotlinx.datetime.LocalDate");
        return "LocalDate";
      }
      if (a.k === "datetime") {
        const t = a.local ? "LocalDateTime" : "Instant";
        need.add(`kotlinx.datetime.${t}`);
        return t;
      }
      return a.k === "bool"
        ? "Boolean"
        : a.k === "int"
          ? "Int"
          : a.k === "long"
            ? "Long"
            : a.k === "float"
              ? "Double"
              : "String";
    },
    arr: (t) => `List<${t}>`,
    get unknown() {
      need.add("kotlinx.serialization.json.JsonElement");
      return "JsonElement";
    },
    nul: (t) => `${t}?`,
  };
  const nameOf = (key: string) => startable(camel(key), "_", "field");
  const ticks = (s: string) => (KOTLIN_KEYWORDS.has(s) ? `\`${s}\`` : s);
  const out = n.decls.map((d) => {
    const rows = fieldsOf(d, o, nameOf, ticks).map((f) => {
      const renamed = f.name.replace(/`/g, "") !== f.key;
      if (renamed) need.add("kotlinx.serialization.SerialName");
      const note = mixedNote(f.ty);
      return `    ${renamed ? `@SerialName(${q(f.key).replace(/\$/g, "\\$")}) ` : ""}${o.readonly ? "val" : "var"} ${f.name}: ${core(f.ty, KT)}${f.optional || f.nullable ? "?" : ""}${f.optional ? " = null" : ""},${note ? ` // ${note}` : ""}`;
    });
    need.add("kotlinx.serialization.Serializable");
    // (A data class needs at least one field.)
    return rows.length
      ? `@Serializable\n${vis}data class ${d.name}(\n${rows.join("\n")}\n)`
      : `@Serializable\n${vis}class ${d.name}`;
  });
  if (n.alias) out.unshift(`${vis}typealias ${n.alias} = ${full(n.root, KT)}`);
  return blocks([
    [...need]
      .sort()
      .map((u) => `import ${u}`)
      .join("\n"),
    ...out,
  ]);
}
