#!/usr/bin/env python3
"""Print Claude sessions that the claude_agents action can open, as JSON, newest first."""
import glob, json, os, re, shutil, subprocess, time

home = os.path.expanduser("~")

# Rex may start this without the PATH entries a login shell adds.
claude = shutil.which("claude", path=f"{os.environ.get('PATH', '')}:{home}/.local/bin") or "claude"
agents = subprocess.run([claude, "agents", "--json"], capture_output=True, text=True)
live = {a["sessionId"]: a for a in json.loads(agents.stdout or "[]")}

# REX_BLOCK in a process's environment says which Rex pane it runs in. An
# interactive session runs in its own pane, a background one in the pane of
# whatever runs "claude attach" for it.
blocks, attached = {}, {}
ps = subprocess.run(["ps", "-Eww", "-A", "-o", "pid=,command="], capture_output=True, text=True).stdout
for line in ps.splitlines():
    m = re.search(r"REX_BLOCK=(block:[\w-]+)", line)
    if not m:
        continue
    blocks[int(line.split()[0])] = m.group(1)
    a = re.search(r"claude attach ([0-9a-f]{8})\b", line)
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


# Temp folders hold throwaway sessions from tests and tools.
files = [f for f in glob.glob(f"{home}/.claude/projects/*/*.jsonl")
         if not os.path.basename(os.path.dirname(f)).startswith(("-private-", "-tmp-"))]
files.sort(key=os.path.getmtime, reverse=True)

out = []
# The newest 100 are plenty to pick from, and reading more slows the picker.
for f in files[:100]:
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
        "name": name,
        "cwd": cwd,
        "prompt": prompt[:80],
        "status": "open" if interactive else (agent.get("state") or agent.get("status")) if agent else age(os.path.getmtime(f)),
        "block": block,
        "pid": agent and agent["pid"],
        "background": bool(agent) and not interactive,
    })
print(json.dumps(out))
