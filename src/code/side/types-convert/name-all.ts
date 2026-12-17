// Naming: gives every object in a shape a type name, and orders the types so each comes after the ones it uses.
import { sig, type Alt, type Ty } from "./shape";
import { elementName, pascal, plainIdent, singular, startable, wordsOf } from "./words";
import { TAKEN } from "./taken";

export interface Decl {
  name: string;
  obj: Extract<Alt, { k: "obj" }>;
}
export interface Named {
  root: Ty;
  rootName: string;
  /** A name for the whole when the root isn't one object (a list, a union). */ alias: string | null;
  decls: Decl[];
  /** The same, each after the ones it uses. */ deps: Decl[];
}

/** Gives every object a type name: the root's is the one asked for, the others are named from their key (a list's
 *  elements in the singular). Two objects of one name share a type when they're the same shape; otherwise the later
 *  one takes its parent's name in front. */
export function nameAll(root: Ty, asked: string): Named {
  const given = asked.trim();
  const rootName = startable(plainIdent(given) ? given : pascal(given), "T", "Root");
  const pure = root.alts.length === 1 && root.alts[0].k === "obj" && !root.null;
  let alias: string | null = null,
    rootHint = rootName;
  if (!pure) {
    const list = root.alts.length === 1 && root.alts[0].k === "arr";
    const last = wordsOf(rootName).pop() || "";
    // ("Users" for a list: the list is Users and one of them a User. "User" for a list: a User, and the list UserList.)
    if (list && singular(last) !== last) {
      alias = rootName;
      rootHint = elementName(rootName);
    } else if (list) {
      alias = `${rootName}List`;
      rootHint = rootName;
    } else {
      alias = rootName;
      rootHint = `${rootName}Object`;
    }
  }
  const used = new Map<string, string>();
  if (alias) used.set(alias, "(the whole)");
  const decls: Decl[] = [];
  const queue: { ty: Ty; hint: string; parent: string; inList: boolean; isRoot: boolean }[] = [
    { ty: root, hint: rootHint, parent: "", inList: false, isRoot: true },
  ];
  for (let q = 0; q < queue.length; q++) {
    const { ty, hint, parent, inList, isRoot } = queue[q];
    for (const a of ty.alts) {
      if (a.k === "arr")
        queue.push({
          ty: a.of,
          hint: inList || isRoot ? hint : elementName(hint),
          parent,
          inList: true,
          isRoot: false,
        });
      else if (a.k === "obj") {
        const s = sig({ null: false, undef: false, alts: [a] });
        let base = startable(isRoot || /^[A-Z][A-Za-z0-9]*$/.test(hint) ? hint : pascal(hint), "T", "Item");
        if (TAKEN.has(base) && !isRoot) base = parent ? `${parent}${base}` : `${base}Type`;
        let name = base;
        if (used.has(name) && used.get(name) !== s) {
          name = `${parent}${base}`;
          for (let n = 2; used.has(name) && used.get(name) !== s; n++) name = `${parent}${base}${n}`;
        }
        if (!used.has(name)) {
          used.set(name, s);
          decls.push({ name, obj: a });
        }
        a.name = name;
        for (const [key, f] of a.fields)
          queue.push({ ty: f.ty, hint: key, parent: name, inList: false, isRoot: false });
      }
    }
  }
  // Each after the ones it uses (Python and Zod need a name before it's used).
  const deps: Decl[] = [],
    seen = new Set<string>();
  const byName = new Map(decls.map((d) => [d.name, d]));
  const visitTy = (ty: Ty) => {
    for (const a of ty.alts) {
      if (a.k === "arr") visitTy(a.of);
      else if (a.k === "obj") visit(byName.get(a.name)!);
    }
  };
  const visit = (d: Decl) => {
    if (seen.has(d.name)) return;
    seen.add(d.name);
    for (const f of d.obj.fields.values()) visitTy(f.ty);
    deps.push(d);
  };
  visitTy(root);
  return { root, rootName, alias, decls, deps };
}
