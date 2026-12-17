// The sample in Settings: what VS Code makes of a few lines of TypeScript (its scopes, and a bracket's depth), how a
// theme reads them, and their kinds in the app's own colours.
import { S } from "./ts-scopes";

export type SampleToken = [text: string, scopes: string, bracket?: number];
export const SAMPLE: SampleToken[][] = [
  [
    ["//", "comment.line.double-slash punctuation.definition.comment"],
    [" Count the words", "comment.line.double-slash"],
  ],
  [
    ["function", "meta.function storage.type.function"],
    [" ", "meta.function"],
    ["count", "meta.function meta.definition.function entity.name.function"],
    ["(", "meta.function meta.parameters punctuation.definition.parameters.begin", 0],
    ["text", "meta.function meta.parameters variable.parameter"],
    [":", "meta.function meta.parameters meta.type.annotation keyword.operator.type.annotation"],
    [" ", "meta.function meta.parameters meta.type.annotation"],
    ["string", "meta.function meta.parameters meta.type.annotation support.type.primitive"],
    [")", "meta.function meta.parameters punctuation.definition.parameters.end", 0],
    [" ", "meta.function"],
    ["{", "meta.function meta.block punctuation.definition.block", 0],
  ],
  [
    ["  ", "meta.function meta.block"],
    ["const", "meta.function meta.block meta.var.expr storage.type"],
    [" ", "meta.function meta.block meta.var.expr"],
    [
      "n",
      "meta.function meta.block meta.var.expr meta.var-single-variable.expr meta.definition.variable variable.other.constant",
    ],
    [" ", "meta.function meta.block meta.var.expr meta.var-single-variable.expr"],
    ["=", "meta.function meta.block meta.var.expr keyword.operator.assignment"],
    [" ", "meta.function meta.block meta.var.expr"],
    ["text", "meta.function meta.block meta.var.expr meta.function-call variable.other.object"],
    [".", "meta.function meta.block meta.var.expr meta.function-call punctuation.accessor"],
    ["split", "meta.function meta.block meta.var.expr meta.function-call entity.name.function"],
    ["(", "meta.function meta.block meta.var.expr meta.brace.round", 1],
    ['"', "meta.function meta.block meta.var.expr string.quoted.double punctuation.definition.string.begin"],
    [" ", "meta.function meta.block meta.var.expr string.quoted.double"],
    ['"', "meta.function meta.block meta.var.expr string.quoted.double punctuation.definition.string.end"],
    [")", "meta.function meta.block meta.var.expr meta.brace.round", 1],
    [".", "meta.function meta.block meta.var.expr punctuation.accessor"],
    ["length", "meta.function meta.block meta.var.expr support.variable.property"],
    [";", "meta.function meta.block punctuation.terminator.statement"],
  ],
  [
    ["  ", "meta.function meta.block"],
    ["return", "meta.function meta.block keyword.control.flow"],
    [" ", "meta.function meta.block"],
    ["n", "meta.function meta.block variable.other.readwrite"],
    [" ", "meta.function meta.block"],
    [">", "meta.function meta.block keyword.operator.relational"],
    [" ", "meta.function meta.block"],
    ["0", "meta.function meta.block constant.numeric.decimal"],
    [" ", "meta.function meta.block"],
    ["?", "meta.function meta.block keyword.operator.ternary"],
    [" ", "meta.function meta.block"],
    ["`", "meta.function meta.block string.template punctuation.definition.string.template.begin"],
    [
      "${",
      "meta.function meta.block string.template meta.template.expression punctuation.definition.template-expression.begin",
    ],
    [
      "n",
      "meta.function meta.block string.template meta.template.expression meta.embedded.line variable.other.readwrite",
    ],
    [
      "}",
      "meta.function meta.block string.template meta.template.expression punctuation.definition.template-expression.end",
    ],
    [" words", "meta.function meta.block string.template"],
    ["`", "meta.function meta.block string.template punctuation.definition.string.template.end"],
    [" ", "meta.function meta.block"],
    [":", "meta.function meta.block keyword.operator.ternary"],
    [" ", "meta.function meta.block"],
    ["null", "meta.function meta.block constant.language.null"],
    [";", "meta.function meta.block punctuation.terminator.statement"],
  ],
  [["}", "meta.function meta.block punctuation.definition.block", 0]],
];
/** A sample token's scopes as the theme reads them. */
export const sampleStack = (scopes: string) => `source.ts ${S(scopes)}`;
/** A sample token's kind in the app's own colours (for "Follow the app's theme"). */
export function sampleKind(scopes: string): string {
  const s = scopes.split(" ").pop() || "";
  if (s.startsWith("comment") || scopes.includes("comment")) return "com";
  if (/^(storage|keyword\.control)/.test(s)) return "kw";
  if (/entity\.name\.function/.test(s)) return "fn";
  if (/string|punctuation\.definition\.(string|template)/.test(scopes) && !/meta\.embedded/.test(scopes)) return "str";
  if (/constant/.test(s)) return "num";
  if (/support\.type|entity\.name\.type|variable\.parameter|support\.variable\.property/.test(s)) return "type";
  return "";
}
