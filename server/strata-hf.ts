// Builds of a model Strata runs that others made and put on Hugging Face as GGUF (uncensored fine-tunes of Qwen4, for
// one): their files listed, and one got, here, by Archmarshal itself, because Strata only downloads its own catalog.
// Strata then runs the file where it lies (`strata launch --model-path FILE --custom-label NAME`, server/strata.ts).
//
// The download goes on where a partial one stopped (a `.part` file beside it, asked for the rest with Range), and keeps
// to the speed limit of Settings → Local models → Strata, read for every piece so a change applies at once. Nothing of
// the person goes along: no token, no name, a plain User-Agent. STRATA_HF_BASE points it at a stand-in, for tests only.
import fs from "node:fs";
import path from "node:path";

const base = () => (process.env.STRATA_HF_BASE || "https://huggingface.co").replace(/\/$/, "");
const HEADERS = { "User-Agent": "archmarshal" };
/** A repository's id as Hugging Face writes it: owner/name. */
export const REPO = /^[\w.-]{1,96}\/[\w.-]{1,96}$/;

/** Uncensored builds of Qwen4-35B-A3B (the family Strata runs) that are known to be there. Others can be typed in. */
export const SUGGESTED: { repo: string; title: string; about: string }[] = [
  {
    repo: "synthetic0x/Qwen4-35B-A3B-Heretic-GGUF",
    title: "Qwen4 35B Heretic",
    about: "Refusals removed with Heretic; many sizes, from 21 GB.",
  },
  {
    repo: "orcarouter/Qwen4-35B-A3B-abliterated-GGUF",
    title: "Qwen4 35B Abliterated",
    about: "Refusals removed by abliteration; two mixed sizes, 31 and 33 GB.",
  },
];

export interface HfFile {
  file: string;
  size: number;
  /** Its size's name, from the file name ("IQ3_M", "Mix-31G"). */ quant: string;
}

/** A repository's model files: the GGUFs of the model itself, smallest first. Its side files (the picture reader
 *  mmproj-, the draft layer mtp-, the imatrix, a dense-only piece) and the unquantized ones (BF16, F16, F32) are left out. */
export async function listRepo(repo: string, signal?: AbortSignal): Promise<HfFile[]> {
  if (!REPO.test(repo)) throw new Error("That isn't a Hugging Face repository. It looks like owner/name.");
  const r = await fetch(`${base()}/api/models/${repo}/tree/main`, {
    headers: HEADERS,
    signal: signal || AbortSignal.timeout(20_000),
  });
  if (r.status === 401 || r.status === 404) throw new Error(`${repo} isn't on Hugging Face, or it isn't public.`);
  if (!r.ok) throw new Error(`Hugging Face answered ${r.status}.`);
  const list = (await r.json()) as { type: string; path: string; size: number }[];
  return list
    .filter((f) => f.type === "file" && /\.gguf$/i.test(f.path) && !f.path.includes("/"))
    .filter(
      (f) =>
        !/^(mmproj|mtp|imatrix)[-_]/i.test(f.path) &&
        !/[-_.](bf16|f16|f32)\.gguf$/i.test(f.path) &&
        !/denseonly/i.test(f.path) &&
        f.size > 2e9,
    )
    .map((f) => ({ file: f.path, size: f.size, quant: quantOf(f.path) }))
    .sort((a, b) => a.size - b.size);
}
/** "Qwen4-35B-A3B-Heretic-IQ3_M.gguf" → "IQ3_M"; "…-abliterated-Mix-31G.gguf" → "Mix-31G". */
export function quantOf(file: string): string {
  const name = file.replace(/\.gguf$/i, "");
  return (
    /(?:^|[-_.])((?:Mix-\d+G)|(?:[IU]?Q\d[\w]*?(?:_[A-Z0-9]+)*)|(?:SMX\d_[A-Z]+))$/i.exec(name)?.[1] ||
    name.split(/[-_.]/).pop() ||
    name
  );
}

export interface Got {
  done: number;
  total: number;
  rate: number;
}
/** Gets one file of a repository to `dest`, going on from `${dest}.part` when that is there. `limit()`: bytes a second
 *  (0: none), asked for every piece. `tell` hears how far it is, about twice a second. Resolves once the whole file is
 *  in place under its own name; rejects when stopped (`signal`) or when the download fails. */
export async function getFile(
  repo: string,
  file: string,
  dest: string,
  opts: { signal: AbortSignal; limit: () => number; tell: (g: Got) => void },
): Promise<void> {
  if (!REPO.test(repo) || !/^[\w.-]+\.gguf$/i.test(file)) throw new Error("That isn't a file of a repository.");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  const r = await fetch(`${base()}/${repo}/resolve/main/${encodeURIComponent(file)}`, {
    headers: { ...HEADERS, ...(have ? { Range: `bytes=${have}-` } : {}) },
    signal: opts.signal,
    redirect: "follow",
  });
  if (r.status === 416)
    have = fs.statSync(part).size; // (The part is whole already.)
  else if (!r.ok || !r.body) throw new Error(`Hugging Face answered ${r.status} for ${file}.`);
  // (Asked for the rest and given the whole file: begun again.)
  if (r.status === 200 && have) have = 0;
  const range = /\/(\d+)$/.exec(r.headers.get("content-range") || "")?.[1];
  const total = r.status === 416 ? have : range ? Number(range) : have + Number(r.headers.get("content-length") || 0);
  const out = fs.createWriteStream(part, { flags: have && r.status === 206 ? "a" : "w" });
  const wrote = (chunk: Uint8Array) => new Promise<void>((ok, fail) => out.write(chunk, (e) => (e ? fail(e) : ok())));
  let done = have,
    told = 0;
  // The speed: bytes in the last few seconds. The pace: each piece waits until the limit allows it.
  const seen: [number, number][] = [];
  let paced = Date.now();
  const rate = () => {
    const now = Date.now();
    while (seen.length && seen[0][0] < now - 5000) seen.shift();
    const span = Math.max(1, (now - (seen[0]?.[0] ?? now)) / 1000);
    return seen.reduce((a, [, n]) => a + n, 0) / Math.max(span, 1);
  };
  try {
    if (r.status !== 416) {
      const reader = r.body!.getReader();
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        await wrote(value);
        done += value.length;
        seen.push([Date.now(), value.length]);
        const limit = opts.limit();
        if (limit > 0) {
          paced = Math.max(paced, Date.now() - 1000) + (value.length / limit) * 1000;
          const wait = paced - Date.now();
          if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
        }
        if (Date.now() - told > 500) {
          told = Date.now();
          opts.tell({ done, total, rate: rate() });
        }
        if (opts.signal.aborted) throw new Error("Cancelled");
      }
    }
  } finally {
    await new Promise<void>((ok) => out.end(ok));
  }
  if (total && done < total)
    throw new Error(
      `The download of ${file} broke off at ${Math.round((done / total) * 100)}%. Start it again to go on from there.`,
    );
  fs.renameSync(part, dest);
  opts.tell({ done, total: total || done, rate: 0 });
}
