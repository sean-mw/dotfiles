#!/bin/sh
# Claude Code status line: model (effort) · ctx tokens · session and weekly usage, with time to reset.
# Input is the session JSON on stdin: https://code.claude.com/docs/en/statusline
exec jq -r '
  # 12345 -> "12.3k", 12000 -> "12.0k"
  def k: "\(. / 1000 * 10 | round / 10)k" | if test("\\.") then . else sub("k$"; ".0k") end;

  # seconds until an epoch time, as "2d 3h", "4h 5m" or "6m"
  def left:
    (. - now | if . < 0 then 0 else . end | floor) as $s
    | if $s >= 86400 then "\($s / 86400 | floor)d \($s % 86400 / 3600 | floor)h"
      elif $s >= 3600 then "\($s / 3600 | floor)h \($s % 3600 / 60 | floor)m"
      else "\($s / 60 | floor)m" end;

  def limit($label):
    "\($label) \(.used_percentage | round)%" + (if .resets_at then " (\(.resets_at | left))" else "" end);

  [
    (.effort.level as $e | .model.display_name // empty | if $e then "\(.) (\($e))" else . end),
    (.context_window.current_usage // empty
      | (.input_tokens // 0) + (.cache_creation_input_tokens // 0) + (.cache_read_input_tokens // 0)
      | "ctx \(k)"),
    (.rate_limits.five_hour // empty | limit("session")),
    (.rate_limits.seven_day // empty | limit("week"))
  ] | join(" · ")
'
