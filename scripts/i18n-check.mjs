// Checks the page's texts (docs/i18n.md): keys used in the code that English doesn't have, keys English has that
// nothing uses, and per language the keys it hasn't translated yet (those show in English) or has but English no
// longer does. Wired into nothing: run it by hand.
//
//   node scripts/i18n-check.mjs            the summary
//   node scripts/i18n-check.mjs --list     every key, not only the counts per language
//   node scripts/i18n-check.mjs de         one language's missing keys, listed
//
// Exits with 1 when the code uses a key English doesn't have.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES = path.join(root, "src", "i18n", "locales");
const args = process.argv.slice(2),
  list = args.includes("--list"),
  only = args.find((a) => !a.startsWith("-"));
const PLURAL = /_(zero|one|two|few|many|other)$/;

// ---- The texts: { lang: { ns: Set of keys } }, plural forms counted under their base key. ----
const flat = (o, pre = "", out = new Set()) => {
  for (const [k, v] of Object.entries(o)) {
    const key = pre ? `${pre}.${k}` : k;
    if (v && typeof v === "object") flat(v, key, out);
    else out.add(key.replace(PLURAL, ""));
  }
  return out;
};
const texts = {};
for (const lang of fs.readdirSync(LOCALES)) {
  const dir = path.join(LOCALES, lang);
  if (!fs.statSync(dir).isDirectory()) continue;
  texts[lang] = {};
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    try {
      texts[lang][f.slice(0, -5)] = flat(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
    } catch (e) {
      console.log(`! ${lang}/${f} isn't valid JSON: ${e.message}`);
      process.exitCode = 1;
    }
  }
}
const en = texts.en || {};
const NS = Object.keys(en);

// ---- The code: what it asks for. ----
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "locales" && e.name !== "node_modules") walk(p);
    } else if (/\.(tsx?|mts)$/.test(e.name)) files.push(p);
  }
};
walk(path.join(root, "src"));

const used = new Map(); // "ns:key" -> first place it's used
const dynamic = [];
const literals = new Set(); // every quoted string in the code, for "is this key used anywhere"
const where = (file, src, at) =>
  `${path.relative(root, file).replace(/\\/g, "/")}:${src.slice(0, at).split("\n").length}`;
const split = (raw, ns) => {
  const i = raw.indexOf(":");
  return i > 0 && NS.includes(raw.slice(0, i)) ? [raw.slice(0, i), raw.slice(i + 1)] : [ns, raw];
};

for (const file of files) {
  const src = fs.readFileSync(file, "utf8");
  // The file's namespace: its useTranslation("…"), else common.
  const ns = /useTranslation\(\s*["'`]([\w-]+)["'`]/.exec(src)?.[1] || "common";
  for (const m of src.matchAll(/["'`]([^"'`\n]+)["'`]/g)) literals.add(m[1]);
  // t("key"), i18n.t("ns:key"), t("key", { ns: "x" }), i18nKey="key"
  for (const m of src.matchAll(
    /(?<![\w$])(?:i18n\.)?t\(\s*(["'`])([^"'`\n]*)\1(\s*,\s*\{[^}]*?\bns:\s*["']([\w-]+)["'])?/g,
  )) {
    if (m[1] === "`" && m[2].includes("${")) {
      dynamic.push(where(file, src, m.index));
      continue;
    }
    const [n, k] = split(m[2], m[4] || ns);
    if (k) used.set(`${n}:${k}`, used.get(`${n}:${k}`) || where(file, src, m.index));
  }
  for (const m of src.matchAll(/(?<![\w$])(?:i18n\.)?t\(\s*`[^`]*\$\{/g)) dynamic.push(where(file, src, m.index));
  for (const m of src.matchAll(/i18nKey=["']([^"']+)["']/g)) {
    const [n, k] = split(m[1], ns);
    used.set(`${n}:${k}`, used.get(`${n}:${k}`) || where(file, src, m.index));
  }
}

// ---- Report ----
const has = (lang, n, k) => texts[lang]?.[n]?.has(k);
const missingEn = [...used].filter(([nk]) => {
  const [n, k] = split(nk, "common");
  return !has("en", n, k);
});
const unused = [];
for (const n of NS)
  for (const k of en[n]) {
    const asked =
      used.has(`${n}:${k}`) ||
      literals.has(k) ||
      literals.has(`${n}:${k}`) ||
      [...literals].some((l) => l.startsWith(`${k}_`));
    if (!asked) unused.push(`${n}:${k}`);
  }

const say = (title, items) => {
  console.log(`\n${title}: ${items.length}`);
  for (const x of items) console.log(`  ${x}`);
};
say(
  "Used in the code, missing in en",
  missingEn.map(([nk, at]) => `${nk}  (${at})`),
);
say("In en, used nowhere", unused);
if (dynamic.length) say("Keys made at run time (t(`…${…}`), not checked; write the keys out)", [...new Set(dynamic)]);

console.log("\nPer language (missing: shows in English; stale: no longer in en):");
const total = NS.reduce((s, n) => s + en[n].size, 0);
for (const lang of Object.keys(texts)
  .filter((l) => l !== "en")
  .sort()) {
  if (only && lang !== only) continue;
  const missing = [],
    stale = [];
  for (const n of NS) for (const k of en[n]) if (!has(lang, n, k)) missing.push(`${n}:${k}`);
  for (const [n, keys] of Object.entries(texts[lang]))
    for (const k of keys) if (!has("en", n, k)) stale.push(`${n}:${k}`);
  console.log(
    `  ${lang.padEnd(6)} ${String(total - missing.length).padStart(5)} of ${total} translated, ${missing.length} missing, ${stale.length} stale`,
  );
  if (list || only) {
    for (const x of missing) console.log(`      missing ${x}`);
    for (const x of stale) console.log(`      stale   ${x}`);
  }
}
console.log("  (A language with no folder yet has every key missing.)");
if (missingEn.length) process.exitCode = 1;
