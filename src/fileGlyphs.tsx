// The Material Icon Theme's glyphs for the kinds of file that have one of their own (.ts, .tsx, .rs, package.json, …),
// shared by Drive and the project's files in code mode; a file that has none gets the caller's own icon.
import type { CSSProperties } from "react";
import mitC from "@iconify-icons/material-icon-theme/c";
import mitConsole from "@iconify-icons/material-icon-theme/console";
import mitCpp from "@iconify-icons/material-icon-theme/cpp";
import mitCsharp from "@iconify-icons/material-icon-theme/csharp";
import mitCss from "@iconify-icons/material-icon-theme/css";
import mitDatabase from "@iconify-icons/material-icon-theme/database";
import mitDocker from "@iconify-icons/material-icon-theme/docker";
import mitGit from "@iconify-icons/material-icon-theme/git";
import mitGo from "@iconify-icons/material-icon-theme/go";
import mitHtml from "@iconify-icons/material-icon-theme/html";
import mitJava from "@iconify-icons/material-icon-theme/java";
import mitJs from "@iconify-icons/material-icon-theme/javascript";
import mitJson from "@iconify-icons/material-icon-theme/json";
import mitLess from "@iconify-icons/material-icon-theme/less";
import mitLock from "@iconify-icons/material-icon-theme/lock";
import mitMarkdown from "@iconify-icons/material-icon-theme/markdown";
import mitNode from "@iconify-icons/material-icon-theme/nodejs";
import mitPdf from "@iconify-icons/material-icon-theme/pdf";
import mitPowershell from "@iconify-icons/material-icon-theme/powershell";
import mitPython from "@iconify-icons/material-icon-theme/python";
import mitReact from "@iconify-icons/material-icon-theme/react";
import mitReactTs from "@iconify-icons/material-icon-theme/react-ts";
import mitRust from "@iconify-icons/material-icon-theme/rust";
import mitSass from "@iconify-icons/material-icon-theme/sass";
import mitSvelte from "@iconify-icons/material-icon-theme/svelte";
import mitSvg from "@iconify-icons/material-icon-theme/svg";
import mitToml from "@iconify-icons/material-icon-theme/toml";
import mitTs from "@iconify-icons/material-icon-theme/typescript";
import mitVite from "@iconify-icons/material-icon-theme/vite";
import mitVue from "@iconify-icons/material-icon-theme/vue";
import mitXml from "@iconify-icons/material-icon-theme/xml";
import mitYaml from "@iconify-icons/material-icon-theme/yaml";

interface Glyph {
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  body?: string;
}
const BY_EXT: Record<string, Glyph> = {
  ts: mitTs,
  mts: mitTs,
  cts: mitTs,
  tsx: mitReactTs,
  js: mitJs,
  mjs: mitJs,
  cjs: mitJs,
  jsx: mitReact,
  json: mitJson,
  jsonc: mitJson,
  json5: mitJson,
  md: mitMarkdown,
  markdown: mitMarkdown,
  mdx: mitMarkdown,
  html: mitHtml,
  htm: mitHtml,
  css: mitCss,
  scss: mitSass,
  sass: mitSass,
  less: mitLess,
  yaml: mitYaml,
  yml: mitYaml,
  toml: mitToml,
  xml: mitXml,
  svg: mitSvg,
  py: mitPython,
  rs: mitRust,
  go: mitGo,
  java: mitJava,
  c: mitC,
  h: mitC,
  cpp: mitCpp,
  cc: mitCpp,
  hpp: mitCpp,
  cs: mitCsharp,
  vue: mitVue,
  svelte: mitSvelte,
  sh: mitConsole,
  bash: mitConsole,
  zsh: mitConsole,
  bat: mitConsole,
  cmd: mitConsole,
  ps1: mitPowershell,
  sql: mitDatabase,
  sqlite: mitDatabase,
  db: mitDatabase,
  lock: mitLock,
  pdf: mitPdf,
};
/** Some files are known by their whole name rather than their ending. */
const BY_NAME: [RegExp, Glyph][] = [
  [/^package\.json$/i, mitNode],
  [/^(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|cargo\.lock)$/i, mitLock],
  [/^\.git(ignore|attributes|modules)$/i, mitGit],
  [/^(dockerfile|\.dockerignore)$|^docker-compose/i, mitDocker],
  [/^vite\.config\./i, mitVite],
];

/** The glyph of a file of this name, if its kind has one. */
export function glyphOf(name: string): Glyph | undefined {
  for (const [re, g] of BY_NAME) if (re.test(name)) return g;
  const dot = name.lastIndexOf(".");
  return dot > 0 || (dot === 0 && name.length > 1) ? BY_EXT[name.slice(dot + 1).toLowerCase()] : undefined;
}

export function GlyphSvg({
  g,
  size = 16,
  className,
  style,
}: {
  g: Glyph;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox={`${g.left || 0} ${g.top || 0} ${g.width || 32} ${g.height || 32}`}
      aria-hidden="true"
    >
      <g dangerouslySetInnerHTML={{ __html: g.body || "" }} />
    </svg>
  );
}
