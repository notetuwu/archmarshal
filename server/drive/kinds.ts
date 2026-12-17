// What kind of file a name is, by its ending (a picture, a video, a text…): the page picks its icon and viewer by it.
import path from "node:path";

export const IMAGE_EXT = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".avif",
  ".bmp",
  ".heic",
  ".heif",
  ".tif",
  ".tiff",
]);
export const VIDEO_EXT = new Set([".mp4", ".webm", ".mov", ".mkv", ".m4v", ".avi"]);
export const TEXT_EXT = new Set([
  ".txt",
  ".md",
  ".json",
  ".csv",
  ".log",
  ".yml",
  ".yaml",
  ".toml",
  ".ini",
  ".xml",
  ".html",
  ".css",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".sh",
  ".bat",
  ".ps1",
  ".gitignore",
  ".env",
]);
export function kindOf(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (IMAGE_EXT.has(ext)) return "image";
  if (VIDEO_EXT.has(ext)) return "video";
  if (ext === ".pdf") return "pdf";
  if (TEXT_EXT.has(ext)) return "text";
  return ext ? ext.slice(1) : "file";
}
