// What voice input does with the text: pieces joined where they meet (shared/voicetext.ts), and conversation mode's
// "Tidy what I say" (src/voice/tidy.ts).
// Run: npx tsx tests/voice-text.test.ts
import { correctNames, joinSaid, joinText, soundOf } from "../shared/voicetext";
import { tidy } from "../src/voice/tidy";

let failed = 0;
const same = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failed++;
    console.log(`WRONG ${name}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
  }
};

// ---- Joining ----
same("empty sides", [joinText("", "Hello."), joinText("Hello.", "")], ["Hello.", "Hello."]);
same(
  "two sentences stay two",
  joinText("Open the finance module.", "And show me last month."),
  "Open the finance module. And show me last month.",
);
same("a piece that didn't end goes on small", joinText("How much would", "That cost?"), "How much would that cost?");
same(
  "a German noun keeps its capital",
  joinText("Zeig mir die", "Rechnung von gestern."),
  "Zeig mir die Rechnung von gestern.",
);
same("a name keeps its capital", joinText("Ask", "Strata to load it."), "Ask Strata to load it.");
same("I stays I", joinText("and then", "I left."), "and then I left.");
same(
  "a forced cut's word once",
  joinText("tell me about the", "the weather tomorrow.", true),
  "tell me about the weather tomorrow.",
);
same(
  "a forced cut: the model's full stop goes",
  joinText("I want to compare the.", "The prices next.", true),
  "I want to compare the prices next.",
);
same("a pause: a word said twice stays twice", joinText("Are we,", "are we here?"), "Are we, are we here?");

// ---- Conversation mode's two goes sent as one ----
same(
  "a fragment goes on",
  joinSaid("I think we should.", "Move the release to next week."),
  "I think we should move the release to next week.",
);
same(
  "after about",
  joinSaid("I was thinking about", "The trip we talked about yesterday."),
  "I was thinking about the trip we talked about yesterday.",
);
same(
  "two sentences stay two",
  joinSaid("Load the Qwen model in Strata.", "Then start the benchmark."),
  "Load the Qwen model in Strata. Then start the benchmark.",
);
same(
  "a small word after no full stop",
  joinSaid("Okay, so the Twitch subscription", "When does it renew?"),
  "Okay, so the Twitch subscription when does it renew?",
);
same("a question stays", joinSaid("What is it for?", "The invoice."), "What is it for? The invoice.");
same(
  "I stays I",
  joinSaid("I wanted to ask about", "I mean the invoice."),
  "I wanted to ask about I mean the invoice.",
);
same(
  "German nouns keep their capital",
  joinSaid("Ich wollte die", "Rechnung sehen."),
  "Ich wollte die Rechnung sehen.",
);
same("German small words go on", joinSaid("Also ich wollte", "Dass du kommst."), "Also ich wollte dass du kommst.");

// ---- Names it should know ----
const names = [
  { word: "Archmarshal" },
  { word: "Strata" },
  { word: "Qwen", model: true },
  { word: "Ollama" },
  { word: "Quartermaster" },
  { word: "GitHub" },
  { word: "Whisper" },
];
const fix = (t: string) => correctNames(t, names);
same(
  "heard as two words",
  fix("Open Arc Marshall and show me the projects."),
  "Open Archmarshal and show me the projects.",
);
same("a letter off", fix("Open Archmarshall and show me."), "Open Archmarshal and show me.");
same(
  "German spelling",
  fix("Öffne Archmarschal und zeig mir die Projekte."),
  "Öffne Archmarshal und zeig mir die Projekte.",
);
same("a sound off, long name", fix("Öffne Arschmars Hal und zeig mir alles."), "Öffne Archmarshal und zeig mir alles.");
same("a model before model", fix("Ask Strada to load the Quinn model."), "Ask Strata to load the Qwen model.");
same(
  "a model run into Modell",
  fix("Lade bitte das Quenmodell und das Quinn-Modell."),
  "Lade bitte das Qwen-Modell und das Qwen-Modell.",
);
same("two words, same letters", fix("It is ready on Git Hub."), "It is ready on GitHub.");
same("a short name without its place: left", fix("Quinn said the Queen was here."), "Quinn said the Queen was here.");
same(
  "small letters are words: left",
  fix("the rock strata and a quinn model, then whisper to me"),
  "the rock strata and a quinn model, then whisper to me",
);
same(
  "already right",
  fix("Archmarshal, Strata, the Qwen model, GitHub."),
  "Archmarshal, Strata, the Qwen model, GitHub.",
);
same("across a comma: left", fix("Arc, Marshall said."), "Arc, Marshall said.");
same(
  "ordinary words: left",
  fix("Started the Strategy. Start a Stream. Whispers and Quarters."),
  "Started the Strategy. Start a Stream. Whispers and Quarters.",
);
same(
  "a name and the word after it: left",
  fix("Open the Quartermaster app and the Strata server."),
  "Open the Quartermaster app and the Strata server.",
);
same("a number: left", fix("Strata2 runs."), "Strata2 runs.");
same(
  "sounds",
  [soundOf("Archmarshal"), soundOf("Arc Marshall"), soundOf("Qwen"), soundOf("Quinn")],
  ["arkmrsl", "arkmrsl", "kwn", "kwn"],
);

// ---- Tidy: the person's own sentences ----
same(
  "fillers and a restart",
  tidy("Uh okay, yeah. Um well okay, the Twitch, the f uh…"),
  "Okay, yeah. Well okay, the Twitch, the…",
);
same(
  "a word twice",
  tidy("Okay. What what do you think about my finances at…"),
  "Okay. What do you think about my finances at…",
);
same("two words twice", tidy("Yep. Are we are we here?"), "Yep. Are we here?");
same(
  "a filler mid-sentence",
  tidy("How much would That costs uh the cost yearly then."),
  "How much would That costs the cost yearly then.",
);
same(
  "unsure: left",
  tidy("No no I One to I wanted you to tell me in which app I am right now."),
  "No no I One to I wanted you to tell me in which app I am right now.",
);
same(
  "nothing to do",
  tidy("Are there any differences in speed slash using it in different countries for that plan?"),
  "Are there any differences in speed slash using it in different countries for that plan?",
);
// ---- Tidy: more ----
same(
  "restart with a question mark",
  tidy("What? What do you think about my finances?"),
  "What do you think about my finances?",
);
same("several", tidy("Can you can you check the the invoice from Hetzner?"), "Can you check the invoice from Hetzner?");
same(
  "a sentence a filler began",
  tidy("How much would that cost? Uh the cost yearly, then."),
  "How much would that cost? The cost yearly, then.",
);
same("German", tidy("Ähm kannst du kannst du mir die Rechnung zeigen."), "Kannst du mir die Rechnung zeigen.");
same("German, a filler with a comma", tidy("Also, äh, ich wollte fragen."), "Also, ich wollte fragen.");
same(
  "meant twice (English)",
  tidy("I know that that is true and I had had enough."),
  "I know that that is true and I had had enough.",
);
same(
  "meant twice (German)",
  tidy("Die Leute, die die Rechnung bezahlt haben."),
  "Die Leute, die die Rechnung bezahlt haben.",
);
same("no, no", tidy("No, no, the other one."), "No, no, the other one.");
same("numbers stay", tidy("It costs 20 20 euros."), "It costs 20 20 euros.");
same("not across a sentence's end", tidy("Go. Go."), "Go. Go.");
same("a question twice stays", tidy("Really? Really?"), "Really? Really?");
same("only a filler stays", tidy("Hm?"), "Hm?");
same("er is a German word", tidy("Er hat gesagt, dass er kommt."), "Er hat gesagt, dass er kommt.");
same("a filler's full stop stays", tidy("Okay, um. So what now?"), "Okay. So what now?");
same("names and case stay", tidy("Load Qwen in Strata, um, then GitHub."), "Load Qwen in Strata, then GitHub.");

if (failed) {
  console.log(`${failed} wrong`);
  process.exit(1);
}
console.log("voice text: all right");
