// The kinds of code a theme of the person's own colours by (keywords, strings, comments…): each one's name, an
// example, the scope names it covers in a theme's rules, the rules added for it, and a piece of it. Data only.
import { ts } from "./ts-scopes";

/** A kind of code: what it's called (a key of the codeTools texts), an example, the names of what it colours in a theme's rules (a rule is of the
 *  kind whose name its own starts with; the longest wins), the rules added for it when the theme has none, and a
 *  piece of code of the kind as a theme sees it (to show the colour it has now). */
export interface Kind {
  id: string;
  name: string;
  eg: string;
  scopes: string[];
  roots: string;
  stack: string;
}
export const KINDS: Kind[] = [
  {
    id: "kw",
    name: "themeEditor.kind.kw",
    eg: "if return const class",
    scopes: [
      "keyword",
      "storage",
      "keyword.operator.new",
      "keyword.operator.expression",
      "keyword.operator.delete",
      "keyword.operator.instanceof",
      "keyword.operator.typeof",
      "keyword.operator.void",
      "keyword.operator.in",
      "keyword.operator.of",
    ],
    roots:
      "keyword.control, keyword.other, storage.type, storage.modifier, keyword.operator.new, keyword.operator.expression",
    stack: ts("keyword.control.flow"),
  },
  {
    id: "fn",
    name: "themeEditor.kind.fn",
    eg: "greet() test()",
    scopes: [
      "entity.name.function",
      "support.function",
      "variable.function",
      "meta.function-call",
      "entity.name.method",
    ],
    roots: "entity.name.function, support.function, variable.function",
    stack: ts("meta.function-call entity.name.function"),
  },
  {
    id: "type",
    name: "themeEditor.kind.type",
    eg: "User Greeter string",
    scopes: [
      "entity.name.type",
      "entity.name.class",
      "entity.name.namespace",
      "entity.other.inherited-class",
      "support.class",
      "support.type",
      "entity.name.struct",
      "entity.name.enum",
      "entity.name.interface",
    ],
    roots:
      "entity.name.type, entity.name.class, entity.other.inherited-class, support.class, support.type.primitive, support.type.builtin",
    stack: ts("meta.type.annotation entity.name.type"),
  },
  {
    id: "vari",
    name: "themeEditor.kind.vari",
    eg: "user total",
    scopes: ["variable"],
    roots: "variable.other.readwrite, variable.other.object",
    stack: ts("variable.other.readwrite"),
  },
  {
    id: "param",
    name: "themeEditor.kind.param",
    eg: "(user, options)",
    scopes: ["variable.parameter"],
    roots: "variable.parameter",
    stack: ts("meta.parameters variable.parameter"),
  },
  {
    id: "prop",
    name: "themeEditor.kind.prop",
    eg: 'user.name  "key":',
    scopes: [
      "variable.other.property",
      "variable.other.object.property",
      "variable.other.member",
      "variable.object.property",
      "support.variable.property",
      "meta.object-literal.key",
      "support.type.property-name",
      "meta.property-name",
    ],
    roots:
      "variable.other.property, variable.object.property, support.variable.property, meta.object-literal.key, support.type.property-name",
    stack: ts("variable.other.property"),
  },
  {
    id: "const",
    name: "themeEditor.kind.const",
    eg: "LIMIT Color.Red",
    scopes: ["constant", "variable.other.constant", "variable.other.enummember", "support.constant"],
    roots: "variable.other.constant, variable.other.enummember, support.constant",
    stack: ts("variable.other.constant"),
  },
  {
    id: "self",
    name: "themeEditor.kind.self",
    eg: "this self super",
    scopes: ["variable.language"],
    roots: "variable.language",
    stack: ts("variable.language.this"),
  },
  {
    id: "str",
    name: "themeEditor.kind.str",
    eg: "\"text\" 'text'",
    scopes: ["string", "punctuation.definition.string"],
    roots: "string",
    stack: ts("string.quoted.double"),
  },
  {
    id: "esc",
    name: "themeEditor.kind.esc",
    eg: "\\n \\t \\u00e9",
    scopes: ["constant.character.escape", "constant.character"],
    roots: "constant.character.escape",
    stack: ts("string.quoted.double constant.character.escape"),
  },
  {
    id: "re",
    name: "themeEditor.kind.re",
    eg: "/^\\s*$/",
    scopes: [
      "string.regexp",
      "constant.other.character-class",
      "keyword.operator.quantifier.regexp",
      "keyword.control.anchor.regexp",
      "keyword.operator.or.regexp",
      "constant.character.escape.backslash.regexp",
    ],
    roots: "string.regexp",
    stack: ts("string.regexp"),
  },
  {
    id: "num",
    name: "themeEditor.kind.num",
    eg: "42 3.14 0xff",
    scopes: ["constant.numeric", "keyword.other.unit"],
    roots: "constant.numeric",
    stack: ts("constant.numeric.decimal"),
  },
  {
    id: "lit",
    name: "themeEditor.kind.lit",
    eg: "true null undefined",
    scopes: ["constant.language"],
    roots: "constant.language",
    stack: ts("constant.language.boolean.true"),
  },
  {
    id: "com",
    name: "themeEditor.kind.com",
    eg: "// a note",
    scopes: ["comment", "punctuation.definition.comment"],
    roots: "comment, punctuation.definition.comment",
    stack: ts("comment.line.double-slash"),
  },
  {
    id: "op",
    name: "themeEditor.kind.op",
    eg: "= + => &&",
    scopes: ["keyword.operator", "storage.type.function.arrow"],
    roots: "keyword.operator",
    stack: ts("keyword.operator.assignment"),
  },
  {
    id: "punct",
    name: "themeEditor.kind.punct",
    eg: "; , . { }",
    scopes: ["punctuation", "meta.brace"],
    roots: "punctuation, meta.brace",
    stack: ts("punctuation.terminator.statement"),
  },
  {
    id: "tag",
    name: "themeEditor.kind.tag",
    eg: "<div> <Button>",
    scopes: ["entity.name.tag", "support.class.component"],
    roots: "entity.name.tag",
    stack: "text.html.basic meta.tag.html entity.name.tag.html",
  },
  {
    id: "attr",
    name: "themeEditor.kind.attr",
    eg: "class= href=",
    scopes: ["entity.other.attribute-name"],
    roots: "entity.other.attribute-name",
    stack: "text.html.basic meta.tag.html meta.attribute.html entity.other.attribute-name.html",
  },
  {
    id: "heading",
    name: "themeEditor.kind.heading",
    eg: "# In Markdown",
    scopes: ["markup.heading", "entity.name.section"],
    roots: "markup.heading, entity.name.section",
    stack: "text.html.markdown markup.heading.markdown heading.1.markdown entity.name.section.markdown",
  },
];
