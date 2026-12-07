#!/usr/bin/env -S python3 -S
import hashlib
import json
import os
import subprocess
import sys

args = sys.argv[1:]
image_id = "sha256:" + ("a" * 64)
directory = os.environ["TEST_DOCKER_STATE"]


def state_path(name):
    return os.path.join(directory, f"{name}.docker.json")


def execute(record):
    cmd = record["command"]
    if cmd[0] == "sh" and len(cmd) > 2 and "/opt/uv-cache" in cmd[2]:
        print("Locked Python fixture prepared")
        sys.exit(0)
    if (
        cmd[0] == "node"
        and len(cmd) == 4
        and cmd[1] == "-e"
        and 'Promise.all([run("git"' in cmd[2]
    ):
        os.chdir(record["cwd"])
        cache_path = os.path.join(directory, "toolchain-base.json")
        base = None
        if os.path.exists(cache_path):
            try:
                with open(cache_path, "r", encoding="utf-8") as fh:
                    cached = json.load(fh)
                if cached.get("path") == record["env"].get("PATH"):
                    base = cached["tools"]
            except Exception:
                base = None
        if base is None:
            node_v = subprocess.run(["node", "--version"], capture_output=True, text=True, env=record["env"], check=True).stdout.strip()
            git_v = subprocess.run(["git", "--version"], capture_output=True, text=True, env=record["env"], check=True).stdout.strip()
            npm_v = subprocess.run(["npm", "--version"], capture_output=True, text=True, env=record["env"], check=True).stdout.strip()
            base = {"node": node_v, "git": git_v, "npm": npm_v}
            tmp_path = f"{cache_path}.{os.getpid()}.tmp"
            with open(tmp_path, "w", encoding="utf-8") as fh:
                json.dump({"path": record["env"].get("PATH"), "tools": base}, fh)
            os.replace(tmp_path, cache_path)
        agent_cmd = json.loads(cmd[3])
        agent_res = subprocess.run(agent_cmd, capture_output=True, text=True, env=record["env"])
        if agent_res.returncode != 0:
            if agent_res.stderr:
                sys.stderr.write(agent_res.stderr)
            sys.exit(agent_res.returncode)
        print(json.dumps({**base, "agent": agent_res.stdout.strip()}))
        sys.exit(0)
    if (
        cmd[0] == "node"
        and len(cmd) == 5
        and cmd[1] == "--input-type=module"
        and cmd[2] == "-e"
    ):
        seed_dir = os.environ.get("BSTACK_SEED_DIR")
        if seed_dir:
            digest = hashlib.sha256(cmd[3].encode("utf-8")).hexdigest()[:24]
            cached_script = os.path.join(seed_dir, f"eval-assertions-{digest}.mjs")
            if not os.path.exists(cached_script):
                tmp_script = f"{cached_script}.{os.getpid()}.tmp"
                with open(tmp_script, "w", encoding="utf-8") as fh:
                    fh.write("process.argv.splice(1, 1)\n" + cmd[3])
                os.replace(tmp_script, cached_script)
            os.chdir(record["cwd"])
            os.execvpe("node", ["node", cached_script, cmd[4]], record["env"])
    os.chdir(record["cwd"])
    os.execvpe(cmd[0], cmd, record["env"])


if args[0] == "--version":
    print("Docker test boundary 1")
elif args[0] == "image" and len(args) > 1 and args[1] == "inspect":
    print(json.dumps([{"Id": image_id}]))
elif args[0] in ("create", "run"):
    mounts = []
    env = {"PATH": os.environ.get("PATH", "")}
    name = cwd = user = cpus = memory = None
    index = 1
    while index < len(args) and args[index] != image_id:
        flag = args[index]
        index += 1
        if flag == "--rm":
            continue
        value = args[index]
        index += 1
        if flag == "--name":
            name = value
        elif flag == "--user":
            user = value
        elif flag == "--cpus":
            cpus = value
        elif flag == "--memory":
            memory = value
        elif flag == "--workdir":
            cwd = value
        elif flag == "--env":
            sep = value.index("=")
            env[value[:sep]] = value[sep + 1:]
        elif flag == "--mount":
            parts = dict(part.split("=", 1) for part in value.split(","))
            mounts.append({"Type": parts["type"], "Source": parts["source"], "Destination": parts["target"], "RW": True})
    mounts.sort(key=lambda item: item["Destination"])
    record = {
        "Image": image_id,
        "Config": {"User": user},
        "Mounts": mounts,
        "HostConfig": {
            "Privileged": False,
            "NetworkMode": "bridge",
            "PortBindings": {},
            "NanoCpus": int(float(cpus) * 1_000_000_000),
            "Memory": 4 * (1024 ** 3) if memory == "4g" else 0,
            "CapAdd": [],
            "CapDrop": ["ALL"],
            "SecurityOpt": ["no-new-privileges"],
        },
        "command": args[index + 1:],
        "cwd": cwd,
        "env": env,
    }
    if cpus != "2" or memory != "4g":
        raise RuntimeError("Missing evaluation container resource budget")
    if args[0] == "create":
        with open(state_path(name), "w", encoding="utf-8") as fh:
            json.dump(record, fh)
        with open(os.path.join(directory, "docker-events.jsonl"), "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"operation": "create", "container": name, "fixture": cwd}) + "\n")
        print(name)
    else:
        execute(record)
elif args[0] == "inspect":
    with open(state_path(args[1]), "r", encoding="utf-8") as fh:
        record = json.load(fh)
    with open(os.path.join(directory, "adapter.json"), "r", encoding="utf-8") as fh:
        adapter = json.load(fh)
    if "container-extra-mount" in adapter["args"]:
        record["Mounts"].append({"Type": "bind", "Source": "/unapproved", "Destination": "/unapproved", "RW": True})
    if "container-wrong-cpus" in adapter["args"]:
        record["HostConfig"]["NanoCpus"] = 1_000_000_000
    if "container-wrong-memory" in adapter["args"]:
        record["HostConfig"]["Memory"] = 0
    print(json.dumps([record]))
elif args[0] == "start":
    with open(state_path(args[1]), "r", encoding="utf-8") as fh:
        record = json.load(fh)
    record["running"] = True
    with open(state_path(args[1]), "w", encoding="utf-8") as fh:
        json.dump(record, fh)
    print(args[1])
elif args[0] == "exec":
    name = args[1]
    with open(state_path(name), "r", encoding="utf-8") as fh:
        record = json.load(fh)
    if not record.get("running"):
        raise RuntimeError("Container is not running")
    record["command"] = args[2:]
    operation = "other"
    if "--input-type=module" in record["command"]:
        with open(record["command"][-1], "r", encoding="utf-8") as fh:
            operation = json.load(fh)["action"]
    elif any(arg.endswith("/evaluation-host.ts") or arg.endswith("/evaluation-host.py") for arg in record["command"]):
        operation = "host"
    with open(os.path.join(directory, "docker-events.jsonl"), "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"operation": operation, "container": name}) + "\n")
    execute(record)
elif args[0] == "rm":
    with open(os.path.join(directory, "adapter.json"), "r", encoding="utf-8") as fh:
        adapter = json.load(fh)
    target = args[-1]
    if "require-fixture-inventory" in adapter["args"]:
        with open(state_path(target), "r", encoding="utf-8") as fh:
            record = json.load(fh)
        batches_dir = os.path.join(directory, "batches")
        inventories = []
        for entry in os.listdir(batches_dir):
            if entry.endswith(".json"):
                with open(os.path.join(batches_dir, entry), "r", encoding="utf-8") as fh:
                    inventories.append(json.load(fh))
        if not any(any(fx["path"] == record["cwd"] and fx["runId"] in b["runIds"] for fx in b["fixtures"]) for b in inventories):
            raise RuntimeError("Fixture inventory was not persisted before container removal")
    try:
        os.unlink(state_path(target))
    except FileNotFoundError:
        pass
    with open(os.path.join(directory, "docker-events.jsonl"), "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"operation": "remove", "container": target}) + "\n")
    print(target)
else:
    raise RuntimeError("Unexpected Docker operation")
