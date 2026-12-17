// What VS Code would call each piece of code: the editor's syntax tree (Lezer) read as the stack of TextMate scopes
// VS Code's own grammars give the same text ("source.ts meta.var.expr.ts variable.other.constant.ts"), so a VS Code
// theme's rules (codeTheme-match.ts) colour it as they do there. Each node of the tree adds the scopes its kind gets
// in the grammar, by what it is and where it stands; a leaf's text is coloured by the whole stack above it. Written
// for TypeScript, JavaScript, JSX, Python, CSS, HTML, JSON and Markdown, and checked against VS Code's own tokens
// (tm-12 in the scratchpad); other languages get only what the highlight tags tell (a keyword, a string, a comment).
//
// Lezer and the TextMate grammars don't see code the same way everywhere: where Lezer doesn't tell two things apart
// (a regular expression's parts, a JSDoc tag's words, an f-string's format spec), the nearest scope is used.
import type { NodeType, SyntaxNode, Tree } from "@lezer/common";
import type { EditorState } from "@codemirror/state";
import { language, languageDataProp } from "@codemirror/language";
import { getStyleTags, tags as t, type Tag } from "@lezer/highlight";

export type Family = "js" | "py" | "css" | "html" | "json" | "md" | "other";
/** A language as the grammar names it: its family, the ending its scopes get ("ts", "tsx", "python"…), and its
 *  outermost scope. */
export interface Lang {
  fam: Family;
  suf: string;
  root: string;
  id?: string;
}
export const LANGS: Record<string, Lang> = {
  ts: { fam: "js", suf: "ts", root: "source.ts", id: "typescript" },
  tsx: { fam: "js", suf: "tsx", root: "source.tsx", id: "typescriptreact" },
  js: { fam: "js", suf: "js", root: "source.js", id: "javascript" },
  jsx: { fam: "js", suf: "js.jsx", root: "source.js.jsx", id: "javascriptreact" },
  py: { fam: "py", suf: "python", root: "source.python", id: "python" },
  css: { fam: "css", suf: "css", root: "source.css", id: "css" },
  html: { fam: "html", suf: "html", root: "text.html.basic", id: "html" },
  json: { fam: "json", suf: "json", root: "source.json", id: "json" },
  md: { fam: "md", suf: "markdown", root: "text.html.markdown", id: "markdown" },
};

/** Text of a stretch of the document. */
export type Read = (from: number, to: number) => string;
/** Says what a piece of text is: its scopes (one string, outermost first), and for a bracket how deep it is (-1 for
 *  anything else, -2 for a bracket without a partner). */
export type Emit = (from: number, to: number, stack: string, bracket: number) => void;

interface Ctx {
  read: Read;
  parts: [number, number, string[]][];
}
type Rule = (n: SyntaxNode, x: Ctx) => string[];
const NONE: string[] = [];
const txt = (n: SyntaxNode, x: Ctx) => x.read(n.from, n.to);
const pname = (n: SyntaxNode) => n.parent?.name || "";
const has = (n: SyntaxNode, name: string) => {
  for (let c = n.firstChild; c; c = c.nextSibling) if (c.name === name) return true;
  return false;
};
const before = (n: SyntaxNode, name: string) => {
  for (let c = n.prevSibling; c; c = c.prevSibling) if (c.name === name) return true;
  return false;
};
const caps = (s: string) => /^[A-Z][A-Z0-9_$]*$/.test(s) && /[A-Z]/.test(s);
/** Marks a piece of a leaf (the quotes of a string, the slashes of a comment) with scopes of its own. */
const part = (x: Ctx, from: number, to: number, ...s: string[]) => {
  if (to > from) x.parts.push([from, to, s]);
};
const quotes = (n: SyntaxNode, x: Ctx, q = 1, pre = "punctuation.definition.string") => {
  part(x, n.from, n.from + q, `${pre}.begin`);
  part(x, n.to - q, n.to, `${pre}.end`);
};
const escapes = (
  n: SyntaxNode,
  x: Ctx,
  re = /\\(?:u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g,
  scope = "constant.character.escape",
) => {
  const s = txt(n, x);
  re.lastIndex = 0;
  for (let m; (m = re.exec(s));) part(x, n.from + m.index, n.from + m.index + m[0].length, scope);
};

// ---- TypeScript, JavaScript and JSX ----
const JS_KW: Record<string, string> = {
  import: "keyword.control.import",
  export: "keyword.control.export",
  from: "keyword.control.from",
  if: "keyword.control.conditional",
  else: "keyword.control.conditional",
  for: "keyword.control.loop",
  while: "keyword.control.loop",
  do: "keyword.control.loop",
  break: "keyword.control.loop",
  continue: "keyword.control.loop",
  return: "keyword.control.flow",
  throw: "keyword.control.trycatch",
  yield: "keyword.control.flow",
  await: "keyword.control.flow",
  switch: "keyword.control.switch",
  case: "keyword.control.switch",
  try: "keyword.control.trycatch",
  catch: "keyword.control.trycatch",
  finally: "keyword.control.trycatch",
  with: "keyword.control.with",
  debugger: "keyword.other.debugger",
  satisfies: "keyword.control.satisfies",
  const: "storage.type",
  let: "storage.type",
  var: "storage.type",
  function: "storage.type.function",
  class: "storage.type.class",
  interface: "storage.type.interface",
  type: "storage.type.type",
  enum: "storage.type.enum",
  namespace: "storage.type.namespace",
  module: "storage.type.namespace",
  get: "storage.type.property",
  set: "storage.type.property",
  async: "storage.modifier.async",
  static: "storage.modifier",
  abstract: "storage.modifier",
  readonly: "storage.modifier",
  declare: "storage.modifier",
  public: "storage.modifier",
  private: "storage.modifier",
  protected: "storage.modifier",
  override: "storage.modifier",
  accessor: "storage.modifier",
  extends: "storage.modifier",
  implements: "storage.modifier",
  global: "storage.modifier",
  new: "keyword.operator.new",
  typeof: "keyword.operator.expression.typeof",
  instanceof: "keyword.operator.expression.instanceof",
  in: "keyword.operator.expression.in",
  of: "keyword.operator.expression.of",
  void: "keyword.operator.expression.void",
  delete: "keyword.operator.expression.delete",
  keyof: "keyword.operator.expression.keyof",
  infer: "keyword.operator.expression.infer",
  is: "keyword.operator.expression.is",
  unique: "keyword.operator.expression.unique",
  asserts: "keyword.operator.type.asserts",
  true: "constant.language.boolean.true",
  false: "constant.language.boolean.false",
  null: "constant.language.null",
  this: "variable.language.this",
  super: "variable.language.super",
};
const TS_PRIMITIVE = new Set([
  "string",
  "number",
  "boolean",
  "any",
  "unknown",
  "never",
  "void",
  "bigint",
  "symbol",
  "undefined",
  "null",
]);
/** Where a declared name's declaration says const or let. */
function declKind(n: SyntaxNode, x: Ctx): "const" | "let" | "param" | "" {
  for (let p: SyntaxNode | null = n.parent; p; p = p.parent) {
    if (p.name === "ParamList" || p.name === "ArrowFunction") return "param";
    if (p.name === "VariableDeclaration" || p.name === "ForOfSpec" || p.name === "ForInSpec") {
      for (let c = p.firstChild; c; c = c.nextSibling)
        if (c.name === "const" || c.name === "let" || c.name === "var") return c.name === "const" ? "const" : "let";
      return "let";
    }
    if (/Statement$|^Block$|^Script$|Expression$/.test(p.name) && p.name !== "ForStatement") return "";
  }
  return "";
}
/** What follows a definition's `=`: a function makes it a function's name. */
const isFnValue = (n: SyntaxNode) => {
  let c = n.nextSibling;
  while (c && (c.name === "TypeAnnotation" || c.name === "Equals")) c = c.nextSibling;
  return (
    !!c &&
    (c.name === "ArrowFunction" || c.name === "FunctionExpression") &&
    !!n.nextSibling &&
    (n.nextSibling.name === "Equals" || n.nextSibling.name === "TypeAnnotation")
  );
};
const isCallee = (n: SyntaxNode) => {
  const p = n.parent;
  if (!p || (p.name !== "CallExpression" && p.name !== "NewExpression")) return false;
  let c = p.firstChild;
  if (c && c.name === "new") c = c.nextSibling;
  return !!c && c.from === n.from && c.name === n.name;
};
/** Whether a node stands in a type (where `null` and `void` are types). */
const inType = (n: SyntaxNode) => /Type$|^TypeAnnotation$|^TypeArgList$|^TypeParamList$/.test(n.parent?.name || "");
const jsWords = (s: string) => JS_KW[s];

const js: Rule = (n, x) => {
  const p = pname(n),
    name = n.name;
  const out: string[] = [];
  // What a parent gives the children it holds.
  if (p === "Interpolation" && name !== "InterpolationStart" && name !== "InterpolationEnd")
    out.push("meta.embedded.line");
  if (p === "FunctionSignature" && before(n, "Arrow")) out.push("meta.type.function.return");
  if (
    (p === "JSXElement" || p === "JSXFragment") &&
    !/^JSX(Open|Close|SelfClosing)Tag$|^JSX(Fragment)?(Start|End|StartClose)Tag$/.test(name)
  )
    out.push("meta.jsx.children");
  if (isCallee(n) && (name === "MemberExpression" || name === "VariableName" || name === "InstantiationExpression"))
    out.push("meta.function-call");
  switch (name) {
    case "ImportDeclaration":
      return [...out, "meta.import"];
    case "ExportDeclaration":
      return [
        ...out,
        has(n, "default") ? "meta.export.default" : has(n, "ExportGroup") || has(n, "Star") ? "meta.export" : "",
      ].filter(Boolean);
    case "ImportGroup":
    case "ExportGroup":
    case "Block":
      return [...out, "meta.block"];
    case "VariableDeclaration":
      return [...out, "meta.var.expr"];
    case "ClassDeclaration":
    case "ClassExpression":
      return [...out, "meta.class"];
    case "MethodDeclaration":
    case "MethodType":
      return [...out, "meta.method.declaration"];
    case "PropertyDeclaration":
    case "PropertyType":
      return [...out, "meta.field.declaration"];
    case "IndexSignature":
      return [...out, "meta.indexer.declaration"];
    case "FunctionDeclaration":
      return [
        ...out,
        p === "ExportDeclaration" && has(n.parent!, "default") ? "meta.function.expression" : "meta.function",
      ];
    case "FunctionExpression":
      return [...out, "meta.function.expression"];
    case "ArrowFunction":
      return [...out, "meta.arrow"];
    case "ParamList":
      return [...out, "meta.parameters"];
    case "ObjectExpression":
      return [...out, "meta.objectliteral"];
    case "Property":
      return [...out, has(n, "ParamList") ? "meta.method.declaration" : "meta.object.member"];
    case "ArrayExpression":
      return [...out, "meta.array.literal"];
    case "ObjectPattern":
      return [
        ...out,
        declKind(n, x) === "param" ? "meta.parameter.object-binding-pattern" : "meta.object-binding-pattern-variable",
      ];
    case "ArrayPattern":
      return [
        ...out,
        declKind(n, x) === "param" ? "meta.paramter.array-binding-pattern" : "meta.array-binding-pattern-variable",
      ];
    case "NewExpression":
      return [...out, "new.expr"];
    case "TemplateString":
      return [...out, "string.template"];
    case "Interpolation":
      return [...out, "meta.template.expression"];
    case "InterpolationStart":
      return [...out, "punctuation.definition.template-expression.begin"];
    case "InterpolationEnd":
      return [...out, "punctuation.definition.template-expression.end"];
    case "TypeAnnotation":
      return [
        ...out,
        /^(FunctionDeclaration|MethodDeclaration|MethodType|FunctionExpression)$/.test(p)
          ? "meta.return.type"
          : p === "ArrowFunction"
            ? "meta.return.type.arrow"
            : "meta.type.annotation",
      ];
    case "TypeParamList":
    case "TypeArgList":
      return [...out, "meta.type.parameters"];
    case "InterfaceDeclaration":
      return [...out, "meta.interface"];
    case "ObjectType":
      return p === "InterfaceDeclaration" ? out : [...out, "meta.object.type"];
    case "TypeAliasDeclaration":
      return [...out, "meta.type.declaration"];
    case "EnumDeclaration":
      return [...out, "meta.enum.declaration"];
    case "NamespaceDeclaration":
    case "AmbientDeclaration":
      return [
        ...out,
        has(n, "namespace") || has(n, "module") || p !== "Script" ? "meta.namespace.declaration" : "",
      ].filter(Boolean);
    case "Decorator":
      return [...out, "meta.decorator"];
    case "TupleType":
    case "ArrayType":
      return [...out, "meta.type.tuple"];
    case "FunctionSignature":
      return [...out, "meta.type.function"];
    case "PrefixCast":
      return [...out, "cast.expr"];
    case "SwitchStatement":
      return [...out, "switch-statement.expr"];
    case "SwitchBody":
      return [...out, "switch-block.expr"];
    case "CaseLabel":
    case "DefaultLabel":
      return [...out, "case-clause.expr"];
    case "JSXElement":
    case "JSXFragment":
      return [...out, "meta.tag"];
    case "JSXAttribute":
    case "JSXSpreadAttribute":
      return [...out, "meta.tag.attributes"];
    case "JSXEscape":
      return [...out, "meta.embedded.expression"];
    case "JSXAttributeValue":
      quotes(n, x);
      return [...out, txt(n, x).startsWith("'") ? "string.quoted.single" : "string.quoted.double"];
    case "JSXStartTag":
    case "JSXStartCloseTag":
    case "JSXSelfCloseStartTag":
      return [...out, "punctuation.definition.tag.begin"];
    case "JSXEndTag":
    case "JSXSelfCloseEndTag":
      return [...out, "punctuation.definition.tag.end"];
    case "JSXText": {
      const s = txt(n, x),
        re = /&(#?\w+);/g;
      for (let m; (m = re.exec(s));) {
        const a = n.from + m.index,
          b = a + m[0].length;
        part(x, a, a + 1, "constant.character.entity", "punctuation.definition.entity");
        part(x, a + 1, b - 1, "constant.character.entity");
        part(x, b - 1, b, "constant.character.entity", "punctuation.definition.entity");
      }
      return out;
    }
    case "JSXBuiltin":
      return out;
    case "JSXIdentifier":
    case "JSXLowerIdentifier":
    case "JSXNamespacedName":
    case "JSXMemberExpression": {
      if (p === "JSXAttribute") return [...out, "entity.other.attribute-name"];
      if (p === "JSXMemberExpression" || p === "JSXNamespacedName") return out;
      const s = txt(n, x);
      return /^[a-z]/.test(s) && !s.includes(".")
        ? [...out, "entity.name.tag"]
        : [...out, "entity.name.tag", "support.class.component"];
    }
    case "LineComment":
      part(x, n.from, n.from + 2, "punctuation.definition.comment");
      return [...out, "comment.line.double-slash"];
    case "BlockComment": {
      const doc = txt(n, x).startsWith("/**") && n.to - n.from > 4;
      part(x, n.from, n.from + (doc ? 3 : 2), "punctuation.definition.comment");
      part(x, n.to - 2, n.to, "punctuation.definition.comment");
      if (doc) {
        const s = txt(n, x),
          re = /@(\w+)(?:\s+(\{[^}]*\})?\s*([\w$.[\]]+))?/g;
        for (let m; (m = re.exec(s));) {
          const at = n.from + m.index;
          part(x, at, at + 1, "storage.type.class.jsdoc", "punctuation.definition.block.tag.jsdoc");
          part(x, at + 1, at + 1 + m[1].length, "storage.type.class.jsdoc");
          if (m[3] && /^(param|arg|argument|prop|property|template|typedef|callback)$/.test(m[1])) {
            const v = at + m[0].length - m[3].length;
            part(x, v, v + m[3].length, "variable.other.jsdoc");
          }
        }
      }
      return [...out, doc ? "comment.block.documentation" : "comment.block"];
    }
    case "String":
      quotes(n, x);
      return [...out, txt(n, x).startsWith("'") ? "string.quoted.single" : "string.quoted.double"];
    case "Escape":
      return [...out, "constant.character.escape"];
    case "Number": {
      const s = txt(n, x);
      if (s.endsWith("n")) part(x, n.to - 1, n.to, "storage.type.numeric.bigint");
      return [
        ...out,
        /^0[xX]/.test(s)
          ? "constant.numeric.hex"
          : /^0[bB]/.test(s)
            ? "constant.numeric.binary"
            : /^0[oO]/.test(s)
              ? "constant.numeric.octal"
              : "constant.numeric.decimal",
      ];
    }
    case "RegExp":
      regexpParts(n, x);
      return [...out, "string.regexp"];
    case "BooleanLiteral":
      return [
        ...out,
        p === "LiteralType"
          ? "support.type.builtin"
          : txt(n, x) === "true"
            ? "constant.language.boolean.true"
            : "constant.language.boolean.false",
      ];
    case "null":
      return [...out, inType(n) ? "support.type.builtin" : "constant.language.null"];
    case "void":
      if (inType(n)) return [...out, "support.type.primitive"];
      break;
    case "this":
      return [...out, "variable.language.this"];
    case "super":
      return [...out, "variable.language.super"];
    case "Label":
      return [...out, "entity.name.label"];
    case "ArithOp": {
      const s = txt(n, x);
      return [
        ...out,
        s === "++"
          ? "keyword.operator.increment"
          : s === "--"
            ? "keyword.operator.decrement"
            : "keyword.operator.arithmetic",
      ];
    }
    case "LogicOp": {
      const s = txt(n, x);
      if (p === "UnionType" || p === "IntersectionType") return [...out, "keyword.operator.type"];
      if (p === "ConditionalExpression" || p === "ConditionalType") return [...out, "keyword.operator.ternary"];
      return [...out, "keyword.operator.logical"];
    }
    case "BitOp":
      return [...out, /^(<<|>>>?)$/.test(txt(n, x)) ? "keyword.operator.bitwise.shift" : "keyword.operator.bitwise"];
    case "CompareOp":
      return [...out, /^[=!]=/.test(txt(n, x)) ? "keyword.operator.comparison" : "keyword.operator.relational"];
    case "Equals":
      return [...out, "keyword.operator.assignment"];
    case "UpdateOp":
      return [
        ...out,
        /^(&&|\|\||\?\?)=$/.test(txt(n, x)) ? "keyword.operator.logical" : "keyword.operator.assignment.compound",
      ];
    case "Arrow":
      return [...out, "storage.type.function.arrow"];
    case "Spread":
      return [...out, /ParamList|Pattern/.test(p) ? "keyword.operator.rest" : "keyword.operator.spread"];
    case "Optional":
      return [...out, "keyword.operator.optional"];
    case "?.":
      return [...out, "punctuation.accessor.optional"];
    case "Star":
      return [
        ...out,
        p === "ImportDeclaration" || p === "ExportDeclaration"
          ? "constant.language.import-export-all"
          : "keyword.generator.asterisk",
      ];
    case "@":
      return [...out, "punctuation.decorator"];
    case "Privacy":
    case "abstract":
      return [...out, "storage.modifier"];
    case ";":
      return [...out, "punctuation.terminator.statement"];
    case ",":
      return [...out, p === "ParamList" ? "punctuation.separator.parameter" : "punctuation.separator.comma"];
    case ".":
      return p === "JSXMemberExpression" ? out : [...out, "punctuation.accessor"];
    case ":":
      if (p === "Property") return [...out, "meta.object-literal.key", "punctuation.separator.key-value"];
      return [
        ...out,
        p === "TypeAnnotation"
          ? "keyword.operator.type.annotation"
          : p === "Property"
            ? "punctuation.separator.key-value"
            : p === "ConditionalExpression"
              ? "keyword.operator.ternary"
              : "punctuation.separator",
      ];
    case "(":
    case ")":
      return [
        ...out,
        p === "ParamList" ? `punctuation.definition.parameters.${name === "(" ? "begin" : "end"}` : "meta.brace.round",
      ];
    case "[":
    case "]":
      return [...out, "meta.brace.square"];
    case "{":
    case "}":
      return [
        ...out,
        p === "JSXEscape"
          ? `punctuation.section.embedded.${name === "{" ? "begin" : "end"}`
          : "punctuation.definition.block",
      ];
    case "<":
    case ">":
      return [
        ...out,
        p === "PrefixCast"
          ? "meta.brace.angle"
          : /TypeParamList|TypeArgList/.test(p)
            ? `punctuation.definition.typeparameters.${name === "<" ? "begin" : "end"}`
            : "keyword.operator.relational",
      ];
    case "TypeDefinition":
      return [
        ...out,
        p === "TypeAliasDeclaration"
          ? "entity.name.type.alias"
          : p === "InterfaceDeclaration"
            ? "entity.name.type.interface"
            : p === "EnumDeclaration"
              ? "entity.name.type.enum"
              : "entity.name.type",
      ];
    case "TypeName": {
      const s = txt(n, x);
      if (TS_PRIMITIVE.has(s)) return [...out, "support.type.primitive"];
      if (s === "object") return [...out, "support.type.builtin"];
      if (n.nextSibling?.name === ".") return [...out, "entity.name.type.module"];
      const inherit =
        p === "ClassDeclaration" ||
        p === "ClassExpression" ||
        (p === "ParameterizedType" && /^(InterfaceDeclaration|ClassDeclaration)$/.test(n.parent?.parent?.name || ""));
      return [...out, inherit ? "entity.other.inherited-class" : "entity.name.type"];
    }
    case "VariableDefinition": {
      if (p === "ImportDeclaration" || p === "ImportGroup") return [...out, "variable.other.readwrite.alias"];
      if (p === "FunctionDeclaration" || p === "FunctionExpression")
        return [...out, "meta.definition.function", "entity.name.function"];
      if (p === "ClassDeclaration" || p === "ClassExpression") return [...out, "entity.name.type.class"];
      if (p === "NamespaceDeclaration") return [...out, "entity.name.type.module"];
      if (p === "CatchClause") return [...out, "variable.other.readwrite"];
      const k = declKind(n, x);
      if (k === "param") {
        const ty =
          n.nextSibling?.name === "TypeAnnotation"
            ? n.nextSibling
            : n.nextSibling?.name === "Optional" && n.nextSibling.nextSibling?.name === "TypeAnnotation"
              ? n.nextSibling.nextSibling
              : null;
        return [...out, ty && has(ty, "FunctionSignature") ? "entity.name.function" : "variable.parameter"];
      }
      const kind = k === "const" ? "variable.other.constant" : "variable.other.readwrite";
      return isFnValue(n)
        ? [...out, "meta.definition.variable", kind, "entity.name.function"]
        : [...out, "meta.definition.variable", kind];
    }
    case "VariableName": {
      const s = txt(n, x);
      if (s === "undefined") return [...out, "constant.language.undefined"];
      if (s === "NaN") return [...out, "constant.language.nan"];
      if (s === "Infinity") return [...out, "constant.language.infinity"];
      if (p === "ExportGroup")
        return [
          ...out,
          s === "default"
            ? "keyword.control.default"
            : n.nextSibling?.name === "as"
              ? "variable.other.readwrite"
              : "variable.other.readwrite.alias",
        ];
      if (isCallee(n) || (p === "InstantiationExpression" && isCallee(n.parent!)))
        return [...out, s === "Promise" ? "support.class.promise" : "entity.name.function"];
      if ((p === "TaggedTemplateExpression" && n.parent!.firstChild === n) || p === "TaggedTemplateExpression")
        return [...out, "entity.name.function.tagged-template"];
      if (p === "ClassDeclaration" || p === "ClassExpression") return [...out, "entity.other.inherited-class"];
      if (n.prevSibling?.name === "instanceof") return [...out, "entity.name.type"];
      if (p === "MemberExpression" && n.parent!.firstChild?.from === n.from)
        return [...out, caps(s) ? "variable.other.constant.object" : "variable.other.object"];
      return [...out, caps(s) ? "variable.other.constant" : "variable.other.readwrite"];
    }
    case "PropertyName": {
      const s = txt(n, x);
      if (p === "EnumBody") return [...out, "variable.other.enummember"];
      if (p === "PatternProperty") return [...out, "variable.object.property"];
      if (p === "MemberExpression") {
        const me = n.parent!;
        if (isCallee(me) || (me.parent?.name === "InstantiationExpression" && isCallee(me.parent)))
          return [...out, "entity.name.function"];
        if (
          me.parent?.name === "MemberExpression" &&
          me.parent.firstChild?.from === me.from &&
          me.parent.firstChild.to === me.to
        )
          return [...out, "variable.other.object.property"];
        if (caps(s)) return [...out, "variable.other.constant.property"];
        if (s === "length") return [...out, "support.variable.property"];
        return [...out, "variable.other.property"];
      }
      return [...out, "variable.other.property"];
    }
    case "PropertyDefinition": {
      if (p === "MethodDeclaration")
        return [
          ...out,
          txt(n, x) === "constructor" ? "storage.type" : "meta.definition.method",
          ...(txt(n, x) === "constructor" ? [] : ["entity.name.function"]),
        ];
      if (p === "MethodType") return [...out, "meta.definition.method", "entity.name.function"];
      if (p === "IndexSignature") return [...out, "variable.parameter"];
      if (p === "Property") {
        if (has(n.parent!, "ParamList")) return [...out, "meta.definition.method", "entity.name.function"];
        if (!has(n.parent!, ":")) return [...out, "variable.other.readwrite"];
        const v = n.parent!.lastChild;
        return [
          ...out,
          "meta.object-literal.key",
          ...(v && (v.name === "ArrowFunction" || v.name === "FunctionExpression") ? ["entity.name.function"] : []),
        ];
      }
      return [...out, "meta.definition.property", "variable.object.property"];
    }
    case "PrivatePropertyDefinition":
      return [...out, "meta.definition.property", "variable.object.property"];
    case "PrivatePropertyName":
      return [...out, "variable.other.property"];
  }
  // Keywords, which Lezer names after their own text.
  if (/^[a-z]+$/.test(name)) {
    const s = name;
    if (s === "as") return [...out, "keyword.control.as"];
    if (s === "default")
      return [...out, p === "ExportDeclaration" ? "keyword.control.default" : "keyword.control.switch"];
    if (s === "type" && (p === "ImportDeclaration" || p === "ExportDeclaration" || p === "ImportGroup"))
      return [...out, "keyword.control.type"];
    if (s === "extends" && p === "ConditionalType") return [...out, "storage.modifier"];
    const k = jsWords(s);
    if (k) return [...out, k];
  }
  return out;
};
/** A regular expression's parts, as the grammar has them: its slashes and flags, character classes, sets, groups,
 *  anchors and quantifiers. */
function regexpParts(n: SyntaxNode, x: Ctx) {
  const s = txt(n, x),
    end = s.lastIndexOf("/");
  part(x, n.from, n.from + 1, "punctuation.definition.string.begin");
  part(x, n.from + end, n.from + end + 1, "punctuation.definition.string.end");
  part(x, n.from + end + 1, n.to, "keyword.other");
  let inSet = -1;
  for (let i = 1; i < end; i++) {
    const c = s[i],
      at = n.from + i;
    if (c === "\\") {
      const e = s[i + 1] || "";
      part(
        x,
        at,
        at + 2,
        inSet >= 0 ? "constant.other.character-class.set.regexp" : "",
        /[dDwWsSbB]/.test(e)
          ? "constant.other.character-class.regexp"
          : /\d/.test(e)
            ? "keyword.other.back-reference.regexp"
            : "constant.character.escape.backslash.regexp",
      );
      i++;
      continue;
    }
    if (inSet >= 0) {
      if (c === "]") {
        part(
          x,
          inSet,
          inSet + 1,
          "constant.other.character-class.set.regexp",
          "punctuation.definition.character-class.regexp",
        );
        part(
          x,
          at,
          at + 1,
          "constant.other.character-class.set.regexp",
          "punctuation.definition.character-class.regexp",
        );
        fillSet(x, inSet + 1, at);
        inSet = -1;
      }
      continue;
    }
    if (c === "[") {
      inSet = at;
      continue;
    }
    if (c === "^" || c === "$") part(x, at, at + 1, "keyword.control.anchor.regexp");
    else if (c === "|") part(x, at, at + 1, "keyword.operator.or.regexp");
    else if (c === "(" || c === ")") {
      const look = c === "(" && s[i + 1] === "?" ? (s[i + 2] === ":" ? 3 : /[=!<]/.test(s[i + 2]) ? 3 : 1) : 1;
      part(x, at, at + look, "meta.group.regexp", "punctuation.definition.group.regexp");
      i += look - 1;
    } else if (/[*+?]/.test(c)) part(x, at, at + (s[i + 1] === "?" ? 2 : 1), "keyword.operator.quantifier.regexp");
    else if (c === "{") {
      const m = /^\{\d+(,\d*)?\}\??/.exec(s.slice(i));
      if (m) {
        part(x, at, at + m[0].length, "keyword.operator.quantifier.regexp");
        i += m[0].length - 1;
      }
    } else if (c === ".") part(x, at, at + 1, "constant.other.character-class.regexp");
  }
}
function fillSet(x: Ctx, from: number, to: number) {
  // (A set's inside: the parts already marked inside it stay; the rest is the set.)
  const marked = x.parts.filter((p) => p[0] >= from && p[1] <= to).sort((a, b) => a[0] - b[0]);
  let pos = from;
  const plain = (a: number, b: number) => {
    // (A range in a set, "a-z", has a scope of its own.)
    const s = x.read(a, b),
      re = /[^\\]-[^\]\\]/g;
    let at = a;
    for (let m; (m = re.exec(s));) {
      part(x, at, a + m.index, "constant.other.character-class.set.regexp");
      part(
        x,
        a + m.index,
        a + m.index + 3,
        "constant.other.character-class.set.regexp",
        "constant.other.character-class.range.regexp",
      );
      at = a + m.index + 3;
    }
    part(x, at, b, "constant.other.character-class.set.regexp");
  };
  for (const m of marked) {
    plain(pos, m[0]);
    pos = m[1];
  }
  plain(pos, to);
}

// ---- Python ----
const PY_FLOW = new Set([
  "if",
  "elif",
  "else",
  "for",
  "while",
  "break",
  "continue",
  "return",
  "pass",
  "raise",
  "try",
  "except",
  "finally",
  "with",
  "assert",
  "del",
  "yield",
  "await",
  "match",
  "case",
]);
const PY_BUILTIN_FN = new Set(
  "abs aiter all anext any ascii bin breakpoint callable chr compile delattr dir divmod enumerate eval exec filter format getattr globals hasattr hash help hex id input isinstance issubclass iter len locals map max min next oct open ord pow print range repr reversed round setattr sorted sum vars zip __import__".split(
    " ",
  ),
);
const PY_BUILTIN_TYPE = new Set(
  "bool bytearray bytes classmethod complex dict float frozenset int list memoryview object property range set slice staticmethod str super tuple type"
    .split(" ")
    .filter((w) => w !== "range"),
);
const pyExc = (s: string) =>
  /^(BaseException|Exception|[A-Z]\w*(Error|Exception|Warning)|StopIteration|StopAsyncIteration|KeyboardInterrupt|SystemExit|GeneratorExit)$/.test(
    s,
  );
const py: Rule = (n, x) => {
  const p = pname(n),
    name = n.name,
    out: string[] = [];
  const gp = n.parent?.parent?.name || "";
  if (p === "ArgList" && gp === "CallExpression" && name !== "(" && name !== ")")
    out.push("meta.function-call.arguments");
  if (p === "ArgList" && gp === "Decorator" && name !== "(" && name !== ")") out.push("meta.function-call.arguments");
  if (p === "MemberExpression" && (name === "." || name === "PropertyName")) out.push("meta.member.access");
  // (A class's or a function's scope covers its first line, not its body.)
  if ((p === "ClassDefinition" || p === "FunctionDefinition") && name !== "Body")
    out.push(p === "ClassDefinition" ? "meta.class" : "meta.function");
  switch (name) {
    case "FunctionDefinition":
    case "ClassDefinition":
      return out;
    case "LambdaExpression":
      return [...out, "meta.lambda-function"];
    case "ParamList":
      return [...out, p === "LambdaExpression" ? "meta.function.lambda.parameters" : "meta.function.parameters"];
    case "ArgList":
      return [
        ...out,
        p === "ClassDefinition" ? "meta.class.inheritance" : p === "CallExpression" ? "meta.function-call" : "",
      ].filter(Boolean);
    case "Decorator":
      return [...out, "meta.function.decorator"];
    case "At":
      return [...out, "entity.name.function.decorator", "punctuation.definition.decorator"];
    case "FormatString": {
      const s = txt(n, x),
        pre = /^[a-zA-Z]*/.exec(s)![0],
        q = s.slice(pre.length, pre.length + 3) === s[pre.length].repeat(3) ? 3 : 1;
      const str = ["string.interpolated", q === 3 ? "string.quoted.multi" : "string.quoted.single"];
      part(x, n.from, n.from + pre.length, ...str, "storage.type.string");
      part(x, n.from + pre.length, n.from + pre.length + q, ...str, "punctuation.definition.string.begin");
      part(x, n.to - q, n.to, ...str, "punctuation.definition.string.end");
      part(x, n.from + pre.length + q, n.to - q, ...str);
      return [...out, "meta.fstring"];
    }
    case "FormatReplacement":
      return out;
    case "{":
    case "}":
      return [
        ...out,
        p === "FormatReplacement"
          ? "constant.character.format.placeholder.other"
          : `punctuation.definition.dict.${name === "{" ? "begin" : "end"}`,
      ];
    case "Comment":
      part(x, n.from, n.from + 1, "punctuation.definition.comment");
      return [...out, "comment.line.number-sign"];
    case "Escape":
      return [...out, "constant.character.escape"];
    case "Number": {
      const s = txt(n, x);
      if (/^0[xXoObB]/.test(s)) {
        part(x, n.from, n.from + 2, "storage.type.number");
        return [
          ...out,
          /^0[xX]/.test(s)
            ? "constant.numeric.hex"
            : /^0[oO]/.test(s)
              ? "constant.numeric.oct"
              : "constant.numeric.bin",
        ];
      }
      if (/[jJ]$/.test(s)) {
        part(x, n.to - 1, n.to, "storage.type.imaginary.number");
        return [...out, "constant.numeric.dec"];
      }
      return [...out, /[.eE]/.test(s) ? "constant.numeric.float" : "constant.numeric.dec"];
    }
    case "String": {
      const s = txt(n, x),
        pre = /^[a-zA-Z]*/.exec(s)![0],
        q = s.slice(pre.length, pre.length + 3) === s[pre.length].repeat(3) ? 3 : 1;
      part(x, n.from, n.from + pre.length, "storage.type.string");
      part(x, n.from + pre.length, n.from + pre.length + q, "punctuation.definition.string.begin");
      part(x, n.to - q, n.to, "punctuation.definition.string.end");
      const raw = /r/i.test(pre),
        bin = /b/i.test(pre);
      const doc = q === 3 && p === "ExpressionStatement";
      return [
        ...out,
        doc
          ? "string.quoted.docstring.multi"
          : raw
            ? q === 3
              ? "string.quoted.raw.multi"
              : "string.regexp.quoted.single"
            : bin
              ? q === 3
                ? "string.quoted.binary.multi"
                : "string.quoted.binary.single"
              : q === 3
                ? "string.quoted.multi"
                : "string.quoted.single",
      ];
    }
    case "Boolean":
    case "None":
    case "Ellipsis":
      return [...out, "constant.language"];
    case "ArithOp":
      return [
        ...out,
        (txt(n, x) === "*" || txt(n, x) === "**") && (p === "ParamList" || p === "ArgList")
          ? p === "ParamList"
            ? "keyword.operator.unpacking.parameter"
            : "keyword.operator.unpacking.arguments"
          : "keyword.operator.arithmetic",
      ];
    case "*":
    case "**":
      return [
        ...out,
        p === "ParamList"
          ? "keyword.operator.unpacking.parameter"
          : p === "ArgList"
            ? "keyword.operator.unpacking.arguments"
            : "keyword.operator.arithmetic",
      ];
    case "CompareOp":
      return [...out, "keyword.operator.comparison"];
    case "BitOp":
      return [...out, "keyword.operator.bitwise"];
    case "AssignOp":
      return [...out, p === "ParamList" ? "keyword.operator" : "keyword.operator.assignment"];
    case "UpdateOp":
      return [...out, "keyword.operator.assignment.augmented"];
    case "and":
    case "or":
    case "not":
    case "is":
      return [...out, "keyword.operator.logical"];
    case "in":
      return [
        ...out,
        p === "ForStatement" || /Comprehension/.test(p) ? "keyword.control.flow" : "keyword.operator.logical",
      ];
    case "import":
      return [...out, "keyword.control.import"];
    case "from":
      return [...out, p === "ImportStatement" ? "keyword.control.import" : "keyword.control.flow"];
    case "as":
      return [...out, p === "ImportStatement" ? "keyword.control.import" : "keyword.control.flow"];
    case "def":
      return [...out, "storage.type.function"];
    case "class":
      return [...out, "storage.type.class"];
    case "lambda":
      return [...out, "storage.type.function.lambda"];
    case "async":
      return [...out, "storage.type.function.async"];
    case "global":
    case "nonlocal":
      return [...out, "storage.modifier.declaration"];
    case "(":
    case ")": {
      const be = name === "(" ? "begin" : "end";
      if (p === "ArgList")
        return [
          ...out,
          gp === "ClassDefinition"
            ? `punctuation.definition.inheritance.${be}`
            : `punctuation.definition.arguments.${be}`,
        ];
      if (p === "ParamList") return [...out, `punctuation.definition.parameters.${be}`];
      return [...out, `punctuation.parenthesis.${be}`];
    }
    case ":":
      return [
        ...out,
        p === "TypeDef" && gp === "ParamList"
          ? "punctuation.separator.annotation"
          : p === "FormatSpec"
            ? "storage.type.format"
            : "punctuation.separator.colon",
      ];
    case "FormatConversion":
      return [...out, "storage.type.format"];
    case "FormatSpec":
      return [...out, "storage.type.format"];
    case "->":
      return [...out, "punctuation.separator.annotation.result"];
    case "TypeDef":
      if (txt(n, x).startsWith("->")) part(x, n.from, n.from + 2, "punctuation.separator.annotation.result");
      return out;
    case ",":
      return [
        ...out,
        p === "ParamList"
          ? "punctuation.separator.parameters"
          : p === "ArgList"
            ? gp === "ClassDefinition"
              ? "punctuation.separator.inheritance"
              : "punctuation.separator.arguments"
            : "punctuation.separator.element",
      ];
    case ".":
      return [...out, "punctuation.separator.period"];
    case "VariableName": {
      const s = txt(n, x);
      if (s === "self" || s === "cls")
        return p === "ParamList"
          ? [...out, "variable.parameter.function.language", "variable.parameter.function.language.special.self"]
          : [...out, "variable.language.special.self"];
      if (p === "ParamList") return [...out, "variable.parameter.function.language"];
      if (p === "FunctionDefinition")
        return [...out, /^__\w+__$/.test(s) ? "support.function.magic" : "entity.name.function"];
      if (p === "ClassDefinition") return [...out, "entity.name.type.class"];
      if (p === "Decorator")
        return [...out, PY_BUILTIN_TYPE.has(s) ? "support.type" : "entity.name.function.decorator"];
      if (p === "ArgList" && gp === "ClassDefinition")
        return [...out, s === "metaclass" ? "support.type.metaclass" : "entity.other.inherited-class"];
      if (p === "ArgList" && n.nextSibling?.name === "AssignOp") return [...out, "variable.parameter.function-call"];
      if (isCallee(n))
        return [
          ...out,
          "meta.function-call",
          PY_BUILTIN_FN.has(s)
            ? "support.function.builtin"
            : PY_BUILTIN_TYPE.has(s)
              ? "support.type"
              : pyExc(s)
                ? "support.type.exception"
                : "meta.function-call.generic",
        ];
      if (/^__\w+__$/.test(s)) return [...out, "support.variable.magic"];
      if (pyExc(s)) return [...out, "support.type.exception"];
      if (p === "TypeDef" || gp === "TypeDef" || p === "Subscript")
        return PY_BUILTIN_TYPE.has(s) ? [...out, "support.type"] : out;
      if (caps(s)) return [...out, "constant.other.caps"];
      return out;
    }
    case "PropertyName": {
      const s = txt(n, x);
      if (isCallee(n.parent!))
        return [
          ...out,
          "meta.function-call",
          /^__\w+__$/.test(s) ? "support.function.magic" : "meta.function-call.generic",
        ];
      return [
        ...out,
        /^__\w+__$/.test(s) ? "support.variable.magic" : caps(s) ? "constant.other.caps" : "meta.attribute",
      ];
    }
  }
  if (PY_FLOW.has(name)) return [...out, "keyword.control.flow"];
  return out;
};

// ---- CSS ----
const CSS_ELEMENTS = new Set([
  "before",
  "after",
  "first-line",
  "first-letter",
  "selection",
  "placeholder",
  "marker",
  "backdrop",
  "file-selector-button",
  "cue",
  "part",
  "slotted",
]);
const CSS_COLORS = new Set(
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen".split(
    " ",
  ),
);
const CSS_FONTS = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-monospace",
  "ui-sans-serif",
  "ui-serif",
  "arial",
  "helvetica",
  "verdana",
  "georgia",
  "tahoma",
  "times",
  "courier",
  "consolas",
  "menlo",
  "monaco",
]);
const CSS_FN: Record<string, [string, string]> = {
  calc: ["meta.function.calc", "support.function.calc"],
  var: ["meta.function.variable", "support.function.misc"],
  env: ["meta.function.variable", "support.function.misc"],
  rgb: ["meta.function.color", "support.function.misc"],
  rgba: ["meta.function.color", "support.function.misc"],
  hsl: ["meta.function.color", "support.function.misc"],
  hsla: ["meta.function.color", "support.function.misc"],
  hwb: ["meta.function.color", "support.function.misc"],
  lab: ["meta.function.color", "support.function.misc"],
  lch: ["meta.function.color", "support.function.misc"],
  oklab: ["meta.function.color", "support.function.misc"],
  oklch: ["meta.function.color", "support.function.misc"],
  "color-mix": ["meta.function.color", "support.function.misc"],
  "linear-gradient": ["meta.function.gradient", "support.function.gradient"],
  "radial-gradient": ["meta.function.gradient", "support.function.gradient"],
  "conic-gradient": ["meta.function.gradient", "support.function.gradient"],
  "repeating-linear-gradient": ["meta.function.gradient", "support.function.gradient"],
  "repeating-radial-gradient": ["meta.function.gradient", "support.function.gradient"],
};
const isTransform = (s: string) =>
  /^(matrix|matrix3d|perspective|rotate|rotate3d|rotate[XYZ]|scale|scale3d|scale[XYZ]|skew|skew[XY]|translate|translate3d|translate[XYZ])$/.test(
    s,
  );
/** Whether a node of a rule's selector or a declaration's value is after its `:` (the value) or before (the name). */
const afterColon = (n: SyntaxNode) => before(n, ":");
const css: Rule = (n, x) => {
  const p = pname(n),
    name = n.name,
    out: string[] = [];
  // A rule's selector, a declaration's value, an at-rule's head and body.
  if (p === "RuleSet" && name !== "Block") out.push("meta.selector");
  if (p === "Declaration" && afterColon(n) && name !== ";") out.push("meta.property-value");
  if (/Statement$/.test(p) && name !== "Block" && name !== "KeyframeList" && name !== ";") {
    const kind = p.replace(/Statement$/, "").toLowerCase();
    out.push(
      kind === "keyframes" || kind === "media" || kind === "supports"
        ? `meta.at-rule.${kind}.header`
        : `meta.at-rule.${kind}`,
    );
  }
  switch (name) {
    case "Block": {
      const above =
        p === "RuleSet"
          ? "meta.property-list"
          : p === "MediaStatement"
            ? "meta.at-rule.media.body"
            : p === "SupportsStatement"
              ? "meta.at-rule.supports.body"
              : p === "AtRule" || p === "KeyframeSelector"
                ? "meta.property-list"
                : "";
      return above ? [...out, above] : out;
    }
    case "KeyframeList":
      return [...out, "meta.at-rule.keyframes.body"];
    case "AtRule": {
      const kw = n.firstChild && txt(n.firstChild, x).slice(1).toLowerCase();
      return [...out, kw ? `meta.at-rule.${kw}` : "meta.at-rule"];
    }
    case "AtKeyword":
    case "import":
    case "media":
    case "charset":
    case "namespace":
    case "keyframes":
    case "supports":
    case "font-face":
    case "page":
    case "layer":
    case "container":
    case "property": {
      const kw = txt(n, x).replace(/^@/, "").toLowerCase();
      part(x, n.from, n.from + 1, "punctuation.definition.keyword");
      return [...out, `keyword.control.at-rule.${kw}`];
    }
    case "Comment":
      part(x, n.from, n.from + 2, "punctuation.definition.comment.begin");
      part(x, n.to - 2, n.to, "punctuation.definition.comment.end");
      return [...out, "comment.block"];
    case "TagName":
      return [...out, "entity.name.tag"];
    case "UniversalSelector":
      return [...out, "entity.name.tag.wildcard"];
    case "NestingSelector":
      return [...out, "entity.other.attribute-name.parent-selector"];
    case "ClassSelector":
      return out;
    case "ClassName":
      return [...out, "entity.other.attribute-name.class"];
    case "IdSelector":
      return out;
    case "IdName":
      part(x, n.from, n.from + 1, "punctuation.definition.entity");
      return [...out, "entity.other.attribute-name.id"];
    case "PseudoClassSelector":
      return out;
    case "PseudoClassName": {
      const el = n.prevSibling?.name === "::" || CSS_ELEMENTS.has(txt(n, x).toLowerCase());
      return [...out, el ? "entity.other.attribute-name.pseudo-element" : "entity.other.attribute-name.pseudo-class"];
    }
    case ":":
    case "::": {
      if (p === "PseudoClassSelector") {
        const nx = n.nextSibling,
          el = name === "::" || (nx && CSS_ELEMENTS.has(txt(nx, x).toLowerCase()));
        return [
          ...out,
          el ? "entity.other.attribute-name.pseudo-element" : "entity.other.attribute-name.pseudo-class",
          "punctuation.definition.entity",
        ];
      }
      return [...out, "punctuation.separator.key-value"];
    }
    case ".":
      return p === "ClassSelector"
        ? [...out, "entity.other.attribute-name.class", "punctuation.definition.entity"]
        : out;
    case "AttributeSelector":
      return [...out, "meta.attribute-selector"];
    case "AttributeName":
      return [...out, "entity.other.attribute-name"];
    case "MatchOp":
      return [...out, "keyword.operator.pattern"];
    case "[":
    case "]":
      return p === "AttributeSelector"
        ? [...out, `punctuation.definition.entity.${name === "[" ? "begin" : "end"}.bracket.square`]
        : out;
    case "ChildOp":
    case "SiblingOp":
      return [...out, "keyword.operator.combinator"];
    case ",":
      return [...out, p === "RuleSet" ? "punctuation.separator.list.comma" : "punctuation.separator.list.comma"];
    case ";":
      return [...out, "punctuation.terminator.rule"];
    case "{":
    case "}":
      return [...out, `punctuation.section.property-list.${name === "{" ? "begin" : "end"}.bracket.curly`];
    case "(":
    case ")":
      return [
        ...out,
        p === "ArgList" && n.parent?.parent?.name === "PseudoClassSelector"
          ? `punctuation.section.function.${name === "(" ? "begin" : "end"}.bracket.round`
          : `punctuation.section.function.${name === "(" ? "begin" : "end"}.bracket.round`,
      ];
    case "PropertyName": {
      const s = txt(n, x);
      return [
        ...out,
        "meta.property-name",
        /^-(webkit|moz|ms|o)-/.test(s) ? "support.type.vendored.property-name" : "support.type.property-name",
      ];
    }
    case "VariableName": {
      if (p === "Declaration" && !afterColon(n)) return [...out, "variable"];
      return [...out, "variable.argument"];
    }
    case "NumberLiteral":
      return [...out, p === "KeyframeSelector" ? "entity.other.keyframe-offset.percentage" : "constant.numeric"];
    case "Unit": {
      if (n.parent?.parent?.name === "KeyframeSelector") return out;
      const u = txt(n, x);
      return [...out, u === "%" ? "keyword.other.unit.percentage" : `keyword.other.unit.${u.toLowerCase()}`];
    }
    case "ColorLiteral":
      part(x, n.from, n.from + 1, "punctuation.definition.constant");
      return [...out, "constant.other.color.rgb-value.hex"];
    case "StringLiteral":
      quotes(n, x);
      escapes(n, x, /\\[0-9a-fA-F]{1,6}|\\./g, "constant.character.escape");
      return [...out, txt(n, x).startsWith("'") ? "string.quoted.single" : "string.quoted.double"];
    case "Important":
      return [...out, "keyword.other.important"];
    case "BinOp": {
      let f: SyntaxNode | null = n.parent;
      while (f && f.name !== "CallExpression" && f.name !== "Declaration") f = f.parent;
      return f?.name === "CallExpression" ? [...out, "keyword.operator.arithmetic"] : out;
    }
    case "LogicOp":
      return [...out, `keyword.operator.logical.${txt(n, x).toLowerCase()}.media`];
    case "KeywordQuery":
      return [...out, "support.constant.media"];
    case "FeatureName":
      return [...out, "support.type.property-name.media"];
    case "KeyframeName":
      return [...out, "variable.parameter.keyframe-list"];
    case "KeyframeRangeName":
      return [...out, "entity.other.keyframe-offset"];
    case "CallTag":
      return [...out, "support.function.url"];
    case "CallLiteral":
      return [...out, "meta.function.url"];
    case "ParenthesizedContent":
      return [...out, "variable.parameter.url"];
    case "Callee": {
      const s = txt(n, x),
        f = CSS_FN[s.toLowerCase()];
      return [...out, f ? f[1] : isTransform(s) ? "support.function.transform" : "support.function.misc"];
    }
    case "CallExpression": {
      const c = n.firstChild && txt(n.firstChild, x).toLowerCase();
      if (!c || isTransform(n.firstChild ? txt(n.firstChild, x) : "")) return out;
      const f = CSS_FN[c];
      return [...out, f ? f[0] : "meta.function.misc"];
    }
    case "ValueName": {
      const s = txt(n, x),
        l = s.toLowerCase();
      if (l === "currentcolor") return [...out, "support.constant.color.current"];
      if (l === "transparent") return [...out, "support.constant.property-value"];
      if (CSS_COLORS.has(l)) return [...out, "support.constant.color.w3c-standard-color-name"];
      if (CSS_FONTS.has(l)) return [...out, "support.constant.font-name"];
      if (p === "FeatureQuery") return [...out, "support.constant.property-value"];
      return [...out, "support.constant.property-value"];
    }
  }
  return out;
};

// ---- HTML ----
const html: Rule = (n, x) => {
  const p = pname(n),
    name = n.name;
  switch (name) {
    case "OpenTag":
    case "CloseTag":
    case "SelfClosingTag":
      return ["meta.tag"];
    case "TagName":
      return ["entity.name.tag"];
    case "StartTag":
    case "StartCloseTag":
    case "IncompleteCloseTag":
      return ["punctuation.definition.tag.begin"];
    case "EndTag":
    case "SelfCloseEndTag":
      return ["punctuation.definition.tag.end"];
    case "Attribute": {
      const a = n.firstChild?.name === "AttributeName" ? txt(n.firstChild, x).toLowerCase() : "";
      return [/^[\w-]+$/.test(a) ? `meta.attribute.${a}` : "meta.attribute"];
    }
    case "AttributeName":
      return ["entity.other.attribute-name"];
    case "UnquotedAttributeValue":
      return ["string.unquoted"];
    case "Is":
      return ["punctuation.separator.key-value"];
    case "AttributeValue": {
      const s = txt(n, x),
        q = s[0] === '"' || s[0] === "'";
      if (q) quotes(n, x);
      return [q ? (s[0] === "'" ? "string.quoted.single" : "string.quoted.double") : "string.unquoted"];
    }
    case "EntityReference":
    case "CharacterReference":
      part(x, n.from, n.from + 1, "punctuation.definition.entity");
      part(x, n.to - 1, n.to, "punctuation.definition.entity");
      return ["constant.character.entity"];
    case "Comment":
      part(x, n.from, n.from + 4, "punctuation.definition.comment");
      part(x, n.to - 3, n.to, "punctuation.definition.comment");
      return ["comment.block"];
    case "DoctypeDecl": {
      const s = txt(n, x),
        m = /^(<!)(\s*)(doctype)(\s+)([^\s>]+)?/i.exec(s);
      if (m) {
        part(x, n.from, n.from + 2, "punctuation.definition.tag.begin");
        const k = n.from + 2 + m[2].length;
        part(x, k, k + m[3].length, "entity.name.tag");
        if (m[5]) {
          const a = k + m[3].length + m[4].length;
          part(x, a, a + m[5].length, "entity.other.attribute-name");
        }
      }
      part(x, n.to - 1, n.to, "punctuation.definition.tag.end");
      return ["meta.tag.metadata.doctype"];
    }
    case "ScriptText":
    case "StyleText":
      return ["meta.embedded.block"];
  }
  void p;
  return NONE;
};

// ---- JSON ----
const json: Rule = (n, x) => {
  const p = pname(n),
    name = n.name;
  const out: string[] = [];
  if (p === "Property" && n.parent!.firstChild !== n && name !== "PropertyName")
    out.push("meta.structure.dictionary.value");
  if (p === "Object" && name === ",") out.push("meta.structure.dictionary.value");
  switch (name) {
    case "Object":
      return [...out, "meta.structure.dictionary"];
    case "Array":
      return [...out, "meta.structure.array"];
    case "PropertyName":
      quotes(n, x, 1, "punctuation.support.type.property-name");
      escapes(n, x);
      return [...out, "string", "support.type.property-name"];
    case "String":
      quotes(n, x);
      escapes(n, x);
      return [...out, "string.quoted.double"];
    case "Number":
      return [...out, "constant.numeric"];
    case "True":
    case "False":
    case "Null":
      return [...out, "constant.language"];
    case ":":
      return [...out, "punctuation.separator.dictionary.key-value"];
    case ",":
      return [...out, p === "Array" ? "punctuation.separator.array" : "punctuation.separator.dictionary.pair"];
    case "{":
    case "}":
      return [...out, `punctuation.definition.dictionary.${name === "{" ? "begin" : "end"}`];
    case "[":
    case "]":
      return [...out, `punctuation.definition.array.${name === "[" ? "begin" : "end"}`];
    case "LineComment":
      part(x, n.from, n.from + 2, "punctuation.definition.comment");
      return [...out, "comment.line.double-slash"];
    case "BlockComment":
      part(x, n.from, n.from + 2, "punctuation.definition.comment");
      part(x, n.to - 2, n.to, "punctuation.definition.comment");
      return [...out, "comment.block"];
  }
  return out;
};

// ---- Markdown ----
const md: Rule = (n, x) => {
  const p = pname(n),
    name = n.name;
  const h = /^ATXHeading(\d)$/.exec(name);
  if (h) return ["markup.heading", `heading.${h[1]}`];
  // (VS Code's grammar reads an underlined heading as a paragraph with an underline.)
  const sh = /^SetextHeading(\d)$/.exec(name);
  if (sh) return ["meta.paragraph"];
  switch (name) {
    case "Paragraph":
      return ["meta.paragraph"];
    case "HeaderMark":
      return [p.startsWith("Setext") ? `markup.heading.setext.${p.slice(-1)}` : "punctuation.definition.heading"];
    case "Emphasis":
      return ["markup.italic"];
    case "StrongEmphasis":
      return ["markup.bold"];
    case "Strikethrough":
      return ["markup.strikethrough"];
    case "EmphasisMark":
      return [p === "StrongEmphasis" ? "punctuation.definition.bold" : "punctuation.definition.italic"];
    case "StrikethroughMark":
      return ["punctuation.definition.strikethrough"];
    case "InlineCode":
      return ["markup.inline.raw.string"];
    case "CodeMark":
      return [p === "InlineCode" ? "punctuation.definition.raw" : "punctuation.definition.markdown"];
    case "FencedCode":
      return ["markup.fenced_code.block"];
    case "CodeInfo":
      return ["fenced_code.block.language"];
    case "CodeBlock":
      return ["markup.raw.block"];
    case "Link":
    case "Image": {
      // The link's text, between its first brackets.
      const open = n.firstChild,
        close = open?.nextSibling;
      for (let c = close; c; c = c.nextSibling)
        if (c.name === "LinkMark" && txt(c, x) === "]") {
          if (open)
            part(x, open.to, c.from, name === "Image" ? "string.other.link.description" : "string.other.link.title");
          break;
        }
      return [
        name === "Image" ? "meta.image.inline" : has(n, "LinkLabel") ? "meta.link.reference" : "meta.link.inline",
      ];
    }
    case "LinkLabel":
      part(x, n.from, n.from + 1, `punctuation.definition.constant${p === "LinkReference" ? "" : ".begin"}`);
      part(x, n.to - 1, n.to, `punctuation.definition.constant${p === "LinkReference" ? "" : ".end"}`);
      return ["constant.other.reference.link"];
    case "Autolink":
      return ["meta.link.inline"];
    case "LinkMark":
      return [
        txt(n, x) === "[" || txt(n, x) === "!["
          ? "punctuation.definition.link.title.begin"
          : txt(n, x) === "]"
            ? "punctuation.definition.link.title.end"
            : txt(n, x) === "("
              ? "punctuation.definition.metadata"
              : txt(n, x) === ")"
                ? "punctuation.definition.metadata"
                : "punctuation.definition.link",
      ];
    case "URL":
      return ["markup.underline.link"];
    case "LinkTitle":
      quotes(n, x);
      return ["string.other.link.description.title"];
    case "LinkReference":
      return ["meta.link.reference.def"];
    case "BulletList":
      return ["markup.list.unnumbered"];
    case "OrderedList":
      return ["markup.list.numbered"];
    case "ListMark":
      return ["punctuation.definition.list.begin"];
    case "TaskMarker":
      return ["punctuation.definition.list.begin"];
    case "Blockquote":
      return ["markup.quote"];
    case "QuoteMark":
      return ["punctuation.definition.quote.begin"];
    case "HorizontalRule":
      return ["meta.separator"];
    case "HTMLBlock":
    case "HTMLTag":
      return ["meta.embedded.block.html"];
    case "Escape":
      return ["constant.character.escape"];
    case "Entity":
      return ["constant.character.entity"];
    case "CommentBlock":
    case "Comment":
      return ["comment.block.html"];
    case "Table":
      return ["markup.table"];
    case "TableDelimiter":
      return ["punctuation.separator.table"];
  }
  return NONE;
};

// ---- Any other language: what its highlight tags say ----
const TAGS: [Tag, string][] = [
  [t.lineComment, "comment.line"],
  [t.blockComment, "comment.block"],
  [t.docComment, "comment.block.documentation"],
  [t.comment, "comment"],
  [t.docString, "string.quoted.docstring"],
  [t.regexp, "string.regexp"],
  [t.escape, "constant.character.escape"],
  [t.special(t.string), "string.other"],
  [t.string, "string.quoted"],
  [t.integer, "constant.numeric.integer"],
  [t.float, "constant.numeric.float"],
  [t.number, "constant.numeric"],
  [t.bool, "constant.language.boolean"],
  [t.null, "constant.language.null"],
  [t.atom, "constant.language"],
  [t.self, "variable.language.this"],
  [t.controlKeyword, "keyword.control"],
  [t.definitionKeyword, "storage.type"],
  [t.moduleKeyword, "keyword.control.import"],
  [t.operatorKeyword, "keyword.operator.word"],
  [t.modifier, "storage.modifier"],
  [t.keyword, "keyword"],
  [t.function(t.definition(t.variableName)), "entity.name.function"],
  [t.function(t.variableName), "entity.name.function"],
  [t.function(t.propertyName), "entity.name.function"],
  [t.definition(t.typeName), "entity.name.type"],
  [t.className, "entity.name.type.class"],
  [t.typeName, "entity.name.type"],
  [t.namespace, "entity.name.namespace"],
  [t.macroName, "entity.name.function.preprocessor"],
  [t.labelName, "entity.name.label"],
  [t.tagName, "entity.name.tag"],
  [t.attributeName, "entity.other.attribute-name"],
  [t.attributeValue, "string.quoted"],
  [t.definition(t.propertyName), "variable.object.property"],
  [t.propertyName, "variable.other.property"],
  [t.constant(t.variableName), "variable.other.constant"],
  [t.standard(t.variableName), "support.variable"],
  [t.local(t.variableName), "variable.other.local"],
  [t.definition(t.variableName), "variable.other.readwrite"],
  [t.special(t.variableName), "variable.language"],
  [t.variableName, "variable.other.readwrite"],
  [t.unit, "keyword.other.unit"],
  [t.color, "constant.other.color"],
  [t.heading, "markup.heading"],
  [t.strong, "markup.bold"],
  [t.emphasis, "markup.italic"],
  [t.strikethrough, "markup.strikethrough"],
  [t.link, "markup.underline.link"],
  [t.url, "markup.underline.link"],
  [t.monospace, "markup.inline.raw"],
  [t.quote, "markup.quote"],
  [t.list, "markup.list"],
  [t.inserted, "markup.inserted"],
  [t.deleted, "markup.deleted"],
  [t.changed, "markup.changed"],
  [t.invalid, "invalid.illegal"],
  [t.meta, "meta.preprocessor"],
  [t.processingInstruction, "meta.preprocessor"],
  [t.arithmeticOperator, "keyword.operator.arithmetic"],
  [t.logicOperator, "keyword.operator.logical"],
  [t.compareOperator, "keyword.operator.comparison"],
  [t.definitionOperator, "keyword.operator.assignment"],
  [t.updateOperator, "keyword.operator.assignment.compound"],
  [t.bitwiseOperator, "keyword.operator.bitwise"],
  [t.typeOperator, "keyword.operator.type"],
  [t.controlOperator, "keyword.operator"],
  [t.derefOperator, "punctuation.accessor"],
  [t.operator, "keyword.operator"],
  [t.separator, "punctuation.separator"],
  [t.paren, "meta.brace.round"],
  [t.squareBracket, "meta.brace.square"],
  [t.brace, "punctuation.definition.block"],
  [t.angleBracket, "punctuation.definition.tag"],
  [t.punctuation, "punctuation"],
];
const tagScope = new Map<Tag, string>();
function scopeOfTags(tags: readonly Tag[]): string {
  for (const want of tags) {
    const had = tagScope.get(want);
    if (had !== undefined) {
      if (had) return had;
      continue;
    }
    // A tag fits an entry when it is that tag or one made from it ("function(variableName)" from "variableName").
    let found = "";
    for (const [tag, scope] of TAGS)
      if (want === tag || want.set.includes(tag)) {
        found = scope;
        break;
      }
    tagScope.set(want, found);
    if (found) return found;
  }
  return "";
}
const other: Rule = (n) => {
  const st = getStyleTags(n);
  if (!st) return NONE;
  const s = scopeOfTags(st.tags);
  return s ? [s] : NONE;
};

const RULES: Record<Family, Rule> = { js, py, css, html, json, md, other };
const BRACKETS = new Set(["(", ")", "[", "]", "{", "}"]);
const OPEN = new Set(["(", "[", "{"]);

/** Says what every piece of text from `from` to `to` is. `langOf` names the language of a tree's top node (the file's
 *  own, or one inside it: a <script>, a fenced block of code); null keeps the one around it. */
export function paint(
  tree: Tree,
  from: number,
  to: number,
  read: Read,
  langOf: (n: SyntaxNode) => Lang | null,
  emit: Emit,
) {
  const top = tree.topNode,
    lang = langOf(top) || LANGS.ts;
  const sufs = new Map<string, string>();
  const withSuf = (s: string, suf: string) => {
    const k = `${s}\u0000${suf}`;
    let v = sufs.get(k);
    if (v === undefined) sufs.set(k, (v = `${s}.${suf}`));
    return v;
  };
  const ctx: Ctx = { read, parts: [] };
  const visit = (n: SyntaxNode, stack: string[], l: Lang, depth: number): void => {
    if (n !== top && n.type.isTop) {
      const inner = langOf(n);
      if (inner && inner.root !== l.root) {
        const embed =
          l.fam === "html"
            ? [withSuf("meta.embedded.block", "html")]
            : l.fam === "md"
              ? [`meta.embedded.block.${inner.id || inner.suf}`]
              : [];
        stack = [...stack, ...embed, inner.root];
        l = inner;
      }
    }
    ctx.parts = [];
    const own = RULES[l.fam](n, ctx);
    const parts = ctx.parts;
    const st = own.length ? stack.concat(own.map((s) => (l.fam === "other" ? s : withSuf(s, l.suf)))) : stack;
    const key = st.join(" ");
    const gap = (a: number, b: number) => {
      a = Math.max(a, from);
      b = Math.min(b, to);
      if (a >= b) return;
      if (!parts.length) {
        emit(a, b, key, -1);
        return;
      }
      // The leaf's own pieces with more scopes (its quotes, its comment marks), the rest as it is.
      const ps = parts.filter((p) => p[1] > a && p[0] < b).sort((x, y) => x[0] - y[0] || y[1] - x[1]);
      let pos = a;
      for (const [pa, pb, extra] of ps) {
        const s = Math.max(pa, pos),
          e = Math.min(pb, b);
        if (e <= s) continue;
        if (s > pos) emit(pos, s, key, -1);
        emit(
          s,
          e,
          `${key} ${extra
            .filter(Boolean)
            .map((x) => withSuf(x, l.suf))
            .join(" ")}`,
          -1,
        );
        pos = e;
      }
      if (pos < b) emit(pos, b, key, -1);
    };
    let c = n.firstChild;
    if (!c) {
      if (BRACKETS.has(n.name) && l.fam !== "md" && l.fam !== "html" && n.to - n.from === 1) {
        if (n.to > from && n.from < to) emit(n.from, n.to, key, depth);
        return;
      }
      gap(n.from, n.to);
      return;
    }
    let pos = n.from,
      d = depth;
    for (; c; c = c.nextSibling) {
      if (c.from > pos) gap(pos, c.from);
      const br = !c.firstChild && BRACKETS.has(c.name) && c.to - c.from === 1;
      if (br && !OPEN.has(c.name)) d--;
      if (c.to > from && c.from < to) visit(c, st, l, br && d < 0 ? -2 : d);
      if (br && OPEN.has(c.name)) d++;
      pos = Math.max(pos, c.to);
      if (pos >= to) break;
    }
    if (pos < n.to) gap(pos, n.to);
  };
  visit(top, [lang.root], lang, 0);
}

/** What a tree's top node is, in a file's state: the file's own language, or one inside it (found by the comments it
 *  has and the name of its top node, since a language inside another isn't named). */
const BY_NAME: Record<string, string> = {
  javascript: "js",
  typescript: "ts",
  jsx: "jsx",
  tsx: "tsx",
  python: "py",
  css: "css",
  html: "html",
  json: "json",
  markdown: "md",
};
export function langFinder(state: EditorState, file = ""): (n: SyntaxNode) => Lang | null {
  const main = state.facet(language);
  // (TSX and JSX are named "typescript" and "javascript" too: the file's name tells them.)
  const named = main && (/\.tsx$/i.test(file) ? "tsx" : /\.jsx$/i.test(file) ? "jsx" : BY_NAME[main.name]);
  const mainLang = main
    ? LANGS[named || ""] || { fam: "other" as const, suf: main.name, root: `source.${main.name}` }
    : null;
  const known = new Map<NodeType, Lang | null>();
  return (n) => {
    const had = known.get(n.type);
    if (had !== undefined) return had;
    const facet = n.type.prop(languageDataProp);
    let found: Lang | null = null;
    if (main && facet === main.data) found = mainLang;
    else if (facet) {
      const comments = state.facet(facet).find((d) => d.commentTokens)?.commentTokens as
        { line?: string; block?: { open: string } } | undefined;
      if (n.name === "JSON") found = LANGS.json;
      else if (n.name === "Script" && comments?.line === "//") found = LANGS.js;
      else if (n.name === "Script" && comments?.line === "#") found = LANGS.py;
      else if (n.name === "StyleSheet") found = LANGS.css;
      else if (n.name === "Document" && comments?.block?.open === "<!--")
        found =
          main?.name === "markdown" || (main?.name !== "html" && !has(n, "Element"))
            ? main?.name === "markdown"
              ? LANGS.html
              : LANGS.md
            : LANGS.html;
      else found = { fam: "other", suf: "", root: "source" };
    }
    known.set(n.type, found);
    return found;
  };
}
