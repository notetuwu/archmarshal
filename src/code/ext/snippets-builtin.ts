// The snippets that come with the editor, in sets (JavaScript and TypeScript, React, Python…) that each go with some
// languages, in VS Code's format (what's typed, what's put in, what it is). The JavaScript and TypeScript ones have
// the prefixes VS Code's own have ("function", "for", "trycatch", "settimeout", "#region"…), so the same keys give
// the same code; some have a second, shorter prefix of ours as well. A tab in a body is one step of the file's own
// indentation. A set, or one snippet of it, can be switched off (Settings → Code editor → Snippets → Built in).
export interface SnippetDef {
  /** What's typed to get it. */
  prefix: string;
  /** What's put in, with its tab stops ($1, ${1:name}, $0). */
  body: string;
  description: string;
  /** Where it's from: the editor, the person's own, the folder's .vscode, or a pack from Open VSX. */
  from: "built-in" | "yours" | "folder" | "pack";
  /** The name it has in its file (the person's own and the folder's). */
  name?: string;
  /** A built-in one's set and its own id in it ("js:function"), by which it's switched off. */
  set?: string; id?: string;
  /** All its prefixes (a built-in one may have two). */
  prefixes?: string[];
  /** The pack it's from. */
  pack?: { id: string; title: string };
}

type Rows = [prefix: string | string[], description: string, body: string][];

const JS: Rows = [
  ["function", "Function statement", "function ${1:name}(${2:params}) {\n\t$TM_SELECTED_TEXT$0\n}"],
  [["async function", "afunction"], "Async function statement", "async function ${1:name}(${2:params}) {\n\t$TM_SELECTED_TEXT$0\n}"],
  ["arrow", "Arrow function", "const ${1:name} = (${2:params}) => {\n\t$0\n};"],
  ["aarrow", "Async arrow function", "const ${1:name} = async (${2:params}) => {\n\t$0\n};"],
  ["async arrow function", "Async function expression", "async (${1:params}) => {\n\t$TM_SELECTED_TEXT$0\n}"],
  ["iife", "Function that runs at once", "(function () {\n\t$0\n})();"],
  ["for", "For loop", "for (let ${1:index} = 0; ${1:index} < ${2:array}.length; ${1:index}++) {\n\tconst ${3:element} = ${2:array}[${1:index}];\n\t$TM_SELECTED_TEXT$0\n}"],
  ["forof", "For…of loop", "for (const ${1:element} of ${2:object}) {\n\t$TM_SELECTED_TEXT$0\n}"],
  ["forin", "For…in loop", "for (const ${1:key} in ${2:object}) {\n\tif (Object.hasOwn(${2:object}, ${1:key})) {\n\t\tconst ${3:element} = ${2:object}[${1:key}];\n\t\t$TM_SELECTED_TEXT$0\n\t}\n}"],
  ["foreach", "For-each loop", "${1:array}.forEach((${2:element}) => {\n\t$TM_SELECTED_TEXT$0\n});"],
  [["forawaitof", "forawait"], "For await…of loop", "for await (const ${1:element} of ${2:object}) {\n\t$TM_SELECTED_TEXT$0\n}"],
  ["map", "map with an arrow function", "${1:array}.map((${2:item}) => $0)"],
  ["filter", "filter with an arrow function", "${1:array}.filter((${2:item}) => $0)"],
  ["reduce", "reduce with an arrow function", "${1:array}.reduce((${2:sum}, ${3:item}) => $0, ${4:0})"],
  ["if", "If statement", "if (${1:condition}) {\n\t$TM_SELECTED_TEXT$0\n}"],
  ["ifelse", "If…else statement", "if (${1:condition}) {\n\t$TM_SELECTED_TEXT$2\n} else {\n\t$0\n}"],
  ["else", "Else", "else {\n\t$0\n}"],
  ["elseif", "Else if", "else if (${1:condition}) {\n\t$0\n}"],
  ["ternary", "One of two values", "${1:condition} ? ${2:yes} : ${3:no}"],
  ["new", "New statement", "const ${1:name} = new ${2:type}(${3:arguments});$0"],
  ["switch", "Switch statement", "switch (${1:key}) {\n\tcase ${2:value}:\n\t\t$0\n\t\tbreak;\n\n\tdefault:\n\t\tbreak;\n}"],
  ["case", "Case of a switch", "case ${1:value}:\n\t$0\n\tbreak;"],
  ["while", "While statement", "while (${1:condition}) {\n\t$TM_SELECTED_TEXT$0\n}"],
  ["dowhile", "Do…while statement", "do {\n\t$TM_SELECTED_TEXT$0\n} while (${1:condition});"],
  [["trycatch", "try"], "Try…catch statement", "try {\n\t$TM_SELECTED_TEXT$0\n} catch (${1:error}) {\n\t\n}"],
  ["tryfinally", "Try, catch and finally", "try {\n\t$TM_SELECTED_TEXT$0\n} catch (${1:error}) {\n\t\n} finally {\n\t\n}"],
  ["throw", "Throw an error", "throw new Error(\"$1\");$0"],
  ["class", "Class definition", "class ${1:Name} {\n\tconstructor(${2:params}) {\n\t\t$0\n\t}\n}"],
  ["classextends", "Class that extends another", "class ${1:Name} extends ${2:Base} {\n\tconstructor(${3:params}) {\n\t\tsuper(${3:params});\n\t\t$0\n\t}\n}"],
  [["ctor", "constructor"], "Constructor", "constructor(${1:params}) {\n\t$0\n}"],
  ["method", "Method definition", "${1:name}(${2:params}) {\n\t$0\n}"],
  [["get", "getter"], "Property getter", "get ${1:name}() {\n\treturn $0;\n}"],
  [["set", "setter"], "Property setter", "set ${1:name}(${2:value}) {\n\t$0\n}"],
  ["import", "Import statement", "import { $2 } from \"${1:module}\";$0"],
  ["importdefault", "Import a module's default", "import ${2:name} from \"${1:module}\";$0"],
  ["importall", "Import a whole module", "import * as ${2:name} from \"${1:module}\";$0"],
  ["dimport", "Import when needed", "const ${2:module} = await import(\"${1:module}\");$0"],
  ["require", "Require a module", "const ${2:name} = require(\"${1:module}\");$0"],
  ["export", "Export names", "export { $1 };$0"],
  ["exportdefault", "Export as the default", "export default $1;$0"],
  ["exportfunction", "Exported function", "export function ${1:name}(${2:params}) {\n\t$0\n}"],
  ["exportconst", "Exported constant", "export const ${1:name} = $0;"],
  ["log", "Log to the console", "console.log($1);$0"],
  ["warn", "Log a warning to the console", "console.warn($1);$0"],
  ["error", "Log an error to the console", "console.error($1);$0"],
  ["table", "Log as a table", "console.table($1);$0"],
  [["settimeout", "timeout"], "Set timeout function", "setTimeout(() => {\n\t$TM_SELECTED_TEXT$0\n}, ${1:timeout});"],
  [["setinterval", "interval"], "Set interval function", "setInterval(() => {\n\t$TM_SELECTED_TEXT$0\n}, ${1:interval});"],
  [["newpromise", "promise"], "New promise", "new Promise((resolve, reject) => {\n\t$TM_SELECTED_TEXT$0\n})"],
  ["then", "Then and catch", ".then((${1:result}) => {\n\t$0\n})\n.catch((${2:error}) => {\n\t\n});"],
  ["await", "Await a value", "const ${1:result} = await ${2:promise};$0"],
  ["fetch", "Fetch JSON", "const ${1:response} = await fetch(${2:url});\nif (!${1:response}.ok) throw new Error(`${3:It failed}: \\${${1:response}.status}`);\nconst ${4:data} = await ${1:response}.json();$0"],
  ["destructure", "Take names out of an object", "const { $2 } = ${1:object};$0"],
  ["json", "Text from a value, as JSON", "JSON.stringify(${1:value}, null, 2)"],
  ["listener", "Listen to an event", "${1:document}.addEventListener(\"${2:click}\", (${3:event}) => {\n\t$0\n});"],
  ["query", "Find an element", "document.querySelector(\"${1:selector}\")"],
  ["#region", "Folding region start", "//#region $0"],
  ["#endregion", "Folding region end", "//#endregion"],
  ["region", "Folding region", "// #region ${1:name}\n$TM_SELECTED_TEXT$0\n// #endregion"],
  ["todo", "A to-do note", "// TODO: $0"],
  ["jsdoc", "Documentation comment", "/**\n * ${1:What it does.}\n * @param {${2:type}} ${3:name} ${4:What it is.}\n * @returns {${5:type}} ${6:What comes back.}\n */$0"],
];

const TS: Rows = [
  ["interface", "Interface", "interface ${1:Name} {\n\t$0\n}"],
  ["type", "Type", "type ${1:Name} = $0;"],
  ["enum", "Enum", "enum ${1:Name} {\n\t$0\n}"],
  ["namespace", "Namespace", "namespace ${1:Name} {\n\t$0\n}"],
  ["importtype", "Import types from a module", "import type { $2 } from \"${1:module}\";$0"],
  ["exportinterface", "Exported interface", "export interface ${1:Name} {\n\t$0\n}"],
  ["exporttype", "Exported type", "export type ${1:Name} = $0;"],
  ["tfunction", "Function with types", "function ${1:name}(${2:param}: ${3:type}): ${4:void} {\n\t$0\n}"],
  ["generic", "Function with a type parameter", "function ${1:name}<${2:T}>(${3:value}: ${2:T}): ${2:T} {\n\t$0\n}"],
  ["guard", "Type guard", "function is${1:Name}(${2:value}: unknown): ${2:value} is ${1:Name} {\n\treturn $0;\n}"],
  ["readonly", "Read-only property", "readonly ${1:name}: ${2:type};$0"],
  [["public method", "public"], "Public method definition", "public ${1:name}(${2:params}): ${3:void} {\n\t$0\n}"],
  [["private method", "private"], "Private method definition", "private ${1:name}(${2:params}): ${3:void} {\n\t$0\n}"],
  ["prop", "Define a full property", "private _${1:value}: ${2:string};\npublic get ${1:value}(): ${2:string} {\n\treturn this._${1:value};\n}\npublic set ${1:value}(v: ${2:string}) {\n\tthis._${1:value} = v;\n}$0"],
  ["ref", "Triple-slash reference", "/// <reference path=\"$1\" />$0"],
  ["abstract", "Abstract class", "abstract class ${1:Name} {\n\t$0\n}"],
  ["record", "Record type", "Record<${1:string}, ${2:unknown}>"],
];

const REACT: Rows = [
  ["component", "React component", "export function ${1:${TM_FILENAME_BASE:Name}}(${2:props}) {\n\treturn (\n\t\t<${3:div}>\n\t\t\t$0\n\t\t</${3:div}>\n\t);\n}"],
  ["usestate", "State", "const [${1:value}, ${2:setValue}] = useState(${3:initial});$0"],
  ["useeffect", "Effect", "useEffect(() => {\n\t$0\n}, [${1:deps}]);"],
  ["usememo", "Remembered value", "const ${1:value} = useMemo(() => $0, [${2:deps}]);"],
  ["usecallback", "Remembered function", "const ${1:handler} = useCallback((${2:params}) => {\n\t$0\n}, [${3:deps}]);"],
  ["useref", "Ref", "const ${1:ref} = useRef${2:<${3:HTMLDivElement}>}(${4:null});$0"],
  ["usecontext", "Context", "const ${1:value} = useContext(${2:Context});$0"],
  ["fragment", "Fragment", "<>\n\t$0\n</>"],
  ["classname", "className", "className=\"$1\"$0"],
];

const PY: Rows = [
  ["def", "Function definition", "def ${1:name}(${2:params}):\n\t${0:pass}"],
  ["adef", "Async function definition", "async def ${1:name}(${2:params}):\n\t${0:pass}"],
  ["lambda", "Lambda", "lambda ${1:x}: ${0:x}"],
  ["class", "Class definition", "class ${1:Name}:\n\tdef __init__(self, ${2:params}):\n\t\t${0:pass}"],
  ["classextends", "Class that extends another", "class ${1:Name}(${2:Base}):\n\tdef __init__(self, ${3:params}):\n\t\tsuper().__init__(${3:params})\n\t\t$0"],
  ["dataclass", "Data class", "@dataclass\nclass ${1:Name}:\n\t${2:field}: ${3:str}$0"],
  ["init", "__init__", "def __init__(self, ${1:params}):\n\t${0:pass}"],
  ["method", "Method", "def ${1:name}(self, ${2:params}):\n\t${0:pass}"],
  ["property", "Property", "@property\ndef ${1:name}(self):\n\treturn self._${1:name}$0"],
  ["staticmethod", "Static method", "@staticmethod\ndef ${1:name}(${2:params}):\n\t${0:pass}"],
  ["classmethod", "Class method", "@classmethod\ndef ${1:name}(cls, ${2:params}):\n\t${0:pass}"],
  ["if", "If statement", "if ${1:condition}:\n\t${0:pass}"],
  ["ifelse", "If…else statement", "if ${1:condition}:\n\t${2:pass}\nelse:\n\t${0:pass}"],
  ["elif", "Else if", "elif ${1:condition}:\n\t${0:pass}"],
  ["else", "Else", "else:\n\t${0:pass}"],
  ["for", "For loop", "for ${1:item} in ${2:items}:\n\t${0:pass}"],
  ["forrange", "For loop over a range", "for ${1:i} in range(${2:n}):\n\t${0:pass}"],
  ["forenumerate", "For loop with the index", "for ${1:i}, ${2:item} in enumerate(${3:items}):\n\t${0:pass}"],
  ["while", "While statement", "while ${1:condition}:\n\t${0:pass}"],
  ["try", "Try…except statement", "try:\n\t${1:pass}\nexcept ${2:Exception} as ${3:e}:\n\t${0:raise}"],
  ["tryfinally", "Try, except and finally", "try:\n\t${1:pass}\nexcept ${2:Exception} as ${3:e}:\n\t${4:raise}\nfinally:\n\t${0:pass}"],
  ["with", "With statement", "with ${1:expression} as ${2:name}:\n\t${0:pass}"],
  ["withopen", "Open a file", "with open(${1:path}, \"${2:r}\", encoding=\"utf-8\") as ${3:f}:\n\t${0:pass}"],
  ["match", "Match statement", "match ${1:value}:\n\tcase ${2:pattern}:\n\t\t${3:pass}\n\tcase _:\n\t\t${0:pass}"],
  ["main", "Run when started as a program", "if __name__ == \"__main__\":\n\t${0:main()}"],
  ["import", "Import statement", "import ${1:module}$0"],
  ["from", "From…import statement", "from ${1:module} import ${2:name}$0"],
  ["print", "Print", "print($1)$0"],
  ["printf", "Print a formatted text", "print(f\"$1\")$0"],
  ["listcomp", "List comprehension", "[${1:x} for ${2:x} in ${3:items}]$0"],
  ["dictcomp", "Dict comprehension", "{${1:k}: ${2:v} for ${1:k}, ${2:v} in ${3:items}}$0"],
  ["raise", "Raise an error", "raise ${1:ValueError}(${2:\"message\"})$0"],
  ["doc", "Docstring", "\"\"\"${1:What it does.}\"\"\"$0"],
  ["todo", "A to-do note", "# TODO: $0"],
];

const HTML: Rows = [
  ["html5", "A whole page", "<!DOCTYPE html>\n<html lang=\"${1:en}\">\n<head>\n\t<meta charset=\"UTF-8\">\n\t<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n\t<title>${2:Title}</title>\n</head>\n<body>\n\t$0\n</body>\n</html>"],
  ["div", "Div", "<div${1: class=\"$2\"}>\n\t$0\n</div>"],
  ["a", "Link", "<a href=\"${1:#}\">${2:text}</a>$0"],
  ["img", "Picture", "<img src=\"${1:file}\" alt=\"${2:what it shows}\">$0"],
  ["link", "Stylesheet", "<link rel=\"stylesheet\" href=\"${1:style.css}\">$0"],
  ["script", "Script", "<script src=\"${1:script.js}\"></script>$0"],
  ["scriptmodule", "Script as a module", "<script type=\"module\" src=\"${1:main.js}\"></script>$0"],
  ["style", "Style", "<style>\n\t$0\n</style>"],
  ["meta", "Meta", "<meta name=\"${1:description}\" content=\"${2:text}\">$0"],
  ["ul", "List", "<ul>\n\t<li>$1</li>\n\t<li>$0</li>\n</ul>"],
  ["ol", "Numbered list", "<ol>\n\t<li>$1</li>\n\t<li>$0</li>\n</ol>"],
  ["li", "List entry", "<li>$1</li>$0"],
  ["table", "Table", "<table>\n\t<thead>\n\t\t<tr>\n\t\t\t<th>${1:Heading}</th>\n\t\t</tr>\n\t</thead>\n\t<tbody>\n\t\t<tr>\n\t\t\t<td>$0</td>\n\t\t</tr>\n\t</tbody>\n</table>"],
  ["form", "Form", "<form action=\"${1:#}\" method=\"${2:post}\">\n\t$0\n</form>"],
  ["input", "Field", "<input type=\"${1:text}\" name=\"${2:name}\" id=\"${2:name}\">$0"],
  ["label", "Label", "<label for=\"${1:name}\">${2:text}</label>$0"],
  ["button", "Button", "<button type=\"${1:button}\">${2:text}</button>$0"],
  ["select", "Choice", "<select name=\"${1:name}\" id=\"${1:name}\">\n\t<option value=\"${2:value}\">${3:text}</option>$0\n</select>"],
  ["textarea", "Text box", "<textarea name=\"${1:name}\" id=\"${1:name}\" rows=\"${2:4}\">$0</textarea>"],
  ["section", "Section", "<section>\n\t$0\n</section>"],
  ["nav", "Navigation", "<nav>\n\t$0\n</nav>"],
  ["header", "Header", "<header>\n\t$0\n</header>"],
  ["footer", "Footer", "<footer>\n\t$0\n</footer>"],
  ["main", "Main part", "<main>\n\t$0\n</main>"],
  ["span", "Span", "<span${1: class=\"$2\"}>$0</span>"],
  ["p", "Paragraph", "<p>$0</p>"],
  ["h1", "Heading", "<h1>$1</h1>$0"],
  ["h2", "Second heading", "<h2>$1</h2>$0"],
  ["video", "Video", "<video src=\"${1:file}\" controls>$0</video>"],
  ["comment", "Comment", "<!-- $1 -->$0"],
];

const CSS: Rows = [
  ["rule", "Rule", "${1:selector} {\n\t$0\n}"],
  ["media", "Media query", "@media (${1:max-width}: ${2:900px}) {\n\t$0\n}"],
  ["dark", "For a dark scheme", "@media (prefers-color-scheme: dark) {\n\t$0\n}"],
  ["container", "Container query", "@container (${1:min-width}: ${2:400px}) {\n\t$0\n}"],
  ["supports", "Only where it's supported", "@supports (${1:property}: ${2:value}) {\n\t$0\n}"],
  ["import", "Import a stylesheet", "@import url(\"${1:file.css}\");$0"],
  ["fontface", "Font", "@font-face {\n\tfont-family: \"${1:Name}\";\n\tsrc: url(\"${2:file.woff2}\") format(\"woff2\");\n\tfont-display: swap;\n}$0"],
  ["keyframes", "Animation", "@keyframes ${1:name} {\n\tfrom {\n\t\t$2\n\t}\n\tto {\n\t\t$0\n\t}\n}"],
  ["var", "Use a variable", "var(--${1:name})$0"],
  ["root", "Variables for the page", ":root {\n\t--${1:name}: ${2:value};$0\n}"],
  ["flex", "Flex row", "display: flex;\nalign-items: ${1:center};\ngap: ${2:8px};$0"],
  ["flexcol", "Flex column", "display: flex;\nflex-direction: column;\ngap: ${1:8px};$0"],
  ["grid", "Grid", "display: grid;\ngrid-template-columns: ${1:repeat(${2:3}, minmax(0, 1fr))};\ngap: ${3:12px};$0"],
  ["center", "In the middle", "display: grid;\nplace-items: center;$0"],
  ["ellipsis", "Cut long text with …", "overflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;$0"],
  ["transition", "Transition", "transition: ${1:all} ${2:.2s} ${3:ease};$0"],
  ["shadow", "Shadow", "box-shadow: ${1:0} ${2:2px} ${3:8px} ${4:rgb(0 0 0 / .2)};$0"],
  ["absolute", "Fills what holds it", "position: absolute;\ninset: ${1:0};$0"],
  ["mix", "Mix two colours", "color-mix(in srgb, ${1:colour} ${2:50%}, ${3:transparent})$0"],
  ["comment", "Comment", "/* $1 */$0"],
];

const RUST: Rows = [
  ["fn", "Function", "fn ${1:name}(${2:params}) ${3:-> ${4:Type} }{\n\t$0\n}"],
  ["pubfn", "Public function", "pub fn ${1:name}(${2:params}) ${3:-> ${4:Type} }{\n\t$0\n}"],
  ["main", "Main function", "fn main() {\n\t$0\n}"],
  ["struct", "Struct", "struct ${1:Name} {\n\t${2:field}: ${3:Type},$0\n}"],
  ["enum", "Enum", "enum ${1:Name} {\n\t${2:Variant},$0\n}"],
  ["impl", "Implementation", "impl ${1:Type} {\n\t$0\n}"],
  ["impltrait", "Implementation of a trait", "impl ${1:Trait} for ${2:Type} {\n\t$0\n}"],
  ["trait", "Trait", "trait ${1:Name} {\n\t$0\n}"],
  ["let", "Let", "let ${1:name} = $0;"],
  ["letmut", "Let, changeable", "let mut ${1:name} = $0;"],
  ["if", "If", "if ${1:condition} {\n\t$0\n}"],
  ["ifelse", "If and else", "if ${1:condition} {\n\t$2\n} else {\n\t$0\n}"],
  ["iflet", "If let", "if let ${1:Some(${2:value})} = ${3:option} {\n\t$0\n}"],
  ["match", "Match", "match ${1:value} {\n\t${2:pattern} => ${3:result},\n\t_ => ${0:todo!()},\n}"],
  ["for", "For loop", "for ${1:item} in ${2:iter} {\n\t$0\n}"],
  ["while", "While loop", "while ${1:condition} {\n\t$0\n}"],
  ["whilelet", "While let", "while let ${1:Some(${2:value})} = ${3:iter.next()} {\n\t$0\n}"],
  ["loop", "Loop", "loop {\n\t$0\n}"],
  ["println", "Print a line", "println!(\"${1:{\\}}\", $2);$0"],
  ["format", "Formatted text", "format!(\"${1:{\\}}\", $2)$0"],
  ["derive", "Derive", "#[derive(${1:Debug, Clone})]$0"],
  ["test", "Test", "#[test]\nfn ${1:name}() {\n\t$0\n}"],
  ["modtests", "Tests module", "#[cfg(test)]\nmod tests {\n\tuse super::*;\n\n\t#[test]\n\tfn ${1:name}() {\n\t\t$0\n\t}\n}"],
  ["use", "Use", "use ${1:std::collections::HashMap};$0"],
  ["closure", "Closure", "|${1:x}| ${0:x}"],
  ["todo", "A to-do note", "// TODO: $0"],
];

const GO: Rows = [
  ["func", "Function", "func ${1:name}(${2:params}) ${3:error} {\n\t$0\n}"],
  ["method", "Method", "func (${1:r} ${2:*Type}) ${3:name}(${4:params}) ${5:error} {\n\t$0\n}"],
  ["main", "Main function", "func main() {\n\t$0\n}"],
  ["package", "Package", "package ${1:main}$0"],
  ["import", "Import", "import (\n\t\"${1:fmt}\"$0\n)"],
  ["struct", "Struct", "type ${1:Name} struct {\n\t${2:Field} ${3:string}$0\n}"],
  ["interface", "Interface", "type ${1:Name} interface {\n\t$0\n}"],
  ["if", "If", "if ${1:condition} {\n\t$0\n}"],
  ["ifelse", "If and else", "if ${1:condition} {\n\t$2\n} else {\n\t$0\n}"],
  ["iferr", "If there's an error", "if err != nil {\n\t${1:return err}$0\n}"],
  ["for", "For loop", "for ${1:i} := 0; ${1:i} < ${2:n}; ${1:i}++ {\n\t$0\n}"],
  ["forrange", "For loop over a range", "for ${1:i}, ${2:item} := range ${3:items} {\n\t$0\n}"],
  ["switch", "Switch", "switch ${1:value} {\ncase ${2:x}:\n\t$0\ndefault:\n}"],
  ["select", "Select", "select {\ncase ${1:v} := <-${2:ch}:\n\t$0\ndefault:\n}"],
  ["goroutine", "Goroutine", "go func() {\n\t$0\n}()"],
  ["defer", "Defer", "defer ${1:f.Close()}$0"],
  ["make", "Make", "make(${1:[]string}, ${2:0})$0"],
  ["println", "Print a line", "fmt.Println($1)$0"],
  ["printf", "Print a formatted text", "fmt.Printf(\"${1:%v}\\n\", $2)$0"],
  ["errorf", "Wrap an error", "fmt.Errorf(\"${1:what failed}: %w\", ${2:err})$0"],
  ["test", "Test", "func Test${1:Name}(t *testing.T) {\n\t$0\n}"],
  ["todo", "A to-do note", "// TODO: $0"],
];

const C: Rows = [
  ["include", "Include a header", "#include <${1:stdio.h}>$0"],
  ["main", "Main function", "int main(int argc, char *argv[]) {\n\t$0\n\treturn 0;\n}"],
  ["for", "For loop", "for (${1:int} ${2:i} = 0; ${2:i} < ${3:n}; ${2:i}++) {\n\t$0\n}"],
  ["while", "While loop", "while (${1:condition}) {\n\t$0\n}"],
  ["dowhile", "Do…while loop", "do {\n\t$0\n} while (${1:condition});"],
  ["if", "If", "if (${1:condition}) {\n\t$0\n}"],
  ["ifelse", "If and else", "if (${1:condition}) {\n\t$2\n} else {\n\t$0\n}"],
  ["switch", "Switch", "switch (${1:value}) {\n\tcase ${2:x}:\n\t\t$0\n\t\tbreak;\n\tdefault:\n\t\tbreak;\n}"],
  ["struct", "Struct", "struct ${1:Name} {\n\t$0\n};"],
  ["guard", "Include guard", "#ifndef ${1:NAME_H}\n#define ${1:NAME_H}\n\n$0\n\n#endif"],
  ["printf", "Print a formatted text", "printf(\"${1:%d}\\n\", $2);$0"],
];
const CPP: Rows = [
  ["class", "Class", "class ${1:Name} {\npublic:\n\t${1:Name}(${2:params});\n\t$0\n};"],
  ["namespace", "Namespace", "namespace ${1:name} {\n\t$0\n}"],
  ["forrange", "For loop over a range", "for (${1:const auto&} ${2:item} : ${3:items}) {\n\t$0\n}"],
  ["cout", "Print a line", "std::cout << $1 << std::endl;$0"],
  ["try", "Try and catch", "try {\n\t$0\n} catch (const ${1:std::exception}& ${2:e}) {\n\t\n}"],
  ["template", "Template", "template <typename ${1:T}>$0"],
  ["lambda", "Lambda", "[${1:&}](${2:params}) {\n\t$0\n}"],
];

const JSON_: Rows = [
  ["pair", "A name and its value", "\"${1:name}\": ${2:\"value\"}$0"],
  ["object", "A name and an object", "\"${1:name}\": {\n\t$0\n}"],
  ["array", "A name and a list", "\"${1:name}\": [\n\t$0\n]"],
];

const MD: Rows = [
  ["link", "Link", "[${1:text}](${2:address})$0"],
  ["image", "Picture", "![${1:what it shows}](${2:file})$0"],
  ["code", "Code block", "```${1:language}\n$0\n```"],
  ["table", "Table", "| ${1:Column} | ${2:Column} |\n| --- | --- |\n| $3 | $0 |"],
  ["task", "To-do entry", "- [ ] $0"],
  ["details", "Folded part", "<details>\n<summary>${1:Title}</summary>\n\n$0\n\n</details>"],
];

const SHELL: Rows = [
  ["bash", "Start of a bash script", "#!/usr/bin/env bash\nset -euo pipefail\n\n$0"],
  ["if", "If", "if [[ ${1:condition} ]]; then\n\t$0\nfi"],
  ["for", "For loop", "for ${1:item} in ${2:list}; do\n\t$0\ndone"],
  ["while", "While loop", "while ${1:condition}; do\n\t$0\ndone"],
  ["function", "Function", "${1:name}() {\n\t$0\n}"],
  ["case", "Case", "case ${1:value} in\n\t${2:pattern})\n\t\t$0\n\t\t;;\n\t*)\n\t\t;;\nesac"],
];

/** A set of built-in snippets: its id (kept when it's switched off), its name, and the languages it's for. */
export interface SnippetSet { id: string; name: string; langs: string[]; list: SnippetDef[] }
/** Each snippet of a set, once for each prefix it has (all of them share the set's id for it: its first prefix). */
const set = (id: string, name: string, langs: string[], rows: Rows): SnippetSet => ({
  id, name, langs,
  list: rows.flatMap(([p, description, body]) => {
    const prefixes = Array.isArray(p) ? p : [p];
    return prefixes.map((prefix) => ({ prefix, description, body, from: "built-in" as const, set: id, id: `${id}:${prefixes[0]}`, prefixes }));
  }),
});
const JS_LANGS = ["javascript", "javascriptreact", "typescript", "typescriptreact"];
/** The built-in sets, in the order Settings shows them. */
export const SETS: SnippetSet[] = [
  set("js", "JavaScript and TypeScript", JS_LANGS, JS),
  set("ts", "TypeScript only", ["typescript", "typescriptreact"], TS),
  set("react", "React (JSX and TSX)", ["javascriptreact", "typescriptreact"], REACT),
  set("python", "Python", ["python"], PY),
  set("html", "HTML", ["html"], HTML),
  set("css", "CSS, SCSS and Less", ["css", "scss", "less"], CSS),
  set("rust", "Rust", ["rust"], RUST),
  set("go", "Go", ["go"], GO),
  set("c", "C and C++", ["c", "cpp"], C),
  set("cpp", "C++ only", ["cpp"], CPP),
  set("json", "JSON", ["json", "jsonc"], JSON_),
  set("markdown", "Markdown", ["markdown"], MD),
  set("shell", "Shell scripts", ["shellscript"], SHELL),
];
/** How many snippets a set has (not counting a second prefix twice). */
export const sizeOf = (s: SnippetSet) => new Set(s.list.map((d) => d.id)).size;

/** The built-in snippets of each language, by its name as VS Code and the language servers have it. */
export const BUILT_IN: Record<string, SnippetDef[]> = {};
for (const s of SETS) for (const l of s.langs) (BUILT_IN[l] ||= []).push(...s.list);

/** Prefixes that are a statement's keyword in some language ("function", "for", "def"…). Where the list has the keyword
 *  itself, a snippet with that prefix is put first and the bare keyword right under it (completion.ts). */
export const KEYWORD_PREFIXES = new Set(["function", "for", "if", "while", "switch", "try", "class", "import", "do", "else", "elif", "def", "with", "match",
  "fn", "func", "struct", "enum", "interface", "type", "impl", "trait", "loop", "namespace", "throw", "raise", "export", "package", "select", "defer", "lambda", "case", "from", "let"]);

/** A file's language by its name's ending ("" for one without snippets of its own). */
const BY_EXT: Record<string, string> = {
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascriptreact", ts: "typescript", mts: "typescript", cts: "typescript", tsx: "typescriptreact",
  py: "python", pyi: "python", html: "html", htm: "html", vue: "vue", svelte: "svelte", css: "css", scss: "scss", less: "less", rs: "rust", go: "go",
  c: "c", h: "c", cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp", hxx: "cpp", json: "json", jsonc: "jsonc", md: "markdown", markdown: "markdown",
  sh: "shellscript", bash: "shellscript", zsh: "shellscript", yml: "yaml", yaml: "yaml", toml: "toml", xml: "xml", svg: "xml", java: "java", cs: "csharp", php: "php",
  rb: "ruby", swift: "swift", kt: "kotlin", lua: "lua", sql: "sql", ps1: "powershell", bat: "bat", dart: "dart", zig: "zig",
};
export const languageOf = (path: string) => BY_EXT[(/\.([^./\\]+)$/.exec(path)?.[1] || "").toLowerCase()] || "";
/** The languages a snippet can be kept to, for picking (Settings → Snippets). */
export const LANGUAGES = [...new Set(Object.values(BY_EXT))].sort();
