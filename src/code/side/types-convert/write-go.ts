// The writer for Go structs with json tags.
import { type Named } from "./name-all";
import { type Options } from "./options";
import { blocks, core, fieldsOf, full, loose, mixedNote, pad, q, type Words } from "./write-shared";
import { cap, startable, wordsOf } from "./words";

export const GO_INITIALS = new Set([
  "id",
  "uid",
  "url",
  "uri",
  "http",
  "https",
  "api",
  "uuid",
  "json",
  "html",
  "xml",
  "ip",
  "sql",
  "cpu",
  "ui",
  "tls",
  "ssh",
  "tcp",
  "udp",
  "dns",
  "ascii",
  "utf8",
  "eof",
  "acl",
  "ttl",
  "os",
]);

export function go(n: Named, o: Options): string {
  let time = false;
  const typeName = (name: string) => (o.exported ? name : name.charAt(0).toLowerCase() + name.slice(1));
  const GO: Words = {
    prim: (a) => {
      if (a.k === "datetime" && !a.local) {
        time = true;
        return "time.Time";
      }
      return a.k === "bool"
        ? "bool"
        : a.k === "int"
          ? "int"
          : a.k === "long"
            ? "int64"
            : a.k === "float"
              ? "float64"
              : "string";
    },
    arr: (t) => `[]${t}`,
    unknown: "any",
    // (A list and "any" can be nil as they are; the rest need a pointer to be.)
    nul: (t, ty) => (loose(ty) || ty.alts[0].k === "arr" ? t : `*${t}`),
    ref: typeName,
  };
  const nameOf = (key: string) =>
    startable(
      wordsOf(key)
        .map((w) => (GO_INITIALS.has(w) ? w.toUpperCase() : cap(w)))
        .join(""),
      "N",
      "Field",
    );
  const out = n.decls.map((d) => {
    const rows = fieldsOf(d, o, nameOf).map((f) => {
      const type = f.optional && !f.nullable ? GO.nul(core(f.ty, GO), f.ty) : full(f.ty, GO);
      const note = loose(f.ty) || f.ty.alts[0].k === "arr" ? mixedNote(f.ty) : "";
      const tag = `json:${q(`${f.key}${f.optional ? ",omitempty" : ""}`)}`;
      // (A tag is written between ` `, unless its key has a ` or a line break in it: then as text in quotes.)
      return [f.name, type, `${/[`\n\r]/.test(f.key) ? q(tag) : `\`${tag}\``}${note ? ` // ${note}` : ""}`];
    });
    const w0 = Math.max(0, ...rows.map((r) => r[0].length)),
      w1 = Math.max(0, ...rows.map((r) => r[1].length));
    return rows.length
      ? `type ${typeName(d.name)} struct {\n${rows.map((r) => `\t${pad(r[0], w0)} ${pad(r[1], w1)} ${r[2]}`).join("\n")}\n}`
      : `type ${typeName(d.name)} struct{}`;
  });
  if (n.alias)
    out.unshift(
      `type ${typeName(n.alias)} ${n.root.null && !loose(n.root) && n.root.alts[0].k !== "arr" ? "*" : ""}${core(n.root, GO)}`,
    );
  return blocks([time ? `import "time"` : "", ...out]);
}
