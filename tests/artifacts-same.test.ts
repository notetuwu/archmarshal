// The chat's project is kept as it was while an answer's words don't change its files (src/artifacts/same.ts).
// Run: npx tsx tests/artifacts-same.test.ts
import { projectOf } from "../src/artifacts/project";
import { sameProject } from "../src/artifacts/same";

let failed = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) {
    failed++;
    console.log(`WRONG ${name}`);
  }
};
const msgs = (answer: string, live = true) => [
  { role: "user", text: "make a page" },
  { role: "assistant", live, parts: [{ type: "text", text: answer }] },
];
const seen = new Map();
const page = "Here:\n\n```html index.html\n<p>hi</p>\n```\n";
const a = projectOf(msgs(page), seen);
check("plain words after a file", sameProject(a, projectOf(msgs(page + "That is all"), seen)));
check(
  "plain words in a chat without files",
  sameProject(projectOf(msgs("Hello"), seen), projectOf(msgs("Hello there"), seen)),
);
check("a file's text grows", !sameProject(a, projectOf(msgs(page.replace("hi", "hi there")), seen)));
check("a second file", !sameProject(a, projectOf(msgs(page + "\n```css style.css\np{}\n```\n"), seen)));
check(
  "the answer is done",
  !sameProject(projectOf(msgs("```html a.html\n<p>"), seen), projectOf(msgs("```html a.html\n<p>", false), seen)),
);
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
