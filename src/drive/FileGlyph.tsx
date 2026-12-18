// A file's icon in Drive: the Material Icon Theme's glyph for the kinds that have one of their own (src/fileGlyphs.tsx:
// .ts, .tsx, .rs, .json, .md, …), Lucide's in the kind's colour for pictures, videos and the rest; folders full or
// empty at a glance.
import { File, FileText, Film, Folder, Image as ImageIcon, Music } from "lucide-react";
import { GlyphSvg, glyphOf } from "../fileGlyphs";
import { extOf } from "./api";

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
    g = glyphOf(name);
  if (g?.body) return <GlyphSvg g={g} size={size} className="dv-glyph" />;
  if (kind === "image") return <ImageIcon className="dv-t-image" size={size} />;
  if (kind === "video") return <Film className="dv-t-video" size={size} />;
  if (AUDIO.has(ext)) return <Music className="dv-t-video" size={size} />;
  if (kind === "text") return <FileText className="dv-t-text" size={size} />;
  return <File className="dv-t-file" size={size} />;
}
