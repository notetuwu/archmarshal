// The snippets that come with the editor, in sets (JavaScript and TypeScript, React, Python…) that each go with some
// languages, in VS Code's format (what's typed, what's put in, what it is). The JavaScript and TypeScript ones have
// the prefixes VS Code's own have ("function", "for", "trycatch", "settimeout", "#region"…), so the same keys give
// the same code; some have a second, shorter prefix of ours as well. A tab in a body is one step of the file's own
// indentation. A set, or one snippet of it, can be switched off (Settings → Code editor → Snippets → Built in).
import i18n from "i18next";

export interface SnippetDef {
  /** What's typed to get it. */
  prefix: string;
  /** What's put in, with its tab stops ($1, ${1:name}, $0). */
  body: string;
  /** What it is. A built-in one's is a key of the codeTools texts: `describe` gives the words. */
  description: string;
  /** Where it's from: the editor, the person's own, the folder's .vscode, or a pack from Open VSX. */
  from: "built-in" | "yours" | "folder" | "pack";
  /** The name it has in its file (the person's own and the folder's). */
  name?: string;
  /** A built-in one's set and its own id in it ("js:function"), by which it's switched off. */
  set?: string;
  id?: string;
  /** All its prefixes (a built-in one may have two). */
  prefixes?: string[];
  /** The pack it's from. */
  pack?: { id: string; title: string };
}

type Rows = [prefix: string | string[], description: string, body: string][];

const JS: Rows = [
  ["function", "snippetDesc.js.function", "function ${1:name}(${2:params}) {\n\t$TM_SELECTED_TEXT$0\n}"],
  [
    ["async function", "afunction"],
    "snippetDesc.js.asyncFunction",
    "async function ${1:name}(${2:params}) {\n\t$TM_SELECTED_TEXT$0\n}",
  ],
  ["arrow", "snippetDesc.js.arrow", "const ${1:name} = (${2:params}) => {\n\t$0\n};"],
  ["aarrow", "snippetDesc.js.aarrow", "const ${1:name} = async (${2:params}) => {\n\t$0\n};"],
  ["async arrow function", "snippetDesc.js.asyncArrowFunction", "async (${1:params}) => {\n\t$TM_SELECTED_TEXT$0\n}"],
  ["iife", "snippetDesc.js.iife", "(function () {\n\t$0\n})();"],
  [
    "for",
    "snippetDesc.js.for",
    "for (let ${1:index} = 0; ${1:index} < ${2:array}.length; ${1:index}++) {\n\tconst ${3:element} = ${2:array}[${1:index}];\n\t$TM_SELECTED_TEXT$0\n}",
  ],
  ["forof", "snippetDesc.js.forof", "for (const ${1:element} of ${2:object}) {\n\t$TM_SELECTED_TEXT$0\n}"],
  [
    "forin",
    "snippetDesc.js.forin",
    "for (const ${1:key} in ${2:object}) {\n\tif (Object.hasOwn(${2:object}, ${1:key})) {\n\t\tconst ${3:element} = ${2:object}[${1:key}];\n\t\t$TM_SELECTED_TEXT$0\n\t}\n}",
  ],
  ["foreach", "snippetDesc.js.foreach", "${1:array}.forEach((${2:element}) => {\n\t$TM_SELECTED_TEXT$0\n});"],
  [
    ["forawaitof", "forawait"],
    "snippetDesc.js.forawaitof",
    "for await (const ${1:element} of ${2:object}) {\n\t$TM_SELECTED_TEXT$0\n}",
  ],
  ["map", "snippetDesc.js.map", "${1:array}.map((${2:item}) => $0)"],
  ["filter", "snippetDesc.js.filter", "${1:array}.filter((${2:item}) => $0)"],
  ["reduce", "snippetDesc.js.reduce", "${1:array}.reduce((${2:sum}, ${3:item}) => $0, ${4:0})"],
  ["if", "snippetDesc.js.if", "if (${1:condition}) {\n\t$TM_SELECTED_TEXT$0\n}"],
  ["ifelse", "snippetDesc.js.ifelse", "if (${1:condition}) {\n\t$TM_SELECTED_TEXT$2\n} else {\n\t$0\n}"],
  ["else", "snippetDesc.js.else", "else {\n\t$0\n}"],
  ["elseif", "snippetDesc.js.elseif", "else if (${1:condition}) {\n\t$0\n}"],
  ["ternary", "snippetDesc.js.ternary", "${1:condition} ? ${2:yes} : ${3:no}"],
  ["new", "snippetDesc.js.new", "const ${1:name} = new ${2:type}(${3:arguments});$0"],
  [
    "switch",
    "snippetDesc.js.switch",
    "switch (${1:key}) {\n\tcase ${2:value}:\n\t\t$0\n\t\tbreak;\n\n\tdefault:\n\t\tbreak;\n}",
  ],
  ["case", "snippetDesc.js.case", "case ${1:value}:\n\t$0\n\tbreak;"],
  ["while", "snippetDesc.js.while", "while (${1:condition}) {\n\t$TM_SELECTED_TEXT$0\n}"],
  ["dowhile", "snippetDesc.js.dowhile", "do {\n\t$TM_SELECTED_TEXT$0\n} while (${1:condition});"],
  [["trycatch", "try"], "snippetDesc.js.trycatch", "try {\n\t$TM_SELECTED_TEXT$0\n} catch (${1:error}) {\n\t\n}"],
  [
    "tryfinally",
    "snippetDesc.js.tryfinally",
    "try {\n\t$TM_SELECTED_TEXT$0\n} catch (${1:error}) {\n\t\n} finally {\n\t\n}",
  ],
  ["throw", "snippetDesc.js.throw", 'throw new Error("$1");$0'],
  ["class", "snippetDesc.js.class", "class ${1:Name} {\n\tconstructor(${2:params}) {\n\t\t$0\n\t}\n}"],
  [
    "classextends",
    "snippetDesc.js.classextends",
    "class ${1:Name} extends ${2:Base} {\n\tconstructor(${3:params}) {\n\t\tsuper(${3:params});\n\t\t$0\n\t}\n}",
  ],
  [["ctor", "constructor"], "snippetDesc.js.ctor", "constructor(${1:params}) {\n\t$0\n}"],
  ["method", "snippetDesc.js.method", "${1:name}(${2:params}) {\n\t$0\n}"],
  [["get", "getter"], "snippetDesc.js.get", "get ${1:name}() {\n\treturn $0;\n}"],
  [["set", "setter"], "snippetDesc.js.set", "set ${1:name}(${2:value}) {\n\t$0\n}"],
  ["import", "snippetDesc.js.import", 'import { $2 } from "${1:module}";$0'],
  ["importdefault", "snippetDesc.js.importdefault", 'import ${2:name} from "${1:module}";$0'],
  ["importall", "snippetDesc.js.importall", 'import * as ${2:name} from "${1:module}";$0'],
  ["dimport", "snippetDesc.js.dimport", 'const ${2:module} = await import("${1:module}");$0'],
  ["require", "snippetDesc.js.require", 'const ${2:name} = require("${1:module}");$0'],
  ["export", "snippetDesc.js.export", "export { $1 };$0"],
  ["exportdefault", "snippetDesc.js.exportdefault", "export default $1;$0"],
  ["exportfunction", "snippetDesc.js.exportfunction", "export function ${1:name}(${2:params}) {\n\t$0\n}"],
  ["exportconst", "snippetDesc.js.exportconst", "export const ${1:name} = $0;"],
  ["log", "snippetDesc.js.log", "console.log($1);$0"],
  ["warn", "snippetDesc.js.warn", "console.warn($1);$0"],
  ["error", "snippetDesc.js.error", "console.error($1);$0"],
  ["table", "snippetDesc.js.table", "console.table($1);$0"],
  [
    ["settimeout", "timeout"],
    "snippetDesc.js.settimeout",
    "setTimeout(() => {\n\t$TM_SELECTED_TEXT$0\n}, ${1:timeout});",
  ],
  [
    ["setinterval", "interval"],
    "snippetDesc.js.setinterval",
    "setInterval(() => {\n\t$TM_SELECTED_TEXT$0\n}, ${1:interval});",
  ],
  [
    ["newpromise", "promise"],
    "snippetDesc.js.newpromise",
    "new Promise((resolve, reject) => {\n\t$TM_SELECTED_TEXT$0\n})",
  ],
  ["then", "snippetDesc.js.then", ".then((${1:result}) => {\n\t$0\n})\n.catch((${2:error}) => {\n\t\n});"],
  ["await", "snippetDesc.js.await", "const ${1:result} = await ${2:promise};$0"],
  [
    "fetch",
    "snippetDesc.js.fetch",
    "const ${1:response} = await fetch(${2:url});\nif (!${1:response}.ok) throw new Error(`${3:It failed}: \\${${1:response}.status}`);\nconst ${4:data} = await ${1:response}.json();$0",
  ],
  ["destructure", "snippetDesc.js.destructure", "const { $2 } = ${1:object};$0"],
  ["json", "snippetDesc.js.json", "JSON.stringify(${1:value}, null, 2)"],
  ["listener", "snippetDesc.js.listener", '${1:document}.addEventListener("${2:click}", (${3:event}) => {\n\t$0\n});'],
  ["query", "snippetDesc.js.query", 'document.querySelector("${1:selector}")'],
  ["#region", "snippetDesc.js.hashRegion", "//#region $0"],
  ["#endregion", "snippetDesc.js.hashEndregion", "//#endregion"],
  ["region", "snippetDesc.js.region", "// #region ${1:name}\n$TM_SELECTED_TEXT$0\n// #endregion"],
  ["todo", "snippetDesc.js.todo", "// TODO: $0"],
  [
    "jsdoc",
    "snippetDesc.js.jsdoc",
    "/**\n * ${1:What it does.}\n * @param {${2:type}} ${3:name} ${4:What it is.}\n * @returns {${5:type}} ${6:What comes back.}\n */$0",
  ],
];

const TS: Rows = [
  ["interface", "snippetDesc.ts.interface", "interface ${1:Name} {\n\t$0\n}"],
  ["type", "snippetDesc.ts.type", "type ${1:Name} = $0;"],
  ["enum", "snippetDesc.ts.enum", "enum ${1:Name} {\n\t$0\n}"],
  ["namespace", "snippetDesc.ts.namespace", "namespace ${1:Name} {\n\t$0\n}"],
  ["importtype", "snippetDesc.ts.importtype", 'import type { $2 } from "${1:module}";$0'],
  ["exportinterface", "snippetDesc.ts.exportinterface", "export interface ${1:Name} {\n\t$0\n}"],
  ["exporttype", "snippetDesc.ts.exporttype", "export type ${1:Name} = $0;"],
  ["tfunction", "snippetDesc.ts.tfunction", "function ${1:name}(${2:param}: ${3:type}): ${4:void} {\n\t$0\n}"],
  ["generic", "snippetDesc.ts.generic", "function ${1:name}<${2:T}>(${3:value}: ${2:T}): ${2:T} {\n\t$0\n}"],
  [
    "guard",
    "snippetDesc.ts.guard",
    "function is${1:Name}(${2:value}: unknown): ${2:value} is ${1:Name} {\n\treturn $0;\n}",
  ],
  ["readonly", "snippetDesc.ts.readonly", "readonly ${1:name}: ${2:type};$0"],
  [["public method", "public"], "snippetDesc.ts.publicMethod", "public ${1:name}(${2:params}): ${3:void} {\n\t$0\n}"],
  [
    ["private method", "private"],
    "snippetDesc.ts.privateMethod",
    "private ${1:name}(${2:params}): ${3:void} {\n\t$0\n}",
  ],
  [
    "prop",
    "snippetDesc.ts.prop",
    "private _${1:value}: ${2:string};\npublic get ${1:value}(): ${2:string} {\n\treturn this._${1:value};\n}\npublic set ${1:value}(v: ${2:string}) {\n\tthis._${1:value} = v;\n}$0",
  ],
  ["ref", "snippetDesc.ts.ref", '/// <reference path="$1" />$0'],
  ["abstract", "snippetDesc.ts.abstract", "abstract class ${1:Name} {\n\t$0\n}"],
  ["record", "snippetDesc.ts.record", "Record<${1:string}, ${2:unknown}>"],
];

const REACT: Rows = [
  [
    "component",
    "snippetDesc.react.component",
    "export function ${1:${TM_FILENAME_BASE:Name}}(${2:props}) {\n\treturn (\n\t\t<${3:div}>\n\t\t\t$0\n\t\t</${3:div}>\n\t);\n}",
  ],
  ["usestate", "snippetDesc.react.usestate", "const [${1:value}, ${2:setValue}] = useState(${3:initial});$0"],
  ["useeffect", "snippetDesc.react.useeffect", "useEffect(() => {\n\t$0\n}, [${1:deps}]);"],
  ["usememo", "snippetDesc.react.usememo", "const ${1:value} = useMemo(() => $0, [${2:deps}]);"],
  [
    "usecallback",
    "snippetDesc.react.usecallback",
    "const ${1:handler} = useCallback((${2:params}) => {\n\t$0\n}, [${3:deps}]);",
  ],
  ["useref", "snippetDesc.react.useref", "const ${1:ref} = useRef${2:<${3:HTMLDivElement}>}(${4:null});$0"],
  ["usecontext", "snippetDesc.react.usecontext", "const ${1:value} = useContext(${2:Context});$0"],
  ["fragment", "snippetDesc.react.fragment", "<>\n\t$0\n</>"],
  ["classname", "snippetDesc.react.classname", 'className="$1"$0'],
];

const PY: Rows = [
  ["def", "snippetDesc.python.def", "def ${1:name}(${2:params}):\n\t${0:pass}"],
  ["adef", "snippetDesc.python.adef", "async def ${1:name}(${2:params}):\n\t${0:pass}"],
  ["lambda", "snippetDesc.python.lambda", "lambda ${1:x}: ${0:x}"],
  ["class", "snippetDesc.python.class", "class ${1:Name}:\n\tdef __init__(self, ${2:params}):\n\t\t${0:pass}"],
  [
    "classextends",
    "snippetDesc.python.classextends",
    "class ${1:Name}(${2:Base}):\n\tdef __init__(self, ${3:params}):\n\t\tsuper().__init__(${3:params})\n\t\t$0",
  ],
  ["dataclass", "snippetDesc.python.dataclass", "@dataclass\nclass ${1:Name}:\n\t${2:field}: ${3:str}$0"],
  ["init", "snippetDesc.python.init", "def __init__(self, ${1:params}):\n\t${0:pass}"],
  ["method", "snippetDesc.python.method", "def ${1:name}(self, ${2:params}):\n\t${0:pass}"],
  ["property", "snippetDesc.python.property", "@property\ndef ${1:name}(self):\n\treturn self._${1:name}$0"],
  ["staticmethod", "snippetDesc.python.staticmethod", "@staticmethod\ndef ${1:name}(${2:params}):\n\t${0:pass}"],
  ["classmethod", "snippetDesc.python.classmethod", "@classmethod\ndef ${1:name}(cls, ${2:params}):\n\t${0:pass}"],
  ["if", "snippetDesc.python.if", "if ${1:condition}:\n\t${0:pass}"],
  ["ifelse", "snippetDesc.python.ifelse", "if ${1:condition}:\n\t${2:pass}\nelse:\n\t${0:pass}"],
  ["elif", "snippetDesc.python.elif", "elif ${1:condition}:\n\t${0:pass}"],
  ["else", "snippetDesc.python.else", "else:\n\t${0:pass}"],
  ["for", "snippetDesc.python.for", "for ${1:item} in ${2:items}:\n\t${0:pass}"],
  ["forrange", "snippetDesc.python.forrange", "for ${1:i} in range(${2:n}):\n\t${0:pass}"],
  ["forenumerate", "snippetDesc.python.forenumerate", "for ${1:i}, ${2:item} in enumerate(${3:items}):\n\t${0:pass}"],
  ["while", "snippetDesc.python.while", "while ${1:condition}:\n\t${0:pass}"],
  ["try", "snippetDesc.python.try", "try:\n\t${1:pass}\nexcept ${2:Exception} as ${3:e}:\n\t${0:raise}"],
  [
    "tryfinally",
    "snippetDesc.python.tryfinally",
    "try:\n\t${1:pass}\nexcept ${2:Exception} as ${3:e}:\n\t${4:raise}\nfinally:\n\t${0:pass}",
  ],
  ["with", "snippetDesc.python.with", "with ${1:expression} as ${2:name}:\n\t${0:pass}"],
  [
    "withopen",
    "snippetDesc.python.withopen",
    'with open(${1:path}, "${2:r}", encoding="utf-8") as ${3:f}:\n\t${0:pass}',
  ],
  [
    "match",
    "snippetDesc.python.match",
    "match ${1:value}:\n\tcase ${2:pattern}:\n\t\t${3:pass}\n\tcase _:\n\t\t${0:pass}",
  ],
  ["main", "snippetDesc.python.main", 'if __name__ == "__main__":\n\t${0:main()}'],
  ["import", "snippetDesc.python.import", "import ${1:module}$0"],
  ["from", "snippetDesc.python.from", "from ${1:module} import ${2:name}$0"],
  ["print", "snippetDesc.python.print", "print($1)$0"],
  ["printf", "snippetDesc.python.printf", 'print(f"$1")$0'],
  ["listcomp", "snippetDesc.python.listcomp", "[${1:x} for ${2:x} in ${3:items}]$0"],
  ["dictcomp", "snippetDesc.python.dictcomp", "{${1:k}: ${2:v} for ${1:k}, ${2:v} in ${3:items}}$0"],
  ["raise", "snippetDesc.python.raise", 'raise ${1:ValueError}(${2:"message"})$0'],
  ["doc", "snippetDesc.python.doc", '"""${1:What it does.}"""$0'],
  ["todo", "snippetDesc.python.todo", "# TODO: $0"],
];

const HTML: Rows = [
  [
    "html5",
    "snippetDesc.html.html5",
    '<!DOCTYPE html>\n<html lang="${1:en}">\n<head>\n\t<meta charset="UTF-8">\n\t<meta name="viewport" content="width=device-width, initial-scale=1.0">\n\t<title>${2:Title}</title>\n</head>\n<body>\n\t$0\n</body>\n</html>',
  ],
  ["div", "snippetDesc.html.div", '<div${1: class="$2"}>\n\t$0\n</div>'],
  ["a", "snippetDesc.html.a", '<a href="${1:#}">${2:text}</a>$0'],
  ["img", "snippetDesc.html.img", '<img src="${1:file}" alt="${2:what it shows}">$0'],
  ["link", "snippetDesc.html.link", '<link rel="stylesheet" href="${1:style.css}">$0'],
  ["script", "snippetDesc.html.script", '<script src="${1:script.js}"></script>$0'],
  ["scriptmodule", "snippetDesc.html.scriptmodule", '<script type="module" src="${1:main.js}"></script>$0'],
  ["style", "snippetDesc.html.style", "<style>\n\t$0\n</style>"],
  ["meta", "snippetDesc.html.meta", '<meta name="${1:description}" content="${2:text}">$0'],
  ["ul", "snippetDesc.html.ul", "<ul>\n\t<li>$1</li>\n\t<li>$0</li>\n</ul>"],
  ["ol", "snippetDesc.html.ol", "<ol>\n\t<li>$1</li>\n\t<li>$0</li>\n</ol>"],
  ["li", "snippetDesc.html.li", "<li>$1</li>$0"],
  [
    "table",
    "snippetDesc.html.table",
    "<table>\n\t<thead>\n\t\t<tr>\n\t\t\t<th>${1:Heading}</th>\n\t\t</tr>\n\t</thead>\n\t<tbody>\n\t\t<tr>\n\t\t\t<td>$0</td>\n\t\t</tr>\n\t</tbody>\n</table>",
  ],
  ["form", "snippetDesc.html.form", '<form action="${1:#}" method="${2:post}">\n\t$0\n</form>'],
  ["input", "snippetDesc.html.input", '<input type="${1:text}" name="${2:name}" id="${2:name}">$0'],
  ["label", "snippetDesc.html.label", '<label for="${1:name}">${2:text}</label>$0'],
  ["button", "snippetDesc.html.button", '<button type="${1:button}">${2:text}</button>$0'],
  [
    "select",
    "snippetDesc.html.select",
    '<select name="${1:name}" id="${1:name}">\n\t<option value="${2:value}">${3:text}</option>$0\n</select>',
  ],
  ["textarea", "snippetDesc.html.textarea", '<textarea name="${1:name}" id="${1:name}" rows="${2:4}">$0</textarea>'],
  ["section", "snippetDesc.html.section", "<section>\n\t$0\n</section>"],
  ["nav", "snippetDesc.html.nav", "<nav>\n\t$0\n</nav>"],
  ["header", "snippetDesc.html.header", "<header>\n\t$0\n</header>"],
  ["footer", "snippetDesc.html.footer", "<footer>\n\t$0\n</footer>"],
  ["main", "snippetDesc.html.main", "<main>\n\t$0\n</main>"],
  ["span", "snippetDesc.html.span", '<span${1: class="$2"}>$0</span>'],
  ["p", "snippetDesc.html.p", "<p>$0</p>"],
  ["h1", "snippetDesc.html.h1", "<h1>$1</h1>$0"],
  ["h2", "snippetDesc.html.h2", "<h2>$1</h2>$0"],
  ["video", "snippetDesc.html.video", '<video src="${1:file}" controls>$0</video>'],
  ["comment", "snippetDesc.html.comment", "<!-- $1 -->$0"],
];

const CSS: Rows = [
  ["rule", "snippetDesc.css.rule", "${1:selector} {\n\t$0\n}"],
  ["media", "snippetDesc.css.media", "@media (${1:max-width}: ${2:900px}) {\n\t$0\n}"],
  ["dark", "snippetDesc.css.dark", "@media (prefers-color-scheme: dark) {\n\t$0\n}"],
  ["container", "snippetDesc.css.container", "@container (${1:min-width}: ${2:400px}) {\n\t$0\n}"],
  ["supports", "snippetDesc.css.supports", "@supports (${1:property}: ${2:value}) {\n\t$0\n}"],
  ["import", "snippetDesc.css.import", '@import url("${1:file.css}");$0'],
  [
    "fontface",
    "snippetDesc.css.fontface",
    '@font-face {\n\tfont-family: "${1:Name}";\n\tsrc: url("${2:file.woff2}") format("woff2");\n\tfont-display: swap;\n}$0',
  ],
  ["keyframes", "snippetDesc.css.keyframes", "@keyframes ${1:name} {\n\tfrom {\n\t\t$2\n\t}\n\tto {\n\t\t$0\n\t}\n}"],
  ["var", "snippetDesc.css.var", "var(--${1:name})$0"],
  ["root", "snippetDesc.css.root", ":root {\n\t--${1:name}: ${2:value};$0\n}"],
  ["flex", "snippetDesc.css.flex", "display: flex;\nalign-items: ${1:center};\ngap: ${2:8px};$0"],
  ["flexcol", "snippetDesc.css.flexcol", "display: flex;\nflex-direction: column;\ngap: ${1:8px};$0"],
  [
    "grid",
    "snippetDesc.css.grid",
    "display: grid;\ngrid-template-columns: ${1:repeat(${2:3}, minmax(0, 1fr))};\ngap: ${3:12px};$0",
  ],
  ["center", "snippetDesc.css.center", "display: grid;\nplace-items: center;$0"],
  ["ellipsis", "snippetDesc.css.ellipsis", "overflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;$0"],
  ["transition", "snippetDesc.css.transition", "transition: ${1:all} ${2:.2s} ${3:ease};$0"],
  ["shadow", "snippetDesc.css.shadow", "box-shadow: ${1:0} ${2:2px} ${3:8px} ${4:rgb(0 0 0 / .2)};$0"],
  ["absolute", "snippetDesc.css.absolute", "position: absolute;\ninset: ${1:0};$0"],
  ["mix", "snippetDesc.css.mix", "color-mix(in srgb, ${1:colour} ${2:50%}, ${3:transparent})$0"],
  ["comment", "snippetDesc.css.comment", "/* $1 */$0"],
];

const RUST: Rows = [
  ["fn", "snippetDesc.rust.fn", "fn ${1:name}(${2:params}) ${3:-> ${4:Type} }{\n\t$0\n}"],
  ["pubfn", "snippetDesc.rust.pubfn", "pub fn ${1:name}(${2:params}) ${3:-> ${4:Type} }{\n\t$0\n}"],
  ["main", "snippetDesc.rust.main", "fn main() {\n\t$0\n}"],
  ["struct", "snippetDesc.rust.struct", "struct ${1:Name} {\n\t${2:field}: ${3:Type},$0\n}"],
  ["enum", "snippetDesc.rust.enum", "enum ${1:Name} {\n\t${2:Variant},$0\n}"],
  ["impl", "snippetDesc.rust.impl", "impl ${1:Type} {\n\t$0\n}"],
  ["impltrait", "snippetDesc.rust.impltrait", "impl ${1:Trait} for ${2:Type} {\n\t$0\n}"],
  ["trait", "snippetDesc.rust.trait", "trait ${1:Name} {\n\t$0\n}"],
  ["let", "snippetDesc.rust.let", "let ${1:name} = $0;"],
  ["letmut", "snippetDesc.rust.letmut", "let mut ${1:name} = $0;"],
  ["if", "snippetDesc.rust.if", "if ${1:condition} {\n\t$0\n}"],
  ["ifelse", "snippetDesc.rust.ifelse", "if ${1:condition} {\n\t$2\n} else {\n\t$0\n}"],
  ["iflet", "snippetDesc.rust.iflet", "if let ${1:Some(${2:value})} = ${3:option} {\n\t$0\n}"],
  ["match", "snippetDesc.rust.match", "match ${1:value} {\n\t${2:pattern} => ${3:result},\n\t_ => ${0:todo!()},\n}"],
  ["for", "snippetDesc.rust.for", "for ${1:item} in ${2:iter} {\n\t$0\n}"],
  ["while", "snippetDesc.rust.while", "while ${1:condition} {\n\t$0\n}"],
  ["whilelet", "snippetDesc.rust.whilelet", "while let ${1:Some(${2:value})} = ${3:iter.next()} {\n\t$0\n}"],
  ["loop", "snippetDesc.rust.loop", "loop {\n\t$0\n}"],
  ["println", "snippetDesc.rust.println", 'println!("${1:{\\}}", $2);$0'],
  ["format", "snippetDesc.rust.format", 'format!("${1:{\\}}", $2)$0'],
  ["derive", "snippetDesc.rust.derive", "#[derive(${1:Debug, Clone})]$0"],
  ["test", "snippetDesc.rust.test", "#[test]\nfn ${1:name}() {\n\t$0\n}"],
  [
    "modtests",
    "snippetDesc.rust.modtests",
    "#[cfg(test)]\nmod tests {\n\tuse super::*;\n\n\t#[test]\n\tfn ${1:name}() {\n\t\t$0\n\t}\n}",
  ],
  ["use", "snippetDesc.rust.use", "use ${1:std::collections::HashMap};$0"],
  ["closure", "snippetDesc.rust.closure", "|${1:x}| ${0:x}"],
  ["todo", "snippetDesc.rust.todo", "// TODO: $0"],
];

const GO: Rows = [
  ["func", "snippetDesc.go.func", "func ${1:name}(${2:params}) ${3:error} {\n\t$0\n}"],
  ["method", "snippetDesc.go.method", "func (${1:r} ${2:*Type}) ${3:name}(${4:params}) ${5:error} {\n\t$0\n}"],
  ["main", "snippetDesc.go.main", "func main() {\n\t$0\n}"],
  ["package", "snippetDesc.go.package", "package ${1:main}$0"],
  ["import", "snippetDesc.go.import", 'import (\n\t"${1:fmt}"$0\n)'],
  ["struct", "snippetDesc.go.struct", "type ${1:Name} struct {\n\t${2:Field} ${3:string}$0\n}"],
  ["interface", "snippetDesc.go.interface", "type ${1:Name} interface {\n\t$0\n}"],
  ["if", "snippetDesc.go.if", "if ${1:condition} {\n\t$0\n}"],
  ["ifelse", "snippetDesc.go.ifelse", "if ${1:condition} {\n\t$2\n} else {\n\t$0\n}"],
  ["iferr", "snippetDesc.go.iferr", "if err != nil {\n\t${1:return err}$0\n}"],
  ["for", "snippetDesc.go.for", "for ${1:i} := 0; ${1:i} < ${2:n}; ${1:i}++ {\n\t$0\n}"],
  ["forrange", "snippetDesc.go.forrange", "for ${1:i}, ${2:item} := range ${3:items} {\n\t$0\n}"],
  ["switch", "snippetDesc.go.switch", "switch ${1:value} {\ncase ${2:x}:\n\t$0\ndefault:\n}"],
  ["select", "snippetDesc.go.select", "select {\ncase ${1:v} := <-${2:ch}:\n\t$0\ndefault:\n}"],
  ["goroutine", "snippetDesc.go.goroutine", "go func() {\n\t$0\n}()"],
  ["defer", "snippetDesc.go.defer", "defer ${1:f.Close()}$0"],
  ["make", "snippetDesc.go.make", "make(${1:[]string}, ${2:0})$0"],
  ["println", "snippetDesc.go.println", "fmt.Println($1)$0"],
  ["printf", "snippetDesc.go.printf", 'fmt.Printf("${1:%v}\\n", $2)$0'],
  ["errorf", "snippetDesc.go.errorf", 'fmt.Errorf("${1:what failed}: %w", ${2:err})$0'],
  ["test", "snippetDesc.go.test", "func Test${1:Name}(t *testing.T) {\n\t$0\n}"],
  ["todo", "snippetDesc.go.todo", "// TODO: $0"],
];

const C: Rows = [
  ["include", "snippetDesc.c.include", "#include <${1:stdio.h}>$0"],
  ["main", "snippetDesc.c.main", "int main(int argc, char *argv[]) {\n\t$0\n\treturn 0;\n}"],
  ["for", "snippetDesc.c.for", "for (${1:int} ${2:i} = 0; ${2:i} < ${3:n}; ${2:i}++) {\n\t$0\n}"],
  ["while", "snippetDesc.c.while", "while (${1:condition}) {\n\t$0\n}"],
  ["dowhile", "snippetDesc.c.dowhile", "do {\n\t$0\n} while (${1:condition});"],
  ["if", "snippetDesc.c.if", "if (${1:condition}) {\n\t$0\n}"],
  ["ifelse", "snippetDesc.c.ifelse", "if (${1:condition}) {\n\t$2\n} else {\n\t$0\n}"],
  [
    "switch",
    "snippetDesc.c.switch",
    "switch (${1:value}) {\n\tcase ${2:x}:\n\t\t$0\n\t\tbreak;\n\tdefault:\n\t\tbreak;\n}",
  ],
  ["struct", "snippetDesc.c.struct", "struct ${1:Name} {\n\t$0\n};"],
  ["guard", "snippetDesc.c.guard", "#ifndef ${1:NAME_H}\n#define ${1:NAME_H}\n\n$0\n\n#endif"],
  ["printf", "snippetDesc.c.printf", 'printf("${1:%d}\\n", $2);$0'],
];
const CPP: Rows = [
  ["class", "snippetDesc.cpp.class", "class ${1:Name} {\npublic:\n\t${1:Name}(${2:params});\n\t$0\n};"],
  ["namespace", "snippetDesc.cpp.namespace", "namespace ${1:name} {\n\t$0\n}"],
  ["forrange", "snippetDesc.cpp.forrange", "for (${1:const auto&} ${2:item} : ${3:items}) {\n\t$0\n}"],
  ["cout", "snippetDesc.cpp.cout", "std::cout << $1 << std::endl;$0"],
  ["try", "snippetDesc.cpp.try", "try {\n\t$0\n} catch (const ${1:std::exception}& ${2:e}) {\n\t\n}"],
  ["template", "snippetDesc.cpp.template", "template <typename ${1:T}>$0"],
  ["lambda", "snippetDesc.cpp.lambda", "[${1:&}](${2:params}) {\n\t$0\n}"],
];

const JSON_: Rows = [
  ["pair", "snippetDesc.json.pair", '"${1:name}": ${2:"value"}$0'],
  ["object", "snippetDesc.json.object", '"${1:name}": {\n\t$0\n}'],
  ["array", "snippetDesc.json.array", '"${1:name}": [\n\t$0\n]'],
];

const MD: Rows = [
  ["link", "snippetDesc.markdown.link", "[${1:text}](${2:address})$0"],
  ["image", "snippetDesc.markdown.image", "![${1:what it shows}](${2:file})$0"],
  ["code", "snippetDesc.markdown.code", "```${1:language}\n$0\n```"],
  ["table", "snippetDesc.markdown.table", "| ${1:Column} | ${2:Column} |\n| --- | --- |\n| $3 | $0 |"],
  ["task", "snippetDesc.markdown.task", "- [ ] $0"],
  ["details", "snippetDesc.markdown.details", "<details>\n<summary>${1:Title}</summary>\n\n$0\n\n</details>"],
];

const SHELL: Rows = [
  ["bash", "snippetDesc.shell.bash", "#!/usr/bin/env bash\nset -euo pipefail\n\n$0"],
  ["if", "snippetDesc.shell.if", "if [[ ${1:condition} ]]; then\n\t$0\nfi"],
  ["for", "snippetDesc.shell.for", "for ${1:item} in ${2:list}; do\n\t$0\ndone"],
  ["while", "snippetDesc.shell.while", "while ${1:condition}; do\n\t$0\ndone"],
  ["function", "snippetDesc.shell.function", "${1:name}() {\n\t$0\n}"],
  ["case", "snippetDesc.shell.case", "case ${1:value} in\n\t${2:pattern})\n\t\t$0\n\t\t;;\n\t*)\n\t\t;;\nesac"],
];

/** A set of built-in snippets: its id (kept when it's switched off), its name (a key of the codeTools texts: `setName`
 *  gives the words), and the languages it's for. */
export interface SnippetSet {
  id: string;
  name: string;
  langs: string[];
  list: SnippetDef[];
}
/** A snippet's description in the language shown. */
export const describe = (d: SnippetDef) =>
  d.from === "built-in" ? i18n.t(d.description, { ns: "codeTools" }) : d.description;
/** A built-in set's name in the language shown. */
export const setName = (s: SnippetSet) => i18n.t(s.name, { ns: "codeTools" });
/** Each snippet of a set, once for each prefix it has (all of them share the set's id for it: its first prefix). */
const set = (id: string, name: string, langs: string[], rows: Rows): SnippetSet => ({
  id,
  name,
  langs,
  list: rows.flatMap(([p, description, body]) => {
    const prefixes = Array.isArray(p) ? p : [p];
    return prefixes.map((prefix) => ({
      prefix,
      description,
      body,
      from: "built-in" as const,
      set: id,
      id: `${id}:${prefixes[0]}`,
      prefixes,
    }));
  }),
});
const JS_LANGS = ["javascript", "javascriptreact", "typescript", "typescriptreact"];
/** The built-in sets, in the order Settings shows them. */
export const SETS: SnippetSet[] = [
  set("js", "snippetSets.js", JS_LANGS, JS),
  set("ts", "snippetSets.ts", ["typescript", "typescriptreact"], TS),
  set("react", "snippetSets.react", ["javascriptreact", "typescriptreact"], REACT),
  set("python", "snippetSets.python", ["python"], PY),
  set("html", "snippetSets.html", ["html"], HTML),
  set("css", "snippetSets.css", ["css", "scss", "less"], CSS),
  set("rust", "snippetSets.rust", ["rust"], RUST),
  set("go", "snippetSets.go", ["go"], GO),
  set("c", "snippetSets.c", ["c", "cpp"], C),
  set("cpp", "snippetSets.cpp", ["cpp"], CPP),
  set("json", "snippetSets.json", ["json", "jsonc"], JSON_),
  set("markdown", "snippetSets.markdown", ["markdown"], MD),
  set("shell", "snippetSets.shell", ["shellscript"], SHELL),
];
/** How many snippets a set has (not counting a second prefix twice). */
export const sizeOf = (s: SnippetSet) => new Set(s.list.map((d) => d.id)).size;

/** The built-in snippets of each language, by its name as VS Code and the language servers have it. */
export const BUILT_IN: Record<string, SnippetDef[]> = {};
for (const s of SETS) for (const l of s.langs) (BUILT_IN[l] ||= []).push(...s.list);

/** Prefixes that are a statement's keyword in some language ("function", "for", "def"…). Where the list has the keyword
 *  itself, a snippet with that prefix is put first and the bare keyword right under it (completion.ts). */
export const KEYWORD_PREFIXES = new Set([
  "function",
  "for",
  "if",
  "while",
  "switch",
  "try",
  "class",
  "import",
  "do",
  "else",
  "elif",
  "def",
  "with",
  "match",
  "fn",
  "func",
  "struct",
  "enum",
  "interface",
  "type",
  "impl",
  "trait",
  "loop",
  "namespace",
  "throw",
  "raise",
  "export",
  "package",
  "select",
  "defer",
  "lambda",
  "case",
  "from",
  "let",
]);

/** A file's language by its name's ending ("" for one without snippets of its own). */
const BY_EXT: Record<string, string> = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascriptreact",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescriptreact",
  py: "python",
  pyi: "python",
  html: "html",
  htm: "html",
  vue: "vue",
  svelte: "svelte",
  css: "css",
  scss: "scss",
  less: "less",
  rs: "rust",
  go: "go",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  hxx: "cpp",
  json: "json",
  jsonc: "jsonc",
  md: "markdown",
  markdown: "markdown",
  sh: "shellscript",
  bash: "shellscript",
  zsh: "shellscript",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  xml: "xml",
  svg: "xml",
  java: "java",
  cs: "csharp",
  php: "php",
  rb: "ruby",
  swift: "swift",
  kt: "kotlin",
  lua: "lua",
  sql: "sql",
  ps1: "powershell",
  bat: "bat",
  dart: "dart",
  zig: "zig",
};
export const languageOf = (path: string) => BY_EXT[(/\.([^./\\]+)$/.exec(path)?.[1] || "").toLowerCase()] || "";
/** The languages a snippet can be kept to, for picking (Settings → Snippets). */
export const LANGUAGES = [...new Set(Object.values(BY_EXT))].sort();
