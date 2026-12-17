// What the harness writes, line by line: its session, the model's words and thinking as they stream, the tool calls
// and their results, our messages it took up, its questions (control requests) and its result.
import { contextOf } from "../context";
import { ask } from "./ask";
import { done } from "./done";
import { hook } from "./hooks";
import { cutOff, end, recount } from "./life";
import type { Turn } from "./state";
import { stepOf } from "./steps";
import { control, show, write } from "./talk";

/** One line the harness wrote (a JSON object). */
export const line = (t: Turn, text: string) => {
  const { r, untaken, streamed, sent, asks, watch, planHooks, pickedUp } = t;
  let ev: any;
  try {
    ev = JSON.parse(text);
  } catch {
    return;
  }
  if (ev.type === "system" && ev.subtype === "background_tasks_changed") {
    t.bg = (Array.isArray(ev.tasks) ? ev.tasks : []).map((t: any) => ({
      id: String(t.task_id || ""),
      description: String(t.description || "a background task"),
    }));
    clearTimeout(t.bgQuiet);
    // (The last one finished: its turn should start now. If none does, the run ends after a while all the same.)
    if (!t.bg.length && t.idle)
      t.bgQuiet = setTimeout(() => {
        if (t.idle && !untaken.size && !t.bg.length) end(t);
      }, 30_000);
  } else if (ev.type === "system" && ev.subtype === "task_notification") {
    // (A job finished: the harness takes it up in a turn of its own, which is under way from here.)
    t.idle = false;
    clearTimeout(t.bgQuiet);
  } else if (ev.type === "system" && ev.subtype === "init") {
    if (typeof ev.session_id === "string") {
      r.chat.code = {
        folder: r.folder,
        allow: r.allow,
        session: ev.session_id,
        ...(r.chat.code?.context ? { context: r.chat.code.context } : {}),
      };
      r.save();
    }
    // (Its first turn: how much it reads at once is asked now, so the ring is there while it works.)
    if (!r.chat.code?.context)
      void control(t, { subtype: "get_context_usage" }, 10_000).then((u) => {
        const c = contextOf(u);
        if (c && r.chat.code && !r.chat.code.context && !t.settled) {
          r.chat.code.context = c;
          r.send({ type: "context", context: c });
        }
      });
  } else if (ev.type === "stream_event") {
    const e = ev.event || {},
      own = !ev.parent_tool_use_id;
    // (A helper's own words aren't the answer: what it found comes back as its step's result.)
    if (e.type === "message_start" && own) {
      if (e.message?.id) streamed.add(e.message.id);
      t.gap = true;
    } else if (e.type === "content_block_start" && e.content_block?.type === "tool_use")
      show(
        t,
        stepOf(
          t,
          String(e.content_block.id),
          String(e.content_block.name),
          e.content_block.input,
          ev.parent_tool_use_id,
        ),
      );
    else if (e.type === "content_block_delta" && own) {
      const d = e.delta || {};
      t.chars += String(d.thinking || d.text || d.partial_json || "").length;
      if (d.type === "thinking_delta" && d.thinking) r.grow("thinking", d.thinking);
      if (d.type === "text_delta" && d.text) {
        // (Text after a pause for another request to the model, with no step in between: a new paragraph.)
        const last = r.parts.at(-1);
        r.grow("text", t.gap && last?.type === "text" && last.text.trim() ? `\n\n${d.text}` : d.text);
        t.gap = false;
      }
    }
  } else if (ev.type === "assistant") {
    // How much it read for this answer: the ring fills while it works (the parts are counted when the turn ends).
    const use = ev.message?.usage,
      was = r.chat.code?.context;
    // (Where this answer is in the session, so the conversation can go on from it later: CodeState.fork.)
    const reply = r.chat.messages.at(-1);
    if (!ev.parent_tool_use_id && typeof ev.uuid === "string" && r.chat.code?.session && reply?.role === "assistant")
      reply.resume = { session: r.chat.code.session, at: ev.uuid };
    if (use && was && !ev.parent_tool_use_id && ev.message?.model !== "<synthetic>") {
      const used =
        (Number(use.input_tokens) || 0) +
        (Number(use.cache_read_input_tokens) || 0) +
        (Number(use.cache_creation_input_tokens) || 0) +
        (Number(use.output_tokens) || 0);
      if (used > 0 && Math.abs(used - t.lastUsed) > was.budget / 200) {
        t.lastUsed = used;
        r.send({ type: "context", context: { ...was, used } });
      }
      recount(t);
    }
    for (const b of ev.message?.content || []) {
      if (b?.type === "tool_use") show(t, stepOf(t, String(b.id), String(b.name), b.input, ev.parent_tool_use_id));
      // (Not streamed, as some servers do: the text as a whole.)
      else if (
        b?.type === "text" &&
        b.text &&
        !ev.parent_tool_use_id &&
        !streamed.has(ev.message?.id) &&
        ev.message?.model !== "<synthetic>"
      )
        r.grow("text", b.text);
    }
  } else if (ev.type === "user" && ev.isReplay) {
    // The harness has given the model one of our messages: one the person sent meanwhile shows in the answer here.
    const uuid = String(ev.uuid || ""),
      q = sent.get(uuid);
    untaken.delete(uuid);
    t.idle = false;
    if (t.interrupted) {
      cutOff(t);
      t.interrupted = false;
    }
    if (q) {
      pickedUp(q);
      t.gap = false;
    }
  } else if (ev.type === "control_response") {
    asks.get(String(ev.response?.request_id || ""))?.(
      ev.response?.subtype === "success" ? (ev.response.response ?? {}) : null,
    );
  } else if (ev.type === "user") {
    const blocks = Array.isArray(ev.message?.content) ? ev.message.content : [];
    const results = blocks.filter((b: any) => b?.type === "tool_result");
    for (const b of results) done(t, b, results.length === 1 ? ev.tool_use_result : null);
    if (results.length && !ev.parent_tool_use_id) recount(t);
  } else if (ev.type === "control_request") {
    if (ev.request?.subtype === "can_use_tool") void ask(t, ev);
    else if (ev.request?.subtype === "hook_callback" && (watch || planHooks)) hook(t, ev);
    else
      write(t, {
        type: "control_response",
        response: { subtype: "error", request_id: ev.request_id, error: "Not supported here." },
      });
  } else if (ev.type === "result") {
    t.result = ev;
    t.result.cut = t.interrupted;
    t.idle = true;
    if (t.interrupted) cutOff(t);
    // How full its context is now (it says so itself, without asking the model). Then the run ends; with a message
    // of the person's still waiting, the harness goes on with it by itself.
    void control(t, { subtype: "get_context_usage" }, 10_000).then((u) => {
      const c = contextOf(u);
      if (c && r.chat.code && !t.settled) {
        r.chat.code.context = c;
        t.lastUsed = c.used;
        r.send({ type: "context", context: c });
        r.save();
      }
      if (t.idle && !untaken.size && !t.bg.length) end(t);
    });
  }
};
