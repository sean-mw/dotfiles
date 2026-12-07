Return a JSON array with one object per finding, and nothing else. Return `[]` if there are none.

- `file`, `line`, `severity`, `summary`, `failure_scenario`: as the code-review skill reports them. `severity` is important, pre_existing or nit.
- `kind`: "tool" when an existing check (test, lint, type check) fails. "provable" when a new test or lint rule could show it. "judgment" when nothing can.
- `check`: the command that fails now and passes once it's fixed. Required unless `kind` is judgment.
- `test`: required when `kind` is provable. `{"path": ..., "content": ...}` for the new failing test. It tests intended behavior, not current behavior.
- `cause`: a short kebab-case key for the root cause. Findings with the same cause share it.
- `fix`: the fix you propose.
