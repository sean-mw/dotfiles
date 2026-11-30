#!/usr/bin/env python3
"""Print Claude sessions that the claude_agents action can open, as JSON, newest first."""
import glob, json, os, re, subprocess, time

home = os.path.expanduser("~")

done_path = f"{home}/.local/state/claude-agents/done"
done = set(open(done_path).read().split()) if os.path.exists(done_path) else set()

agents = subprocess.Popen(["claude", "agents", "--json"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
ps = subprocess.Popen(["ps", "-Eww", "-A", "-o", "pid=,command="], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
live = {a["sessionId"]: a for a in json.loads(agents.communicate()[0] or "[]")}

# REX_BLOCK in a process's environment names its Rex pane. A background
# session's pane is the one running "claude attach" for it.
blocks, attached = {}, {}
for line in ps.communicate()[0].splitlines():
    m = re.search(r"REX_BLOCK=(block:[\w-]+)", line)
    if not m:
        continue
    blocks[int(line.split()[0])] = m.group(1)
    a = re.search(r"claude attach ([0-9a-f]{8})", line)
    if a:
        attached[a.group(1)] = m.group(1)


def last_of(chunk, fields):
    """Newest value of each field, in fields order, "" if missing."""
    found = {}
    for line in reversed(chunk.splitlines()):
        for kind, key in fields.items():
            if kind not in found and f'"type":"{kind}"' in line:
                try:
                    found[kind] = json.loads(line).get(key) or ""
                except ValueError:
                    pass
        if len(found) == len(fields):
            break
    return [found.get(kind, "") for kind in fields]


def age(mtime):
    s = time.time() - mtime
    if s < 3600:
        return f"{max(1, int(s // 60))}m"
    if s < 86400:
        return f"{int(s // 3600)}h"
    return f"{int(s // 86400)}d"


files = sorted(((os.path.getmtime(f), f) for f in glob.glob(f"{home}/.claude/projects/*/*.jsonl")), reverse=True)

out = []
for mtime, f in files:
    sid = os.path.basename(f)[:-6]
    agent = live.get(sid)
    # /done hides a session while it isn't running.
    if sid in done and not agent:
        continue
    interactive = agent and agent["kind"] == "interactive"
    block = agent and (blocks.get(agent["pid"]) if interactive else attached.get(sid[:8]))
    # An interactive session outside Rex has no tab to jump to, and resuming it
    # would put two processes on one conversation.
    if interactive and not block:
        continue
    with open(f, "rb") as fh:
        m = re.search(r'"cwd":"([^"]*)"', fh.read(65536).decode("utf-8", "replace"))
        if not m:
            continue
        cwd = m.group(1)
        # claude --resume only finds a session from the folder its transcript lives under.
        if re.sub(r"[^A-Za-z0-9]", "-", cwd) != os.path.basename(os.path.dirname(f)) or not os.path.isdir(cwd):
            continue
        fh.seek(max(0, fh.seek(0, 2) - 512 * 1024))
        tail = fh.read().decode("utf-8", "replace")
    prompt, custom, ai = last_of(tail, {"last-prompt": "lastPrompt", "custom-title": "customTitle", "ai-title": "aiTitle"})
    # Live names like "dotfiles-01" are made from the folder, so prefer a name
    # someone gave the session, then the one Claude wrote for it.
    name = custom or ai or (agent and agent.get("name")) or prompt[:60]
    if not name:
        continue
    ago = age(mtime)
    short = "~" + cwd[len(home):] if (cwd + "/").startswith(home + "/") else cwd
    out.append({
        "id": sid,
        "title": name,
        "subtitle": short + "  ·  " + prompt[:80],
        "detail": "open" if interactive else agent["status"] if agent else ago,
        "age": ago,
        "icon": "terminal" if block else "clock",
        "cwd": cwd,
        "block": block,
        "pid": agent and agent["pid"],
        "background": bool(agent and not interactive),
    })
print(json.dumps(out))
