-- vim-style pane focus. cmd+k replaces Rex's session picker, moved to shift+cmd+k
rex.bind("cmd+h", "pane.focus", { direction = "left" })
rex.bind("cmd+j", "pane.focus", { direction = "down" })
rex.bind("cmd+k", "pane.focus", { direction = "up" })
rex.bind("cmd+l", "pane.focus", { direction = "right" })
rex.bind("shift+cmd+k", "session.switch")

rex.bind("cmd+escape", "pane.copy_mode.enter")

local function find_block(block)
  local r = rex.call("target.resolve", { kinds = { "block" }, queries = { block }, scope = { session = block } })
  return r and r.results[1].target
end

rex.action{
  name = "claude_agents",
  title = "Claude: Agents…",
  keywords = "agent session task jump attach resume",
  run = function(ctx)
    local r = rex.exec({ os.getenv("HOME") .. "/.config/rex/claude-agents.py" }, { timeout = 20 })
    local items, by_id = rex.json.decode(r.stdout), {}
    for _, t in ipairs(items) do
      by_id[t.id] = t
      -- Rex holds a closed tab's process for a minute of undo, so it still looks open.
      if t.block and not find_block(t.block) then
        t.icon = "clock"
        if not t.background then t.detail = t.age end
      end
    end

    local id = rex.ui.pick{ title = "Agents", placeholder = "Filter agents", items = items }
    local t = id and by_id[id]
    if not t then return end

    -- Looked up again because the tab may have closed while the picker was open.
    local found = t.block and find_block(t.block)
    if found then
      rex.call("session.focus_block", { session_id = found.session_id, block_id = t.block })
    elseif t.block and not t.background then
      -- Stop the held process so only one process writes the conversation.
      rex.exec({ "/bin/sh", "-c", 'kill "$1"; i=0; while kill -0 "$1" 2>/dev/null && [ $i -lt 20 ]; do ' ..
        'sleep 0.1; i=$((i + 1)); done; kill -9 "$1" 2>/dev/null', "_", tostring(t.pid) }, { timeout = 5 })
    end

    local win = found and found.window_id or assert(rex.session.new_window{
      window_label = t.title,
      layout = { block = {
        flavor = "com.superlogical.terminal.shell",
        options = {
          -- Keep the tab open when claude refuses, so its message can be read.
          command = { "/bin/sh", "-c", 'claude "$@" || { printf "\nPress Enter to close."; read _; }', "_",
            unpack(t.background and { "attach", id:sub(1, 8) } or { "--resume", id }) },
          cwd = t.cwd,
        },
      } },
    }).window_id
    -- The app doesn't follow the server's active window, so ask the app itself to show the tab.
    rex.client.queue("session.select", { session_id = found and found.session_id or ctx.session_id, window_id = win })
  end,
}

rex.bind("shift+cmd+a", "claude_agents")
