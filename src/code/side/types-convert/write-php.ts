// The writer for PHP classes.
import { type Named } from "./name-all";
import { type Options } from "./options";
import { type PrimKind, type Ty } from "./shape";
import { blocks, core, fieldsOf, full, q, type Words } from "./write-shared";
import { camel, plainIdent, startable } from "./words";

export function php(n: Named, o: Options): string {
  const when = (a: { k: PrimKind }) => a.k === "date" || a.k === "datetime";
  const PHP: Words = {
    prim: (a) =>
      a.k === "bool"
        ? "bool"
        : a.k === "int" || a.k === "long"
          ? "int"
          : a.k === "float"
            ? "float"
            : when(a)
              ? "\\DateTimeImmutable"
              : "string",
    arr: () => "array",
    union: (p) => p.join("|"),
    unknown: "mixed",
    // ("mixed" has null in it; a union takes |null, one type a question mark.)
    nul: (t, ty) => (!ty.alts.length ? t : ty.alts.length > 1 ? `${t}|null` : `?${t}`),
  };
  /** What's in a list, for the tools that read doc comments (PHP itself only knows "array"). */
  const DOC: Words = { ...PHP, arr: (t) => `list<${t}>`, nul: (t, ty) => (ty.alts.length ? `${t}|null` : "null") };
  const hasList = (ty: Ty) => ty.alts.some((a) => a.k === "arr");
  const nameOf = (key: string) => (plainIdent(key) && key !== "this" ? key : startable(camel(key), "_", "field"));
  const out = n.decls.map((d) => {
    const fs = fieldsOf(d, o, nameOf);
    const sorted = [...fs.filter((f) => !f.optional), ...fs.filter((f) => f.optional)];
    const rows = sorted.flatMap((f) => {
      const type = f.optional && !f.nullable ? PHP.nul(core(f.ty, PHP), f.ty) : full(f.ty, PHP);
      return [
        hasList(f.ty) ? `        /** @var ${full(f.ty, DOC)} */` : null,
        `        public ${o.readonly ? "readonly " : ""}${type} $${f.name}${f.optional ? " = null" : ""},${f.renamed ? ` // ${q(f.key)}` : ""}`,
      ].filter((x): x is string => !!x);
    });
    return rows.length
      ? `final class ${d.name}\n{\n    public function __construct(\n${rows.join("\n")}\n    ) {}\n}`
      : `final class ${d.name}\n{\n}`;
  });
  if (n.alias) out.unshift(`// What was pasted is a ${full(n.root, DOC)}.`);
  return blocks(out);
}
