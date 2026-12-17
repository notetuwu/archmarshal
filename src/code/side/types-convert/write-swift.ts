// The writer for Swift Codable structs.
import { type Named } from "./name-all";
import { type Options } from "./options";
import { blocks, core, fieldsOf, full, mixedNote, q, type Words } from "./write-shared";
import { camel, startable } from "./words";

export const SWIFT_KEYWORDS = new Set(
  "associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private protocol public rethrows static struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as catch false is nil super self Self throw throws true try Any Type".split(
    " ",
  ),
);
/** Swift has no "anything" that can be decoded, so the result brings one along when it needs it. */
export const SWIFT_JSON = (vis: string) => `/// Any JSON value: for what has no single type above.
${vis}enum JSONValue: Codable, Equatable {
    case null, bool(Bool), number(Double), string(String), array([JSONValue]), object([String: JSONValue])

    ${vis}init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    ${vis}func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .string(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }
}`;

export function swift(n: Named, o: Options): string {
  let json = false,
    dates = false;
  const vis = o.exported ? "public " : "";
  const SW: Words = {
    prim: (a) => {
      if (a.k === "datetime" && !a.local) {
        dates = true;
        return "Date";
      }
      return a.k === "bool"
        ? "Bool"
        : a.k === "int" || a.k === "long"
          ? "Int"
          : a.k === "float"
            ? "Double"
            : a.k === "uuid"
              ? "UUID"
              : "String";
    },
    arr: (t) => `[${t}]`,
    get unknown() {
      json = true;
      return "JSONValue";
    },
    nul: (t) => `${t}?`,
  };
  const nameOf = (key: string) => startable(camel(key), "_", "field");
  const out = n.decls.map((d) => {
    const fs = fieldsOf(d, o, nameOf, (s) => (SWIFT_KEYWORDS.has(s) ? `\`${s}\`` : s));
    const rows = fs.map((f) => {
      const note = mixedNote(f.ty);
      return `    ${vis}${o.readonly ? "let" : "var"} ${f.name}: ${core(f.ty, SW)}${f.optional || f.nullable ? "?" : ""}${note ? ` // ${note}` : ""}`;
    });
    const keys = fs.some((f) => f.name.replace(/`/g, "") !== f.key)
      ? `\n\n    enum CodingKeys: String, CodingKey {\n${fs.map((f) => `        case ${f.name}${f.name.replace(/`/g, "") !== f.key ? ` = ${q(f.key).replace(/\\u([0-9a-f]{4})/g, "\\u{$1}")}` : ""}`).join("\n")}\n    }`
      : "";
    return rows.length
      ? `${vis}struct ${d.name}: Codable {\n${rows.join("\n")}${keys}\n}`
      : `${vis}struct ${d.name}: Codable {}`;
  });
  if (n.alias) out.unshift(`${vis}typealias ${n.alias} = ${full(n.root, SW)}`);
  return blocks([
    `import Foundation${dates ? "\n\n// The dates here are read with: decoder.dateDecodingStrategy = .iso8601" : ""}`,
    ...out,
    json ? SWIFT_JSON(vis) : "",
  ]);
}
