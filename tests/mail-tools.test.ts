// The chat's mail tools (server/apps/mail.ts) against the stand-in mailbox (tests/mail-fake.ts), without a browser: a
// stub in place of the Mail page hears the commands (server/mail-desk.ts) and answers them, keeping an email being
// written the way the page's compose window would. Checks that what's described becomes the right search, that the
// draft's fields reach the window, that a field the person changed is left alone, and that nothing is sent or moved
// without the person's yes (a chat's asking card, conversation mode's change_confirm after their next message).
// Run: npx tsx tests/mail-tools.test.ts   (no model, no network, nothing outside a temp folder)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "mail-tools-"));
process.env.PORTAL_DATA = base;
process.env.MAIL_FAKE = "1";

let failed = 0;
const ok = (name: string, good: boolean, said = "") => {
  if (!good) {
    failed++;
    console.log(`WRONG ${name}${said ? `: ${said}` : ""}`);
  }
};

async function main() {
  const { mailApp, mailQuery } = await import("../server/apps/mail");
  const desk = await import("../server/mail-desk");
  const fake = await import("./mail-fake");
  const google = await import("../server/google");
  const store = await import("../server/store");
  const { callOwn } = await import("../server/own/tools");
  type Cmd = import("../shared/mail-desk").DeskCommand;
  type Compose = import("../shared/mail-desk").DeskCompose;

  // ---- What's described becomes Gmail's search
  ok(
    "query: sender, word, year",
    mailQuery({ from: "steam", words: "warframe", year: 2026 }) ===
      "from:steam warframe after:2026/01/01 before:2027/01/01",
    mailQuery({ from: "steam", words: "warframe", year: 2026 }),
  );
  ok(
    "query: name with a space, attachment, unread",
    mailQuery({ from: "Anna Berger", has_attachment: true, unread: "true" }) ===
      'from:"Anna Berger" has:attachment is:unread',
  );
  ok(
    "query: subject words, dates, place",
    mailQuery({ subject: "invoice december", after: "2026-12-01", before: "2026-12-31", place: "anywhere" }) ===
      "subject:(invoice december) after:2026/12/01 before:2026/12/31 in:anywhere",
  );
  ok(
    "query: newer_than and raw words",
    mailQuery({ newer_than: "3M", query: "filename:pdf" }) === "newer_than:3m filename:pdf",
  );
  ok("query: nothing given", mailQuery({ year: "soon", newer_than: "lots" }) === "");

  // ---- A stub of the page: it hears the commands and keeps a compose window
  const heard: Cmd[] = [];
  let compose: Compose | null = null;
  /** The person typing into the window after the tool read it, just before its change arrives. */
  let typing: Partial<Compose> | null = null;
  const stop = desk.watchDesk((cmd) => {
    heard.push(cmd);
    const ack = (a: object) => setTimeout(() => desk.deskReport({ ack: { id: cmd.id, compose, ...a } as any }), 5);
    if (cmd.do === "compose") {
      const d = cmd.draft as Record<string, string>;
      compose = {
        kind: d.reply ? "reply" : d.forward ? "forward" : "new",
        account: d.account,
        to: d.to || "",
        cc: d.cc || "",
        bcc: "",
        subject: d.subject || "",
        body: d.text || "",
        files: [],
      };
      return ack({ ok: true });
    }
    if (cmd.do === "fill") {
      if (!compose) return ack({ ok: false, error: "No email is being written." });
      if (typing) {
        compose = { ...compose, ...typing };
        typing = null;
      }
      const changed: string[] = [],
        kept: string[] = [];
      for (const f of ["to", "cc", "bcc", "subject", "body"] as const) {
        const v = cmd.set[f];
        if (v === undefined) continue;
        if (cmd.base[f] === compose[f]) {
          compose = { ...compose, [f]: v };
          changed.push(f);
        } else kept.push(f);
      }
      if (cmd.set.add) {
        compose = { ...compose, body: `${compose.body}\n\n${cmd.set.add}`.trim() };
        changed.push("a paragraph added");
      }
      return ack({ ok: true, changed, kept });
    }
    if (cmd.do === "send") {
      if (!compose) return ack({ ok: false, error: "No email is being written any more." });
      const c = compose;
      google.sendMail(c.account, { to: c.to, cc: c.cc, subject: c.subject, text: c.body }).then(
        () => {
          compose = null;
          ack({ ok: true });
        },
        (e) => ack({ ok: false, error: e.message }),
      );
      return;
    }
    ack({ ok: true });
  });
  // The list Mail shows after a search: what the page would report.
  const showList = async (q: string) => {
    const got = await google.listThreads(fake.FAKE_ACCOUNT, { query: q, max: 25 });
    desk.deskReport({
      state: {
        query: q,
        place: "Search",
        items: got.threads.map((t) => ({
          account: t.account,
          id: t.id,
          from: t.from,
          subject: t.subject,
          date: t.date,
        })),
        open: null,
      },
    });
  };

  const chat = store.newChat();
  chat.title = "[TEST] mail tools";
  store.writeChat(chat);
  const asked: string[] = [];
  let answer = false;
  const ctx = {
    chat: chat.id,
    signal: new AbortController().signal,
    status: () => {},
    ask: async (q: string) => {
      asked.push(q);
      return answer;
    },
  };
  const app = mailApp("chat"),
    tool = (name: string) => app.tools.find((t) => t.name === name)!;
  ok(
    "every tool has a saying",
    app.tools.every((t) => typeof t.saying === "string" && t.saying.length > 3),
    app.tools
      .filter((t) => !t.saying)
      .map((t) => t.name)
      .join(", "),
  );

  // ---- Find and show: Steam, Warframe, this year
  const found = await tool("mail_search").run(
    { from: "steam", words: "warframe", year: new Date().getFullYear() },
    ctx,
  );
  const search = heard.find((c) => c.do === "search") as Extract<Cmd, { do: "search" }> | undefined;
  ok(
    "the search reaches Mail",
    search?.q ===
      `from:steam warframe after:${new Date().getFullYear()}/01/01 before:${new Date().getFullYear() + 1}/01/01`,
    JSON.stringify(search),
  );
  ok(
    "three Warframe purchases this year",
    /3 conversations/.test(found.text) && (found.text.match(/^\d\. Steam/gm) || []).length === 3,
    found.text,
  );
  ok("newest first", /1\. Steam · 20 Nov/.test(found.text), found.text);
  ok("not last year's", !/2025/.test(found.text), found.text);
  await showList(search!.q);

  // ---- "Open the second one", "the next one", "back to the list"
  const second = await tool("mail_open").run({ which: "2" }, ctx);
  const opened = heard.at(-1) as Extract<Cmd, { do: "open" }>;
  ok(
    "the second one is opened in Mail",
    opened.do === "open" && opened.thread === desk.deskState().items[1].id,
    JSON.stringify(opened),
  );
  ok("its text comes back", /Prime Access/.test(second.text) && /\(2 of 3\)/.test(second.text), second.text);
  desk.deskReport({
    state: { open: { account: fake.FAKE_ACCOUNT, id: opened.thread, subject: "Thank you for your Steam purchase!" } },
  });
  const next = await tool("mail_open").run({ which: "next" }, ctx);
  ok("the next one", /370 Platinum/.test(next.text) && /\(3 of 3\)/.test(next.text), next.text);
  await tool("mail_back").run({}, ctx);
  ok("back to the list", heard.at(-1)?.do === "list");
  let refusedOk = false;
  try {
    await tool("mail_open").run({ which: "7" }, ctx);
  } catch (e) {
    refusedOk = /no number 7/.test((e as Error).message);
  }
  ok("a number that isn't there is said so", refusedOk);

  // ---- Writing: the window opens with the fields, and changes as told
  const opening = await tool("mail_write").run(
    { to: "Anna Berger <anna.berger@example.org>", subject: "Friday", body: "Hi Anna,\n\nI'll bring dessert.\n\nYou" },
    ctx,
  );
  const comp = heard.at(-1) as Extract<Cmd, { do: "compose" }>;
  ok(
    "compose gets the fields",
    comp.do === "compose" &&
      comp.draft.to === "Anna Berger <anna.berger@example.org>" &&
      comp.draft.subject === "Friday" &&
      /dessert/.test(String(comp.draft.text)) &&
      comp.draft.account === fake.FAKE_ACCOUNT,
    JSON.stringify(comp),
  );
  ok(
    "the answer shows the window's fields",
    /Subject: Friday/.test(opening.text) && /not sent/i.test(opening.text),
    opening.text,
  );
  let busy = false;
  try {
    await tool("mail_write").run({ to: "x@example.org" }, ctx);
  } catch (e) {
    busy = /being written already/.test((e as Error).message);
  }
  ok("a second email doesn't throw the first away", busy);
  const filled = await tool("mail_fill").run({ subject: "Dinner on Friday", add: "See you at 7." }, ctx);
  const fillCmd = heard.at(-1) as Extract<Cmd, { do: "fill" }>;
  ok(
    "fill sends what it read as the base",
    fillCmd.do === "fill" && fillCmd.base.subject === "Friday" && fillCmd.set.add === "See you at 7.",
    JSON.stringify(fillCmd),
  );
  ok(
    "fill: the window changed",
    compose!.subject === "Dinner on Friday" &&
      /See you at 7\./.test(compose!.body) &&
      /Changed: subject/.test(filled.text),
    filled.text,
  );
  // The person types into the subject while the model rewrites it: their words stay.
  typing = { subject: "Dinner on Friday!!" };
  const clash = await tool("mail_fill").run({ subject: "Friday dinner" }, ctx);
  ok(
    "what the person typed stays",
    compose!.subject === "Dinner on Friday!!" && /Left as the user/.test(clash.text),
    `${compose!.subject} | ${clash.text}`,
  );
  // The person adds a line by hand; the model, not having seen it, rewrites the text: their line isn't lost.
  compose = { ...compose!, body: `${compose!.body}\nP.S. Ben will be late.` };
  const shorter = await tool("mail_fill").run({ body: "Hi Anna, I'll bring dessert. See you at 7!" }, ctx);
  ok(
    "a rewrite doesn't drop what the person typed",
    /P\.S\. Ben will be late/.test(compose!.body) &&
      /Left as the user/.test(shorter.text) &&
      /P\.S\. Ben/.test(shorter.text),
    `${compose!.body} | ${shorter.text}`,
  );
  const again = await tool("mail_fill").run(
    { body: "Hi Anna, I'll bring dessert. See you at 7!\nP.S. Ben will be late." },
    ctx,
  );
  ok(
    "written again on their version, it's taken",
    /^Changed: body/.test(again.text) && compose!.body.startsWith("Hi Anna, I'll bring dessert."),
    again.text,
  );
  compose = { ...compose!, body: "Hi Anna,\n\nI'll bring dessert.\n\nYou\n\nSee you at 7." };
  await tool("mail_read_draft").run({}, ctx);
  const draft = await tool("mail_read_draft").run({}, ctx);
  ok(
    "the draft read back has their words",
    /Subject: Dinner on Friday!!/.test(draft.text) && /I'll bring dessert/.test(draft.text),
    draft.text,
  );

  // ---- Sending: never without a yes
  answer = false;
  const no = await tool("mail_send").run({}, ctx);
  ok(
    "asked before sending",
    /^Send the email to Anna Berger <anna\.berger@example\.org> with the subject "Dinner on Friday!!"/.test(
      asked.at(-1) || "",
    ),
    asked.at(-1),
  );
  ok(
    "a no sends nothing",
    fake.sentLog.length === 0 && !heard.some((c) => c.do === "send") && /said no/.test(no.text),
    no.text,
  );
  answer = true;
  const yes = await tool("mail_send").run({}, ctx);
  ok(
    "a yes sends what the window shows",
    fake.sentLog.length === 1 &&
      fake.sentLog[0].subject === "Dinner on Friday!!" &&
      /See you at 7/.test(fake.sentLog[0].text) &&
      /^Sent to/.test(yes.text),
    `${JSON.stringify(fake.sentLog)} ${yes.text}`,
  );
  let none = false;
  try {
    await tool("mail_send").run({}, ctx);
  } catch (e) {
    none = /No email is being written/.test((e as Error).message);
  }
  ok("nothing to send once it's gone", none);

  // ---- In conversation mode: asked aloud, done only after the person's next message
  const talk = mailApp("talk"),
    tt = (name: string) => talk.tools.find((t) => t.name === name)!;
  const tctx = { chat: chat.id, signal: ctx.signal, status: () => {} };
  await showList("from:anna");
  const reply = await tt("mail_write")
    .run({ kind: "reply", which: "1", body: "See you then!" }, tctx)
    .catch((e) => ({ text: `ERR ${(e as Error).message}` }));
  const rc = heard.filter((c) => c.do === "compose").at(-1) as Extract<Cmd, { do: "compose" }>;
  ok(
    "a reply goes to the sender, Re: the subject",
    rc.draft.to === "Anna Berger <anna.berger@example.org>" &&
      rc.draft.subject === "Re: Dinner on Friday?" &&
      !!rc.draft.reply &&
      !!rc.open,
    `${JSON.stringify(rc)} ${reply.text}`,
  );
  const sentBefore = fake.sentLog.length;
  const aloud = await tt("mail_send").run({}, tctx);
  ok(
    "by voice: asked aloud, not sent",
    /Not done yet/.test(aloud.text) && /Re: Dinner on Friday\?/.test(aloud.text) && fake.sentLog.length === sentBefore,
    aloud.text,
  );
  // (No answer from the person yet: change_confirm refuses.)
  let early = "";
  try {
    await callOwn("change_confirm", { allow: true }, { chatId: chat.id, kind: "talk", byPerson: true });
  } catch (e) {
    early = (e as Error).message;
  }
  ok(
    "confirming before they answered is refused",
    /hasn't answered/.test(early) && fake.sentLog.length === sentBefore,
    early,
  );
  let news = "";
  try {
    await callOwn("change_confirm", { allow: true }, { chatId: chat.id, kind: "talk", byPerson: false });
  } catch (e) {
    news = (e as Error).message;
  }
  ok("news of a task can't confirm", /news from a task/.test(news), news);
  const c2 = store.readChat(chat.id)!;
  c2.messages.push({ role: "user", text: "yes, send it", at: Date.now() + 5 });
  store.writeChat(c2);
  const done = await callOwn("change_confirm", { allow: true }, { chatId: chat.id, kind: "talk", byPerson: true });
  ok(
    "their yes sends it",
    fake.sentLog.length === sentBefore + 1 &&
      fake.sentLog.at(-1)!.subject === "Re: Dinner on Friday?" &&
      /^Sent/.test(done.text),
    `${done.text} ${JSON.stringify(fake.sentLog.at(-1))}`,
  );

  // ---- Organising: asked too
  await showList("from:figma");
  const figma = desk.deskState().items[0];
  answer = false;
  await tool("mail_organize").run({ action: "archive", which: "1" }, ctx);
  ok(
    "archiving is asked",
    /^Archive: "What's new in Figma: December" from Figma\?$/.test(asked.at(-1) || ""),
    asked.at(-1),
  );
  ok("a no archives nothing", fake.labelsOf(figma.id).includes("INBOX"));
  const askedSoFar = asked.length;
  const starred = await tool("mail_organize").run({ action: "star", which: "1" }, ctx);
  ok(
    "a star on one isn't asked",
    asked.length === askedSoFar && /^Starred: "What's new in Figma/.test(starred.text),
    starred.text,
  );
  answer = true;
  const archived = await tool("mail_organize").run({ action: "archive", which: "1" }, ctx);
  ok("a yes archives it", !fake.labelsOf(figma.id).includes("INBOX") && /Archived/.test(archived.text), archived.text);

  // ---- No window: a search still answers; writing becomes a card
  stop();
  const alone = await tool("mail_search").run({ from: "bahn" }, ctx);
  ok(
    "search without a window",
    /No window has Mail loaded/.test(alone.text) && /Buchungsbestätigung/.test(alone.text),
    alone.text,
  );
  const card = await tool("mail_write").run(
    { to: "mia.chen@example.com", subject: "Book club", body: "I can host." },
    ctx,
  );
  ok(
    "writing without a window: a card",
    !!card.card && card.card.actions?.[0].do === "open" && /NOT been sent/.test(card.text),
    card.text,
  );
}

main().then(
  () => {
    fs.rmSync(base, { recursive: true, force: true });
    console.log(failed ? `${failed} WRONG` : "mail tools: all right");
    process.exit(failed ? 1 : 0);
  },
  (e) => {
    console.error(e);
    fs.rmSync(base, { recursive: true, force: true });
    process.exit(1);
  },
);
