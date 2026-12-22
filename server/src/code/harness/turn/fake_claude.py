# A stand-in for Claude Code in the harness's tests: it speaks the same lines (stream-json) and never calls a model.
# What it does is picked by the first word of the person's message (a scenario below). It notes its arguments, its
# process id and every line it's sent in fake-claude.log in the folder it runs in, for the test to read.
import json, os, subprocess, sys, time

log = open(os.path.join(os.getcwd(), "fake-claude.log"), "a", encoding="utf-8")


def note(kind, v):
    log.write(json.dumps({"k": kind, "v": v}) + "\n")
    log.flush()


def say(o):
    sys.stdout.write(json.dumps(o) + "\n")
    sys.stdout.flush()


USAGE = {"maxTokens": 200000, "totalTokens": 1234, "autoCompactThreshold": 150000,
         "categories": [{"id": "system_prompt", "kind": "used", "tokens": 1234}]}


def read():
    """The next line it's sent (None: its input was closed). What the harness asks of it is answered on the way."""
    while True:
        raw = sys.stdin.readline()
        if not raw:
            return None
        ev = json.loads(raw)
        note("in", ev)
        if ev.get("type") == "control_request":
            sub = ev["request"].get("subtype")
            body = USAGE if sub == "get_context_usage" else {}
            say({"type": "control_response", "response": {"subtype": "success", "request_id": ev["request_id"], "response": body}})
            if sub == "get_context_usage":
                continue
        return ev


def expect(pred):
    while True:
        ev = read()
        if ev is None or pred(ev):
            return ev


def answer_to(rid):
    return expect(lambda e: e.get("type") == "control_response" and e["response"].get("request_id") == rid)


def ask(rid, tool, use, inp, **more):
    say({"type": "control_request", "request_id": rid,
         "request": {"subtype": "can_use_tool", "tool_name": tool, "tool_use_id": use, "input": inp, **more}})
    r = answer_to(rid)
    return r["response"]["response"] if r else {}


def call(msg, use, tool, inp, parent=None):
    ev = {"type": "assistant", "message": {"id": msg, "content": [{"type": "tool_use", "id": use, "name": tool, "input": inp}]}}
    if parent:
        ev["parent_tool_use_id"] = parent
    say(ev)


def result(use, content, error=False, extra=None, parent=None):
    ev = {"type": "user", "message": {"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": use, "content": content, "is_error": error}]}}
    if extra is not None:
        ev["tool_use_result"] = extra
    if parent:
        ev["parent_tool_use_id"] = parent
    say(ev)


def words(msg, *parts, parent=None):
    def ev(e):
        o = {"type": "stream_event", "event": e}
        if parent:
            o["parent_tool_use_id"] = parent
        return o
    say(ev({"type": "message_start", "message": {"id": msg}}))
    for p in parts:
        say(ev({"type": "content_block_delta", "delta": {"type": "text_delta", "text": p}}))


def done(text, **more):
    say({"type": "result", "subtype": "success", "is_error": False, "result": text, **more})
    # (The harness asks how full it is, then closes the input: the end.)
    while read() is not None:
        pass
    sys.exit(0)


args = sys.argv[1:]
note("args", args)
note("pid", os.getpid())
session = "fake-session"
if "--resume" in args:
    session = args[args.index("--resume") + 1]
    if session == "gone":
        sys.stderr.write("No conversation found with session ID: gone\n")
        sys.exit(1)

first = expect(lambda e: e.get("type") == "user")
if first is None:
    sys.exit(0)
text = first["message"]["content"][-1]["text"]
scenario = text.split()[0]
say({"type": "user", "isReplay": True, "uuid": first["uuid"], "message": first["message"]})
say({"type": "system", "subtype": "init", "session_id": session})

if scenario == "text":
    words("m1", "Hello ", "world.")
    say({"type": "assistant", "uuid": "a-1", "message": {"id": "m1", "model": "fake", "content": [{"type": "text", "text": "Hello world."}],
         "usage": {"input_tokens": 3000, "output_tokens": 10, "cache_read_input_tokens": 0}}})
    done("Hello world.")

elif scenario == "ask":
    say({"type": "assistant", "message": {"id": "m1", "content": [{"type": "text", "text": "Running the tests. "},
         {"type": "tool_use", "id": "t1", "name": "Bash", "input": {"command": "npm test"}}]}})
    hint = [{"type": "addRules", "rules": [{"toolName": "Bash", "ruleContent": "npm test:*"}]}]
    ask("r1", "Bash", "t1", {"command": "npm test"}, permission_suggestions=hint)
    result("t1", "3 passed")
    call("m2", "t2", "Bash", {"command": "npm test -- --ci"})
    ask("r2", "Bash", "t2", {"command": "npm test -- --ci"}, permission_suggestions=hint)
    result("t2", "3 passed")
    call("m3", "t3", "Bash", {"command": "rm -rf build"})
    ask("r3", "Bash", "t3", {"command": "rm -rf build"}, decision_reason="It deletes files")
    result("t3", "The user doesn't want to proceed with this tool use.", error=True)
    call("m4", "t4", "Edit", {"file_path": "src/a.ts", "old_string": "a", "new_string": "b\nc"})
    ask("r4", "Edit", "t4", {"file_path": "src/a.ts", "old_string": "a", "new_string": "b\nc"})
    result("t4", "Edited", extra={"structuredPatch": [{"newStart": 4, "lines": [" x", "-a", "+b", "+c"]}]})
    words("m5", "Tests pass; ", "build left.")
    done("Tests pass; build left.")

elif scenario == "question":
    qs = {"questions": [{"question": "Which one?", "header": "Pick", "options": [{"label": "A", "description": "first"}, {"label": "B"}]}]}
    call("m1", "q1", "AskUserQuestion", qs)
    r = ask("r1", "AskUserQuestion", "q1", qs)
    result("q1", "User has answered: " + json.dumps(r.get("updatedInput", {}).get("answers")))
    call("m2", "q2", "AskUserQuestion", qs)
    ask("r2", "AskUserQuestion", "q2", qs)
    result("q2", "The user didn't answer.", error=True)
    words("m3", "Going with A.")
    done("Going with A.")

elif scenario == "plan":
    plan = {"plan": "1. Change a\n2. Test"}
    call("m1", "p1", "ExitPlanMode", plan)
    ask("r1", "ExitPlanMode", "p1", plan)
    result("p1", "The user wants changes.", error=True)
    call("m2", "p2", "ExitPlanMode", plan)
    ask("r2", "ExitPlanMode", "p2", plan)
    result("p2", "Approved.")
    words("m3", "Working on it.")
    done("Working on it.")

elif scenario == "helper":
    say({"type": "stream_event", "event": {"type": "message_start", "message": {"id": "m1"}}})
    say({"type": "stream_event", "event": {"type": "content_block_start", "content_block": {"type": "tool_use", "id": "t1", "name": "Task", "input": {}}}})
    call("m1", "t1", "Task", {"description": "Find the tests", "prompt": "Look for the tests", "subagent_type": "Explore"})
    words("h1", "A helper's own words.", parent="t1")
    say({"type": "stream_event", "parent_tool_use_id": "t1", "event": {"type": "content_block_start",
         "content_block": {"type": "tool_use", "id": "h1", "name": "Read", "input": {}}}})
    call("h1", "h1", "Read", {"file_path": "tests/a.test.ts"}, parent="t1")
    result("h1", "test('a')", extra={"file": {"startLine": 1, "numLines": 1, "totalLines": 1}}, parent="t1")
    result("t1", [{"type": "text", "text": "[Subagent hand-back] Explore\n  Found 3 tests.\n    In tests/.\nagentId: abc\n<usage>subagent_tokens: 4321</usage>"}],
           extra={"totalTokens": 999})
    words("m2", "There are three.")
    done("There are three.")

elif scenario == "background":
    # (A helper sent to the background: its call is answered at once, and it reports later.)
    call("m1", "t1", "Agent", {"description": "Find the tests", "prompt": "Look", "subagent_type": "Explore", "run_in_background": True})
    result("t1", [{"type": "text", "text": "Async agent launched successfully.\nagentId: abc"}],
           extra={"isAsync": True, "status": "async_launched", "agentId": "abc"})
    words("m2", "It's looking. ")
    call("m3", "t2", "Bash", {"command": "echo hi"})
    result("t2", "hi")
    say({"type": "system", "subtype": "task_notification", "task_id": "abc", "tool_use_id": "t1", "status": "completed",
         "summary": "Found 3 tests.", "usage": {"total_tokens": 4321}})
    words("m4", "There are three.")
    done("There are three.")

elif scenario == "compact":
    words("m1", "Before. ")
    say({"type": "system", "subtype": "compact_boundary", "compact_metadata": {"trigger": "auto", "pre_tokens": 447000}})
    say({"type": "user", "message": {"role": "user", "content": "This session is being continued from a previous one. We were counting."}})
    words("m2", "After.")
    done("After.")

elif scenario == "hang":
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"])
    note("child", child.pid)
    call("m1", "t1", "Bash", {"command": "npm run dev"})
    while read() is not None:
        pass
    time.sleep(600)

elif scenario == "die":
    words("m1", "Partly done.")
    call("m1", "t1", "Bash", {"command": "make"})
    sys.stderr.write("[claude-code:debug] noise\nSomething broke badly\n")
    sys.stderr.flush()
    sys.exit(3)

elif scenario == "failed":
    words("m1", "Trying.")
    say({"type": "result", "subtype": "error_max_turns", "is_error": True, "errors": []})
    while read() is not None:
        pass

else:
    done("No such scenario: " + scenario)
