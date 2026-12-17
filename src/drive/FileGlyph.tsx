// A file's icon in Drive: the Material Icon Theme's glyph for the kinds that have one of their own (.ts, .tsx, .js,
// .json, .md, …), Lucide's in the kind's colour for pictures, videos and the rest; folders full or empty at a glance.
import { File, FileText, Film, Folder, Image as ImageIcon, Music } from "lucide-react";
import mitCss from "@iconify-icons/material-icon-theme/css";
import mitHtml from "@iconify-icons/material-icon-theme/html";
import mitJs from "@iconify-icons/material-icon-theme/javascript";
import mitJson from "@iconify-icons/material-icon-theme/json";
import mitMarkdown from "@iconify-icons/material-icon-theme/markdown";
import mitPdf from "@iconify-icons/material-icon-theme/pdf";
import mitPython from "@iconify-icons/material-icon-theme/python";
import mitReact from "@iconify-icons/material-icon-theme/react";
import mitReactTs from "@iconify-icons/material-icon-theme/react-ts";
import mitTs from "@iconify-icons/material-icon-theme/typescript";
import mitYaml from "@iconify-icons/material-icon-theme/yaml";
import { extOf } from "./api";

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
  md: mitMarkdown,
  markdown: mitMarkdown,
  html: mitHtml,
  htm: mitHtml,
  css: mitCss,
  yaml: mitYaml,
  yml: mitYaml,
  py: mitPython,
  pdf: mitPdf,
};
const AUDIO = new Set(["mp3", "wav", "ogg", "m4a", "flac"]);

/** A folder can wear a colour of its own (Drive's folder colours); `color` is that hex, and only the folder's icon
 *  takes it — files keep the colour of their kind. */
export function FileGlyph({
  name,
  kind,
  dir,
  full,
  size = 17,
  color,
}: {
  name: string;
  kind: string;
  dir?: boolean;
  full?: boolean;
  size?: number;
  color?: string;
}) {
  if (dir)
    return (
      <Folder
        className="dv-t-folder"
        style={color ? { color } : undefined}
        size={size}
        fill={full ? "currentColor" : "none"}
      />
    );
  const ext = extOf(name),
    g = BY_EXT[ext];
  if (g?.body)
    return (
      <svg
        className="dv-glyph"
        width={size}
        height={size}
        viewBox={`${g.left || 0} ${g.top || 0} ${g.width || 32} ${g.height || 32}`}
        aria-hidden="true"
      >
        <g dangerouslySetInnerHTML={{ __html: g.body }} />
      </svg>
    );
  if (kind === "image") return <ImageIcon className="dv-t-image" size={size} />;
  if (kind === "video") return <Film className="dv-t-video" size={size} />;
  if (AUDIO.has(ext)) return <Music className="dv-t-video" size={size} />;
  if (kind === "text") return <FileText className="dv-t-text" size={size} />;
  return <File className="dv-t-file" size={size} />;
}
