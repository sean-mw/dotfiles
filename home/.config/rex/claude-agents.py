#!/usr/bin/env python3
"""Print Claude sessions that the claude_agents action can open, as JSON, newest first."""
import glob, json, os, re, subprocess, time

home = os.path.expanduser("~")

state = os.environ.get("XDG_STATE_HOME") or f"{home}/.local/state"
try:
    with open(f"{state}/claude-agents/done") as fh:
        done = set(fh.read().split())
except FileNotFoundError:
    done = set()

agents = subprocess.run(["claude", "agents", "--json"], capture_output=True, text=True)
live = {a["sessionId"]: a for a in json.loads(agents.stdout or "[]")}

# REX_BLOCK in a process's environment names its Rex pane. A background
# session's pane is the one running "claude attach" for it.
blocks, attached = {}, {}
ps = subprocess.run(["ps", "-Eww", "-A", "-o", "pid=,command="], capture_output=True, text=True).stdout
for line in ps.splitlines():
    m = re.search(r"REX_BLOCK=(block:[\w-]+)", line)
    if not m:
        continue
    blocks[int(line.split()[0])] = m.group(1)
    a = re.search(r"claude attach ([0-9a-f]{8})", line)
    if a:
        attached[a.group(1)] = m.group(1)


def last_of(chunk, kind, key):
    for line in reversed(chunk.splitlines()):
        if f'"type":"{kind}"' in line:
            try:
                return json.loads(line).get(key) or ""
            except ValueError:
                pass
    return ""


def age(mtime):
    s = time.time() - mtime
    if s < 3600:
        return f"{max(1, int(s // 60))}m"
    if s < 86400:
        return f"{int(s // 3600)}h"
    return f"{int(s // 86400)}d"


files = sorted(glob.glob(f"{home}/.claude/projects/*/*.jsonl"), key=os.path.getmtime, reverse=True)

out = []
for f in files:
    with open(f, "rb") as fh:
        head = fh.read(65536).decode("utf-8", "replace")
        fh.seek(max(0, fh.seek(0, 2) - 512 * 1024))
        tail = fh.read().decode("utf-8", "replace")
    m = re.search(r'"cwd":"([^"]*)"', head)
    if not m:
        continue
    cwd = m.group(1)
    # claude --resume only finds a session from the folder its transcript lives under.
    if re.sub(r"[^A-Za-z0-9]", "-", cwd) != os.path.basename(os.path.dirname(f)) or not os.path.isdir(cwd):
        continue
    sid = os.path.basename(f)[:-6]
    agent = live.get(sid)
    # /done hides a session, unless it has been resumed since.
    if sid in done and not agent:
        continue
    interactive = agent and agent["kind"] == "interactive"
    block = agent and (blocks.get(agent["pid"]) if interactive else attached.get(sid[:8]))
    # An interactive session outside Rex has no tab to jump to, and resuming it
    # would put two processes on one conversation.
    if interactive and not block:
        continue
    prompt = last_of(tail, "last-prompt", "lastPrompt")
    # Live names like "dotfiles-01" are made from the folder, so prefer a name
    # someone gave the session, then the one Claude wrote for it.
    name = (last_of(tail, "custom-title", "customTitle") or last_of(tail, "ai-title", "aiTitle")
            or (agent and agent.get("name")) or prompt[:60])
    if not name:
        continue
    out.append({
        "id": sid,
        "title": name,
        "subtitle": cwd.replace(home, "~", 1) + "  ·  " + prompt[:80],
        "detail": "open" if interactive else agent["status"] if agent else age(os.path.getmtime(f)),
        "icon": "terminal" if block else "clock",
        "cwd": cwd,
        "block": block,
        "pid": agent and agent["pid"],
        "background": bool(agent and not interactive),
    })
print(json.dumps(out))
