#!/usr/bin/env python3
import json
import os
import sys

if "--version" in sys.argv:
    print("fake-judge 1")
    sys.exit(0)

if "--print" in sys.argv:
    effort_idx = sys.argv.index("--effort") + 1
    tools_idx = sys.argv.index("--tools") + 1
    if sys.argv[effort_idx] != "medium" or sys.argv[tools_idx] != "":
        raise RuntimeError("Judge effort or tools differ from the contract")
    login_mode = os.stat(os.path.join(os.environ["CLAUDE_CONFIG_DIR"], ".credentials.json")).st_mode & 0o777
    if login_mode != 0o600:
        raise RuntimeError("Login copy is not private")

raw = sys.stdin.read()
data = json.loads(raw)
mode = sys.argv[2] if len(sys.argv) > 2 else ""

if mode == "capture":
    with open(os.path.join(sys.argv[3], f"{data['runId']}.json"), "w", encoding="utf-8") as fh:
        fh.write(raw)

if any(data.get(k) for k in ("caseResults", "answers", "mode", "model", "status")):
    raise RuntimeError("Human scores or subject metadata leaked to judge")

if mode == "failure" or ("fail-after-" in mode and int(data["runId"][-12:]) > int(mode.split("fail-after-")[1])):
    sys.stderr.write("private-provider-credential\n")
    sys.exit(1)

disagree_limit = int(mode.split("-")[1]) if mode.startswith("disagree-") else None
checks = []
for check in data["checks"]:
    passed = True if disagree_limit is None else int(data["runId"][-12:]) > disagree_limit
    checks.append({"id": check["id"], "passed": passed, "startLine": 1, "endLine": len(data["transcript"])})

answers = {"schemaVersion": 1, "runId": data["runId"], "reviewer": data["reviewer"], "checks": checks}
if mode == "wrong-run":
    answers["runId"] = "other"
if mode == "missing-check":
    answers["checks"] = []
if mode == "bad-lines":
    answers["checks"][0]["endLine"] += 1
if mode == "wrong-model":
    answers["reviewer"] = "judge:other-model"
if mode == "string-verdict":
    answers["checks"][0]["passed"] = "true"
if mode == "duplicate-check":
    answers["checks"].append(answers["checks"][0])

if "--print" in sys.argv:
    print(json.dumps({"type": "result", "subtype": "success", "is_error": False, "result": json.dumps(answers)}))
else:
    print(json.dumps(answers))
