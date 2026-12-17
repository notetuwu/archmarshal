// The words that ask for a message's work to be split among helpers (server/code/harness.ts, asksSwarm), and the ones
// that only mention a swarm in passing. Run: npx tsx --test tests/swarm-words.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { asksSwarm } from "../server/code/harness";

test("asking for helpers", () => {
  for (const yes of [
    "swarm it",
    "Fix the menus, the icons and the dialog. Swarm it!",
    "zerg it",
    "zerg rush this please",
    "swarm: the seven points below",
    "Do the list below. zerg",
    "split it into helpers",
    "split the work up among agents",
    "use helpers for this",
    "use subagents",
    "teil es auf",
    "mach das mit Helfern",
  ]) {
    assert.ok(asksSwarm(yes), `should ask: ${yes}`);
  }
  for (const no of [
    "a swarm of bees on the map",
    "the zerg race in StarCraft is fast",
    "split it into two files",
    "use the helper function",
    "the swarming pattern",
  ]) {
    assert.ok(!asksSwarm(no), `shouldn't ask: ${no}`);
  }
});
