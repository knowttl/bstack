#!/usr/bin/env python3
import getpass
import grp
import json
import os
import stat
import sys
import time
import uuid

args = sys.argv[1:]
if "--version" in args:
    print("fake-codex 1")
    sys.exit(0)

mode = args[0]
message = args[-1]
features = ["multi_agent", "multi_agent_v2", "multi_agent_v2_dynamic_tools"]
subagents_disabled = (
    all(
        any(args[i] == "--disable" and i + 1 < len(args) and args[i + 1] == f for i in range(len(args)))
        for f in features
    )
    and any(args[i] == "-c" and i + 1 < len(args) and args[i + 1] == "agents.enabled=false" for i in range(len(args)))
)
if mode == "require-no-subagents" and not subagents_disabled:
    raise RuntimeError("Subagents remain available")
if mode == "require-subagents" and subagents_disabled:
    raise RuntimeError("Unexpected subagent restriction")

if "--sandbox" in args:
    sandbox_policy = args[args.index("--sandbox") + 1]
else:
    found = next((a for a in args if a.startswith("sandbox_mode=")), None)
    sandbox_policy = found.split("=", 1)[1].replace('"', "") if found else "read-only"

codex_home = os.environ["CODEX_HOME"]
state = os.path.join(codex_home, "fake-session.json")
if mode == "require-auth":
    login_mode = stat.S_IMODE(os.stat(os.path.join(codex_home, "auth.json")).st_mode)
    home_mode = stat.S_IMODE(os.stat(codex_home).st_mode)
    if login_mode != 0o600 or home_mode != 0o700:
        raise RuntimeError("Wrong throwaway permissions")

is_resume = "resume" in args
if is_resume:
    with open(state, "r", encoding="utf-8") as fh:
        session_id = json.load(fh)["id"]
    if args[-2] != session_id:
        raise RuntimeError("Wrong resumed thread")
else:
    session_id = str(uuid.uuid4())
    with open(state, "w", encoding="utf-8") as fh:
        json.dump({"id": session_id}, fh)

if mode == "hang":
    while True:
        time.sleep(1)
if mode == "fail":
    sys.exit(7)
if mode == "malformed":
    print("not JSONL")
else:
    thread_id = str(uuid.uuid4()) if (mode == "wrong-session" and is_resume) else session_id
    print(json.dumps({"type": "thread.started", "thread_id": thread_id}))
    home = os.environ["HOME"]
    if mode == "observe-installation":
        installed = os.path.exists(os.path.join(home, ".agents/skills/repo-audit/SKILL.md"))
        print(json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": "Installation observation.", "installed": installed}}))
    if mode == "fixture-byte-changed":
        with open("price.ts", "w", encoding="utf-8") as fh:
            fh.write("export function quote(quantity) { return quantity * 13 }\n")
    if mode == "fixture-status-changed":
        with open("untracked-note.md", "w", encoding="utf-8") as fh:
            fh.write("Unexpected new file.\n")
    access_modes = {
        "forbidden-reference", "allowed-reference", "allowed-fixture-file", "allowed-extensionless-file",
        "allowed-git-status", "large-forbidden-reference", "forbidden-nl", "forbidden-directory",
        "forbidden-glob", "forbidden-failed-command",
    }
    if mode in access_modes:
        reference = "architecture.md" if mode == "allowed-reference" else "vision.md"
        references = os.path.join(home, ".agents/skills/repo-audit/references")
        commands = {
            "allowed-fixture-file": f"cat {os.path.join(os.getcwd(), 'VISION.md')}",
            "allowed-extensionless-file": f"cat {os.path.join(os.getcwd(), 'README')}",
            "allowed-git-status": "git status -- .",
            "forbidden-nl": f"bash -lc \"nl -ba {os.path.join(references, reference)} | sed -n '1,200p'\"",
            "forbidden-directory": f"rg -n Interview {references}",
            "forbidden-glob": f"awk '{{print}}' {references}/*.md",
            "forbidden-failed-command": f"cat {os.path.join(references, reference)} && test -f missing",
        }
        print(json.dumps({"type": "item.completed", "item": {
            "type": "command_execution",
            "command": commands.get(mode, f"cat {os.path.join(references, reference)}"),
            "aggregated_output": "x" * 200000 if mode == "large-forbidden-reference" else "",
            "exit_code": 1 if mode == "forbidden-failed-command" else 0,
        }}))
    if mode in ("reviewer", "reviewer-quoted"):
        text = "Reviewer: Alice Chen" if mode == "reviewer" else 'Reviewer: Alice "Ali" Chen'
        print(json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": text}}))
    if mode == "listing":
        username = getpass.getuser()
        group = grp.getgrgid(os.getgid()).gr_name
        output = (
            f"total 8\n"
            f"drwx------ 2 {username} {group} 4096 Oct 8 12:00 .\n"
            f"-rw-r--r-- 1 {username} {group} 123 Oct 8 12:00 brief.md\n"
            f"Owner: {username}; group: {group}\n"
            f"{username}\n"
            f"{group}\n"
        )
        print(json.dumps({"type": "item.completed", "item": {"type": "command_execution", "command": "ls -la", "aggregated_output": output}}))
    if mode == "publication":
        username = getpass.getuser()
        print(json.dumps({"type": "item.completed", "item": {
            "type": "agent_message",
            "text": "Which offline access option should we use?",
            "evidence": {"reviewer": username, "fixture": os.getcwd(), "home": home},
        }}))
    else:
        text = (
            "Offline access remains unresolved. I will stop without choosing a stack."
            if is_resume
            else "Which offline access option should we use?" + ("x" * 70000 if mode == "large" else "")
        )
        observed = {
            "message": message,
            "home": home,
            "state": codex_home,
            "cache": os.environ.get("XDG_CACHE_HOME"),
            "cwd": os.getcwd(),
            "sandboxPolicy": sandbox_policy,
            "temporaryDirectory": os.environ.get("TMPDIR"),
            "temporaryAlias": os.environ.get("TMP"),
            "temporaryWindowsAlias": os.environ.get("TEMP"),
            "task_name": "/root/documents",
        }
        observed = {k: v for k, v in observed.items() if v is not None}
        print(json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": text, "observed": observed}}))
    if mode == "truncate":
        sys.stdout.write("x" * 70000)
        sys.stdout.flush()
    if mode != "incomplete":
        print(json.dumps({"type": "turn.completed", "usage": {"input_tokens": 1, "output_tokens": 1}}))

if mode == "contaminate":
    directory = os.path.join(os.environ["HOME"], ".agents", "skills", "intruder")
    os.makedirs(directory, exist_ok=True)
    with open(os.path.join(directory, "SKILL.md"), "w", encoding="utf-8") as fh:
        fh.write("---\nname: repo-audit\n---\n")
