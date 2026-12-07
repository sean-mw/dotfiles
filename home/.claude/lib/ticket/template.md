---
check: <command that fails now and passes when the task is done>
suite: <one command that runs the project's tests and lint>
scope:
  - <a file the agent may edit or create, from the repo root>
allow: [] # other commands the agent may run, if it needs any
test: <optional: a patch that adds the failing test, applied before the agent starts, from this ticket's directory>
---
# <the task in one line>

<What to change and why. For a fix: what's wrong, at file:line, and how it fails.>
