// The library on ollama.com (it has no API for this, so its pages are read): a search's models, a model's tags.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";
import { UA } from "./common";

export interface LibraryModel {
  name: string;
  description: string;
  caps: string[];
  sizes: string[];
  downloads: number;
  context: string;
  updated: string;
  cloudOnly: boolean;
}
export interface LibraryTag {
  name: string;
  sizeGb: number;
  context: string;
  inputs: string;
}
export const TAG_FILE = path.join(DATA, "cache", "ollama-tags.json");
let tagCache: Record<string, { at: number; tags: LibraryTag[] }> | null = null;
export const tagsKept = () =>
  (tagCache ||= (() => {
    try {
      return JSON.parse(fs.readFileSync(TAG_FILE, "utf8"));
    } catch {
      return {};
    }
  })());
export const searchCache = new Map<string, { at: number; models: LibraryModel[] }>();

export async function page(p: string) {
  const res = await fetch(`https://ollama.com${p}`, {
    headers: { "User-Agent": UA, Accept: "text/html" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`ollama.com: HTTP ${res.status}`);
  return res.text();
}
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
const badge = (html: string, colour: string) =>
  [...html.matchAll(new RegExp(`<span\\s+class="[^"]*${colour}[^"]*">([^<]+)</span>`, "g"))].map((m) => m[1].trim());

export function parseSearch(html: string): LibraryModel[] {
  return html
    .split(/<li\b/)
    .slice(1)
    .map((li) => {
      const name = li.match(/<a href="\/library\/([^"]+)"/)?.[1];
      if (!name) return null;
      const caps = badge(li, "text-indigo-600"),
        sizes = badge(li, "text-blue-600"),
        cloud = badge(li, "text-cyan-500").includes("cloud");
      return {
        name: decodeURIComponent(name),
        description: text(li.match(/<p class="[^"]*line-clamp[^"]*">(.*?)<\/p>/s)?.[1] || ""),
        caps,
        sizes,
        downloads: Number(li.match(/title="([\d,]+) downloads"/)?.[1].replace(/,/g, "") || 0),
        context: text(
          li.match(/title="Context window"[^>]*>(?:<svg.*?<\/svg>)?\s*<span[^>]*>([^<]*)<\/span>/s)?.[1] || "",
        ),
        updated: li.match(/title="Updated ([^"]+)"/)?.[1] || "",
        cloudOnly: cloud && !sizes.length,
      };
    })
    .filter((m): m is LibraryModel => !!m);
}

const toGb = (n: string, unit = "GB") => Number(n) * (unit === "MB" ? 1 / 1024 : unit === "TB" ? 1024 : 1);
const MLX = process.platform === "darwin" && process.arch === "arm64";
/** A tag's download size. A range ("19GB - 25GB") is the Mac build and the one Windows and Linux download: this computer's. */
function tagSize(info: string): number | null {
  const range = info.match(/([\d.]+)\s*(GB|MB|TB)?\s*[-–]\s*([\d.]+)\s*(GB|MB|TB)\b/);
  if (range) {
    const a = toGb(range[1], range[2] || range[4]),
      b = toGb(range[3], range[4]);
    return MLX ? Math.min(a, b) : Math.max(a, b);
  }
  const one = info.match(/([\d.]+)\s*(GB|MB|TB)\b/);
  return one ? toGb(one[1], one[2]) : null;
}
export function parseTags(html: string, model: string): LibraryTag[] {
  const out = new Map<string, LibraryTag>();
  const re = new RegExp(`href="/library/(${model.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:[^"]+)"[^>]*>(.*?)</a>`, "gs");
  for (const m of html.matchAll(re)) {
    const info = text(m[2]),
      gb = tagSize(info);
    if (gb == null || out.has(m[1])) continue;
    out.set(m[1], {
      name: m[1],
      sizeGb: Math.round(gb * 10) / 10,
      context: info.match(/([\d.]+[KM]) context window/)?.[1] || "",
      inputs: info.match(/((?:Text|Image|Audio|Video)(?:, (?:Text|Image|Audio|Video))*) input/)?.[1] || "",
    });
  }
  return [...out.values()];
}
