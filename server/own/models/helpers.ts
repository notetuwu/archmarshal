// The model tools' shared helpers: reading what a model said, and numbers and sizes in plain words.

export const str = (description: string) => ({ type: "string", description });
export const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : typeof v === "number"
      ? String(v)
      : "";
export const yes = (v: unknown) => v === true || v === "true";
export const n = (v: number) => v.toLocaleString("en");
export const kTokens = (t: number) =>
  t >= 1048576 && t % 1048576 === 0 ? `${t / 1048576}M` : `${Math.round(t / 1024)}k`;
export const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;
export const THINKING: Record<string, string> = { off: "Off", low: "Low", high: "High", xhigh: "Max" };
