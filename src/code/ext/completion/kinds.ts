// The kinds of entry of the completion list: the protocol's kinds by number, each one's name (the icon's tooltip)
// and its glyph. Only data, and kindGlyph for the other lists of names.

/** The protocol's kinds, by number. */
export const KINDS = [
  "text",
  "text",
  "method",
  "function",
  "constructor",
  "field",
  "variable",
  "class",
  "interface",
  "module",
  "property",
  "unit",
  "value",
  "enum",
  "keyword",
  "snippet",
  "color",
  "file",
  "reference",
  "folder",
  "enumMember",
  "constant",
  "struct",
  "event",
  "operator",
  "type",
];
/** Each kind's name (a key of the codeTools texts), as the icon's tooltip. */
export const KIND_NAMES: Record<string, string> = {
  text: "completion.kind.text",
  method: "completion.kind.method",
  function: "completion.kind.function",
  constructor: "completion.kind.constructor",
  field: "completion.kind.field",
  variable: "completion.kind.variable",
  class: "completion.kind.class",
  interface: "completion.kind.interface",
  module: "completion.kind.module",
  property: "completion.kind.property",
  unit: "completion.kind.unit",
  value: "completion.kind.value",
  enum: "completion.kind.enum",
  keyword: "completion.kind.keyword",
  snippet: "completion.kind.snippet",
  color: "completion.kind.color",
  file: "completion.kind.file",
  reference: "completion.kind.reference",
  folder: "completion.kind.folder",
  enumMember: "completion.kind.enumMember",
  constant: "completion.kind.constant",
  struct: "completion.kind.struct",
  event: "completion.kind.event",
  operator: "completion.kind.operator",
  type: "completion.kind.type",
};
const CUBE = '<path d="M8 1.8 13.5 4.9v6.2L8 14.2 2.5 11.1V4.9z"/><path d="M2.7 5 8 8l5.3-3M8 8v6"/>';
/** The glyphs, drawn on a 16 by 16 grid with the text's colour (completion.css gives each kind its own). */
export const GLYPHS: Record<string, string> = {
  method: CUBE,
  constructor: CUBE,
  function:
    '<path d="M9.6 3.1C8 2.6 7 3.4 6.8 5L5.7 12c-.2 1.3-1 1.9-2.2 1.6"/><path d="M4.4 7h4"/><path d="m10 9.2 3.3 4m0-4-3.3 4"/>',
  variable: '<path d="M5 3H3.2v10H5M11 3h1.8v10H11"/><rect x="6" y="6.4" width="4" height="3.2" rx=".6"/>',
  constant: '<rect x="2.2" y="3.5" width="11.6" height="9" rx="1.5"/><path d="M5.3 6.8h5.4M5.3 9.2h5.4"/>',
  class:
    '<rect x="5.5" y="1.8" width="5" height="3.8" rx=".8"/><rect x="1.8" y="10.4" width="5" height="3.8" rx=".8"/><rect x="9.2" y="10.4" width="5" height="3.8" rx=".8"/><path d="M8 5.6V8M4.3 10.4V8h7.4v2.4"/>',
  struct:
    '<rect x="2.5" y="2.5" width="11" height="4" rx=".8"/><rect x="2.5" y="9.5" width="11" height="4" rx=".8"/><path d="M8 6.5v3"/>',
  interface:
    '<circle cx="4" cy="8" r="2.2"/><path d="M6.2 8h3"/><circle cx="11.6" cy="8" r="2.4" fill="currentColor" stroke="none"/>',
  enum: '<path d="M3 4.2h.01M3 8h.01M3 11.8h.01" stroke-width="2"/><path d="M6.2 4.2h7M6.2 8h7M6.2 11.8h7"/>',
  enumMember:
    '<path d="M3 8h.01" stroke-width="2.2"/><path d="M6.2 8h7"/><path d="M6.2 4.2h7M6.2 11.8h7" opacity=".35"/>',
  property: '<rect x="2.2" y="5.2" width="5.6" height="5.6" rx="1"/><path d="M7.8 8h6"/>',
  field: '<rect x="2.5" y="4" width="11" height="8" rx="1.2"/><path d="M5.8 4v8"/>',
  keyword: '<rect x="1.8" y="4.2" width="12.4" height="7.6" rx="1.4"/><path d="M4.6 8h1.6M8 8h3.4"/>',
  snippet:
    '<path d="M3 9.5V3.2c0-.4.3-.7.7-.7h8.6c.4 0 .7.3.7.7v6.3"/><path d="M3 12.8h.01M6.3 12.8h.01M9.7 12.8h.01M13 12.8h.01" stroke-width="1.8"/>',
  module: '<path d="M8 2.5 14 5.6 8 8.7 2 5.6z"/><path d="m2 9.4 6 3.1 6-3.1"/>',
  type: '<rect x="2.2" y="2.2" width="11.6" height="11.6" rx="1.6"/><path d="M5.4 5.6h5.2M8 5.6v5.2"/>',
  text: '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h6.5"/>',
  file: '<path d="M9 1.8H4.6c-.6 0-1 .4-1 1v10.4c0 .6.4 1 1 1h6.8c.6 0 1-.4 1-1V5.2z"/><path d="M9 1.8v3.4h3.4"/>',
  folder: '<path d="M1.8 12V4c0-.6.4-1 1-1h3l1.5 1.8h5.9c.6 0 1 .4 1 1V12c0 .6-.4 1-1 1H2.8c-.6 0-1-.4-1-1z"/>',
  color: '<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" stroke="none"/>',
  value: '<path d="M6 2.5 4.6 13.5M11.4 2.5 10 13.5M2.6 6h11M2.2 10h11"/>',
  event: '<path d="M9 1.8 3.5 9H8l-1 5.2L12.5 7H8z"/>',
  operator: '<path d="M2.5 5h5M5 2.5v5M9 11.5h4.5M3.5 13.5l9-11"/>',
  reference: '<path d="M3 13 12.5 3.5M6.5 3.5h6v6"/>',
};
GLYPHS.unit = GLYPHS.value;
/** A kind's glyph (the inside of a 16 by 16 SVG) and its name, for the other lists of names (the breadcrumbs). */
export const kindGlyph = (kind: string) => ({ svg: GLYPHS[kind] || GLYPHS.text, name: KIND_NAMES[kind] || "" });
