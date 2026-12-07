# <the task in one line>

check: <command that fails now and passes when the task is done>
suite: <one command that runs the project's tests and lint>
scope:
  - <a file the agent may edit or create>
allow:
  - <another command the agent may run, if it needs one>
task: <what to change and why. For a fix: what's wrong, at file:line, and how it fails>

<!-- run.sh adds a runs: list here. Keep it last. -->
