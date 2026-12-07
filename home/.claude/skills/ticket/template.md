# <id>: <the task in one line>

check: <command that fails now and must pass when the task is done>
suite: <command that runs all the project's checks>
baseline: <file holding the suite's output from before any ticket>
scope:
  - <a file the change may edit or create>
allow:
  - <another command the agent may run, if it needs one>
task: <what to change and why. For a fix, what's wrong, at file:line, and how it fails>

Make the check pass without editing it, and keep the other checks green.
Fix causes, not symptoms: no special cases, hardcoded values or skipped
checks.
