# A stand-in for Claude Code in the harness's tests: it speaks the same lines (stream-json) and never calls a model.
# One message in: its session, words as they stream, a command it asks to run, the command's result, the result.
import json, sys

def say(o):
    sys.stdout.write(json.dumps(o) + "\n")
    sys.stdout.flush()

args = sys.argv[1:]
session = "fake-session"
if "--resume" in args:
    session = args[args.index("--resume") + 1]
    if session == "gone":
        sys.stderr.write("No conversation found with session ID: gone\n")
        sys.exit(1)
asked = None
for raw in sys.stdin:
    ev = json.loads(raw)
    if ev.get("type") == "control_request":
        sub = ev["request"].get("subtype")
        if sub == "get_context_usage":
            say({"type": "control_response", "response": {"subtype": "success", "request_id": ev["request_id"], "response": {
                "maxTokens": 200000, "totalTokens": 1234, "autoCompactThreshold": 150000,
                "categories": [{"id": "system_prompt", "kind": "used", "tokens": 1234}]}}})
        else:
            say({"type": "control_response", "response": {"subtype": "success", "request_id": ev["request_id"], "response": {}}})
    elif ev.get("type") == "user":
        text = ev["message"]["content"][-1]["text"]
        say({"type": "user", "isReplay": True, "uuid": ev["uuid"], "message": ev["message"]})
        say({"type": "system", "subtype": "init", "session_id": session})
        say({"type": "stream_event", "event": {"type": "message_start", "message": {"id": "m1"}}})
        say({"type": "stream_event", "event": {"type": "content_block_delta", "delta": {"type": "text_delta", "text": "Looking. "}}})
        say({"type": "assistant", "message": {"id": "m1", "content": [{"type": "text", "text": "Looking. "},
            {"type": "tool_use", "id": "t1", "name": "Bash", "input": {"command": "cd . && ls -la"}}]}})
        say({"type": "control_request", "request_id": "r1", "request": {"subtype": "can_use_tool", "tool_name": "Bash",
            "tool_use_id": "t1", "input": {"command": "cd . && ls -la"}}})
        asked = text
    elif ev.get("type") == "control_response" and ev["response"].get("request_id") == "r1":
        allowed = ev["response"]["response"].get("behavior") == "allow"
        say({"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "t1",
            "content": "a.txt\nb.txt" if allowed else "denied", "is_error": not allowed}]}})
        say({"type": "stream_event", "event": {"type": "message_start", "message": {"id": "m2"}}})
        say({"type": "stream_event", "event": {"type": "content_block_delta", "delta": {"type": "text_delta", "text": "Two files."}}})
        say({"type": "result", "subtype": "success", "is_error": False, "result": "Two files.", "asked": asked})
    sys.stdout.flush()
