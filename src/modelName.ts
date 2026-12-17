// A model's name as the message box shows it: "qwen4-35b-a3b-ud-iq4_xs" is "Qwen4 35B" there. How it was squeezed and
// how many parts of it answer at once matter when picking one (the menu shows the whole name), not while chatting.
const TAIL =
  /[-_.:](ud|i1|gguf|mlx|awq|gptq|fp8|fp16|bf16|w4a16|(ud[-_])?i?q\d[\w]*|\d+bit|it|instruct|chat|latest|a\d+b)(?=$|[-_.:])/gi;
export function shortModel(name: string, others: string[] = []): string {
  // (Only names a file or a server gave: "Claude Opus 5.5" is a name already.)
  if (/\s/.test(name) || !/[-_:]/.test(name)) return name;
  const short = (n: string) => {
    let s = n.split("/").pop()!,
      was = "";
    while (s !== was) {
      was = s;
      s = s.replace(TAIL, "");
    }
    return (
      s
        .replace(/[-_:]+/g, " ")
        .trim()
        .replace(/\b(\d+(\.\d+)?)b\b/gi, "$1B")
        .replace(/^[a-z]/, (c) => c.toUpperCase()) || n
    );
  };
  const mine = short(name);
  // (Two that would read the same keep their whole names.)
  return others.some((o) => o !== name && short(o) === mine) ? name : mine;
}
