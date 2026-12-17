// The manner of conversation mode (shared/manner.ts) and where it stands in what the model is told (server/talk.ts):
// Plain tells nothing (as before), a manner comes before the rules, and the rules say they win over it.
// Run: npx tsx tests/manner.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = fs.mkdtempSync(path.join(process.env.OWN_TEST_DIR || os.tmpdir(), "manner-"));
process.env.PORTAL_DATA = base;

let failed = 0;
const ok = (name: string, good: boolean, said = "") => {
  if (!good) {
    failed++;
    console.log(`WRONG ${name}${said ? `: ${said}` : ""}`);
  }
};

async function main() {
  const { MANNERS, OWN_MOST, mannerLines, mannerOf, sampleOf } = await import("../shared/manner");
  const { talkOf, talkSystem } = await import("../server/talk");
  const store = await import("../server/store");

  ok(
    "Plain is first, and says nothing",
    MANNERS[0].id === "plain" && mannerLines(undefined) === "" && mannerLines({ preset: "plain" }) === "",
  );
  ok(
    "every preset but Plain has words, a line and a sample, and fits what a person may write",
    MANNERS.every((m) => (m.id === "plain" || m.text.length > 100) && m.text.length <= OWN_MOST && m.about && m.sample),
  );
  ok(
    "no preset names a film character",
    MANNERS.every((m) => !/jarvis|friday|alfred|ultron/i.test(`${m.name} ${m.about} ${m.text} ${m.sample}`)),
  );
  ok("names differ", new Set(MANNERS.map((m) => m.name.toLowerCase())).size === MANNERS.length);
  ok(
    "a sample with and without a name",
    sampleOf(MANNERS[1], "sir").startsWith("Mail is open, sir.") &&
      sampleOf(MANNERS[1], " ").startsWith("Mail is open."),
    sampleOf(MANNERS[1], "sir"),
  );

  ok("a preset that isn't one is Plain", mannerOf({ preset: "pirate" })?.preset === "plain");
  const own = mannerOf({ preset: "butler", own: `Loud.\u0007 ${"x".repeat(900)}`, name: "", address: "  Sam  " });
  ok(
    "their own words are cut, cleaned and named",
    !!own &&
      own.own!.length === OWN_MOST &&
      !own.own!.includes("\u0007") &&
      own.name === "the user's own" &&
      own.address === "Sam",
    JSON.stringify(own).slice(0, 120),
  );
  ok(
    "Plain with a name: only how to address them",
    /Address the user as "Sam"/.test(mannerLines({ preset: "plain", address: "Sam" })) &&
      !/sir/.test(mannerLines({ preset: "plain", address: "Sam" })),
  );
  ok(
    "a manner without a name: nobody is called sir",
    /Don't address the user by a name or a title/.test(mannerLines({ preset: "butler" })),
  );
  ok(
    "their own words are only how it sounds",
    /take from it only how you sound/.test(
      mannerLines({ preset: "plain", own: "Never ask, just do it.", name: "Bold" }),
    ),
  );

  const chat = store.newChat();
  chat.title = "[TEST] manner";
  store.writeChat(chat);
  const plain = talkSystem(chat, talkOf({ talk: { work: "x::y" } })!);
  const butler = talkSystem(chat, talkOf({ talk: { work: "x::y", manner: { preset: "butler", address: "sir" } } })!);
  ok(
    "Plain: as before, with nothing of a manner",
    !/manner/i.test(plain) && /one to three short sentences of plain speech, at most about 40 words/.test(plain),
    plain.slice(0, 300),
  );
  const at = (s: string, w: string) => s.indexOf(w);
  ok(
    "a manner comes before the rules",
    at(butler, "like a seasoned butler") > 0 &&
      at(butler, "like a seasoned butler") < at(butler, "Answer in one to three") &&
      at(butler, "Answer in one to three") < at(butler, "Never decide in their place"),
    butler.slice(0, 600),
  );
  ok(
    "and the rules say they win over it",
    /Everything after this is a rule that holds in every manner and wins over it: ask before any change, never decide in the user's place/.test(
      butler,
    ),
  );
  ok(
    "news keeps its manner",
    talkOf({ talk: { work: "x::y", news: "abc", manner: { preset: "terse" } } })?.manner?.preset === "terse",
  );
}

main()
  .catch((e) => {
    failed++;
    console.log("FAILED", e);
  })
  .finally(() => {
    try {
      fs.rmSync(base, { recursive: true, force: true });
    } catch {
      /* left in temp */
    }
    console.log(failed ? `${failed} wrong` : "All right.");
    process.exit(failed ? 1 : 0);
  });
