---
applies: code
---
Tests. Each test must cover real behavior or an edge case that could break. Flag redundant or trivial tests, and tests that assert what the code does instead of what it should do, since those lock in bugs. Flag weakened checks: skipped or deleted tests, loosened assertions, ignore directives, `|| true`. Flag a missing test only for a risky path the diff adds.
