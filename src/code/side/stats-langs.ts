// The Stats tab's colour for each language: a hue of its own (0 to 360), and for the quiet kinds (data, prose,
// settings) how much of the colour is left (0 to 1). The stylesheet (css/stats.css) makes the colour from the hue,
// with one lightness for dark themes and one for light ones, so every language has a dark and a light value.
const HUES: Record<string, [hue: number, strength?: number]> = {
  TypeScript: [262], TSX: [235], JavaScript: [98], JSX: [80], JSON: [70, .45], "JSON with comments": [60, .45],
  HTML: [38], CSS: [300], SCSS: [350], Sass: [345], Less: [275], Stylus: [130], Vue: [160], Svelte: [28], Astro: [320],
  Markdown: [215, .3], MDX: [200, .5], Python: [228], "Jupyter notebook": [50], Rust: [48], Go: [205], C: [265, .6], "C++": [5],
  "C#": [142], "Objective-C": [250, .7], Java: [62], Kotlin: [290], Swift: [30], Dart: [190], Scala: [15], Groovy: [175], Zig: [75],
  PHP: [280, .7], Ruby: [18], Perl: [220, .7], Shell: [135], PowerShell: [245, .8], Batch: [110], YAML: [10, .6], TOML: [35, .6],
  INI: [90, .4], XML: [150, .6], SVG: [65], SQL: [335], GraphQL: [325], "Protocol Buffers": [185, .6], Lua: [252, .8], Haskell: [285, .8],
  Elm: [195], Elixir: [305], Erlang: [0], Clojure: [340], Lisp: [120], "F#": [270], OCaml: [45], "Visual Basic": [240, .7], R: [210],
  Julia: [310], Nix: [225, .8], Terraform: [272], Solidity: [180, .4], GLSL: [165], Assembly: [85, .6], LaTeX: [140, .7],
  Handlebars: [25], Pug: [40, .7], reStructuredText: [170, .4], Text: [230, .2], CSV: [145, .5], Diff: [100, .5],
  Dockerfile: [212, .75], Makefile: [115], CMake: [355, .7], Config: [250, .2], Other: [0, 0],
  "Inno Setup": [55, .7], Nim: [95], GDScript: [215], Crystal: [0, .3], Haxe: [42], D: [8, .8], Verilog: [155], VHDL: [295, .6], Pascal: [58, .8],
  Fortran: [278], Ada: [125, .7], Starlark: [105, .7], Razor: [268, .8], Twig: [128, .6], Jinja: [12, .5], ERB: [22, .7], EJS: [92, .7], Just: [232, .5],
};

/** The hue and strength of a language's colour. One nobody listed gets a hue from its name, the same every time. */
export function hueOf(name: string): { hue: number; strength: number } {
  const known = HUES[name];
  if (known) return { hue: known[0], strength: known[1] ?? 1 };
  let h = 7;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return { hue: h, strength: .7 };
}
