---
check: <command that fails now and passes when the task is done>
suite: <one command that runs the project's tests and lint>
scope:
  - <a file or directory the agent may edit or create, from the repo root. Globs work.>
allow: [] # other commands the agent may run, if it needs any
test: <optional: a patch that adds the failing test, applied before each attempt, from this ticket's directory>
base: <the commit the ticket starts from, usually the current HEAD>
setup: <optional: a command run once in a new worktree, such as bun install>
minutes: 30 # optional: the time each attempt gets
---
# <the task in one line, which is also the commit message>

<What to change and why. For a fix: what's wrong, at file:line, and how it fails.>
