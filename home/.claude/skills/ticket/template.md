# <id>: <the problem in one line>

check: <command that fails now and must pass after the fix>
suite: <command that runs all the project's checks>
baseline: <file holding the suite's output from before any fix>
scope:
  - <a file the fix may change>
allow:
  - <another command the fixer may run, if it needs one>
finding: <what's wrong, at file:line, and how it fails>

Make the check pass without editing it, and keep the other checks green.
Fix the cause, not the symptom: no special cases, hardcoded values or
skipped checks. If the clean fix needs a change outside scope, stop and
say what and why instead of patching around it.
