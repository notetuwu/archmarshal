// Plain text and CSV files previewed: how much is read, whether bytes look like text, and a CSV line's cells.
import fsp from "node:fs/promises";
export const TEXT_BYTES = 16 * 1024;
export const LINES = 60;
export const ROWS = 30,
  COLS = 12;
/** Bytes that look like text: no NUL, and few control characters besides tabs and line ends. */
export function looksText(b: Buffer): boolean {
  if (!b.length) return true;
  let odd = 0;
  for (const c of b) {
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32)) odd++;
  }
  return odd / b.length < 0.02;
}

export async function head(file: string, bytes: number): Promise<{ buf: Buffer; size: number }> {
  const fh = await fsp.open(file, "r");
  try {
    const size = (await fh.stat()).size;
    const buf = Buffer.alloc(Math.min(bytes, size));
    await fh.read(buf, 0, buf.length, 0);
    return { buf, size };
  } finally {
    await fh.close();
  }
}

/** One CSV/TSV line split into its cells, quotes honoured. */
export function cells(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "",
    quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.slice(0, COLS);
}
