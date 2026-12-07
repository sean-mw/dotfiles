#!/bin/sh
# Checks reviewer output against finding.md. Prints each problem and exits 1.
set -eu

out=$(jq -r '
  def str: type == "string" and length > 0;
  if type != "array" then "not a JSON array" else
    to_entries[] | .key as $i | .value |
    [ (if (.file | str) then empty else "file" end),
      (if (.line | type) == "number" then empty else "line" end),
      (if .severity | IN("important", "pre_existing", "nit") then empty else "severity" end),
      (if (.summary | str) then empty else "summary" end),
      (if (.failure_scenario | str) then empty else "failure_scenario" end),
      (if .kind | IN("tool", "provable", "judgment") then empty else "kind" end),
      (if .kind == "judgment" or (.check | str) then empty else "check" end),
      (if .kind != "provable" or ((.test.path | str) and (.test.content | str)) then empty else "test" end),
      (if (.cause | str) then empty else "cause" end),
      (if (.fix | str) then empty else "fix" end)
    ] | select(length > 0) | "finding \($i + 1): bad or missing \(join(", "))"
  end' "$@") || { echo "not valid JSON"; exit 1; }
[ -z "$out" ] || { printf '%s\n' "$out"; exit 1; }
