// What Sharpen reads before it rewrites a message (server/sharpen.ts): the project's CLAUDE.md and AGENTS.md, its top,
// the projects and folders beside them that the message names, and the paths it names; and how the brief is finished.
// No model is asked. Everything is under a new folder in the system's temp folder, removed at the end.
// Run: npx tsx tests/sharpen.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "sharpen-test-"));
const data = path.join(base, "data"),
  code = path.join(base, "code");
process.env.PORTAL_DATA = data;
let failed = 0;
const ok = (name: string, good: boolean, said = "") => {
  if (!good) {
    failed++;
    console.log(`WRONG ${name}${said ? `: ${said.slice(0, 2000)}` : ""}`);
  } else console.log(`ok    ${name}`);
};
const put = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

async function main() {
  // The person's code folder: two projects, and folders beside them that aren't projects.
  const app = path.join(code, "grace_app"),
    hub = path.join(code, "hub"),
    planner = path.join(code, "japan"),
    other = path.join(code, "notes"),
    twin = path.join(code, "notes-copy");
  put(path.join(app, "package.json"), JSON.stringify({ name: "grace-app", scripts: { dev: "vite" } }));
  put(path.join(app, "CLAUDE.md"), "# Grace app\nAlways run npm run typecheck before saying done.\n");
  put(path.join(app, ".env"), "SECRET=1\n");
  put(path.join(hub, "package.json"), JSON.stringify({ name: "hub" }));
  put(
    path.join(hub, "CLAUDE.md"),
    "Before changing a view, read docs/ui.md. Apps carry a copy of kit/kit.css as src/kit.css, unchanged.\n",
  );
  put(path.join(hub, "AGENTS.md"), "Commit straight to main.\n");
  put(path.join(hub, "docs", "ui.md"), "# UI\n");
  put(path.join(hub, "kit", "kit.css"), ":root{}\n");
  put(path.join(planner, "package.json"), JSON.stringify({ name: "local-trip-planner" }));
  put(path.join(planner, "docs", "calendar.md"), "x");
  put(path.join(other, "package.json"), JSON.stringify({ name: "notebook-tool" }));
  put(path.join(twin, "package.json"), JSON.stringify({ name: "notebook-tool" }));

  const { makeProject } = await import("../server/projects");
  const pApp = makeProject(app, "grace_app"),
    pHub = makeProject(hub, "hub");
  const { sharpenContext, namedPlaces, namedPaths, finishBrief, WORKER_RULE } = await import("../server/sharpen");

  // ---- What the message names ----
  const msg =
    "Build Grace a supplies page. Reuse components from hub where possible, and look at how the planner shows its calendar.";
  const named = namedPlaces(msg, app);
  ok(
    "a project is found by its name",
    named.some((p) => p.folder === hub && p.project?.id === pHub.id),
    JSON.stringify(named),
  );
  ok(
    "a folder beside the projects is found by a word only it has (the planner: local-trip-planner)",
    named.some((p) => p.folder === planner && !p.project && p.said === "planner"),
    JSON.stringify(named),
  );
  ok("the project worked in isn't listed as named", !named.some((p) => p.folder === app));
  ok(
    "a word two folders share names neither",
    !namedPlaces("use the notebook ideas", app).length,
    JSON.stringify(namedPlaces("use the notebook ideas", app)),
  );
  ok(
    "a folder named in full is found",
    namedPlaces("copy what notes-copy does", app).some((p) => p.folder === twin),
  );
  ok(
    "words in passing name nothing",
    !namedPlaces("make it nice, like a hub of sorts".replace("hub", "centre"), app).length,
  );

  // ---- What it's told ----
  const told = sharpenContext(msg, app, pApp);
  ok(
    "the project worked in, with its CLAUDE.md",
    /Project: grace_app/.test(told) && told.includes("Always run npm run typecheck"),
    told,
  );
  ok(
    "the named project, with its CLAUDE.md and AGENTS.md",
    told.includes(`the project hub at ${hub}`) &&
      told.includes("Apps carry a copy of kit/kit.css as src/kit.css, unchanged.") &&
      told.includes("Its AGENTS.md:\nCommit straight to main."),
    told,
  );
  ok("the named project's docs are listed", /In its docs\/: ui\.md/.test(told), told);
  ok(
    "the named folder beside them",
    told.includes(`the folder japan at ${planner} (beside the person's projects)`) &&
      /In its docs\/: calendar\.md/.test(told),
    told,
  );
  ok("a file kept from the model isn't read", !told.includes("SECRET"));

  const paths = namedPaths("follow docs/ui.md, copy kit/kit.css, and see ./.env and nothing/here.md", [
    { folder: app, guard: { folder: app, extras: [], hide: ["**/.env"], roots: [app] } },
    { folder: hub, guard: { folder: hub, extras: [], hide: [], roots: [hub] } },
  ]);
  ok(
    "named paths are found where they are",
    paths.some((p) => p.includes(path.join(hub, "docs", "ui.md"))) &&
      paths.some((p) => p.includes(path.join(hub, "kit", "kit.css"))),
    paths.join("\n"),
  );
  ok("a hidden or missing path isn't", !paths.some((p) => /\.env|nothing/.test(p)), paths.join("\n"));
  const folderSaid = namedPaths(`look in "${hub}"`, []);
  ok(
    "a folder by its full path, with what it holds",
    folderSaid.length === 1 && /holding .*docs\/.*kit\//.test(folderSaid[0]),
    folderSaid.join("\n"),
  );
  ok("nothing known, nothing told", sharpenContext("hello", "", null) === "");

  // ---- The brief as it comes back ----
  const brief =
    "Add a supplies page to grace_app.\n\n**Steps:**\n1. Read hub/docs/ui.md first, unless there's a reason not to; then say why.\n\n**Constraints:**\n- Local only.\n\n**Done when:**\n- The page shows supplies.\n\n**Open questions:**\n- Which supplies?";
  ok("a brief that isn't split is left as it is", finishBrief(brief, "add a supplies page") === brief);
  const swarmed = finishBrief(brief, "add a supplies page, swarm it");
  ok(
    "a swarm's brief gets the workers' rule at the end of its constraints",
    swarmed.includes(`- Local only.\n- ${WORKER_RULE}\n\n**Done when:**`),
    swarmed,
  );
  ok("…once", finishBrief(swarmed, "swarm it") === swarmed);
  ok(
    "a fence and a lead-in come off",
    finishBrief("Here is the sharpened message:\n\n```\nDo it.\n```", "x") === "Do it.",
  );
  ok(
    "a swarm's brief without labels gets the rule last",
    finishBrief("Do it all.", "swarm this").endsWith(`\n\n${WORKER_RULE}`),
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
