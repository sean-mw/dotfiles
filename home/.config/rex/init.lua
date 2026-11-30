-- vim-style pane focus. cmd+k replaces Rex's session picker, moved to shift+cmd+k
rex.bind("cmd+h", "pane.focus", { direction = "left" })
rex.bind("cmd+j", "pane.focus", { direction = "down" })
rex.bind("cmd+k", "pane.focus", { direction = "up" })
rex.bind("cmd+l", "pane.focus", { direction = "right" })
rex.bind("shift+cmd+k", "session.switch")

rex.bind("cmd+escape", "pane.copy_mode.enter")

-- Returns the session and window holding block_id, or nothing if no window has it.
local function find_block(block_id)
  local list = rex.call("session.list", {})
  for _, s in ipairs(list and list.sessions or {}) do
    local v = rex.call("session.view", { session_id = s.session_id })
    for _, w in ipairs(v and v.windows or {}) do
      for _, l in ipairs(w.layers or {}) do
        for _, b in ipairs(l.blocks or {}) do
          if b.block_id == block_id then return s.session_id, w.window_id end
        end
      end
    end
  end
end

rex.action{
  name = "claude_agents",
  title = "Claude: Agents…",
  keywords = "agent session task jump attach resume",
  run = function(ctx)
    local r = rex.exec({ os.getenv("HOME") .. "/.config/rex/claude-agents.py" }, { timeout = 20 })
    if not (r and r.ok) then
      rex.log("warn", "claude_agents: claude-agents.py failed: " .. tostring(r and r.stderr))
      return
    end

    local items, by_id = {}, {}
    for _, t in ipairs(rex.json.decode(r.stdout)) do
      by_id[t.id] = t
      items[#items + 1] = {
        id = t.id,
        title = t.name,
        subtitle = (t.cwd:gsub("^/Users/[^/]+", "~")) .. "  ·  " .. t.prompt,
        detail = t.status,
        icon = t.block and "terminal" or "clock",
      }
    end

    local id = rex.ui.pick{ title = "Agents", placeholder = "Filter agents", items = items }
    local t = id and by_id[id]
    if not t then return end

    local session, win, block = ctx.session_id, nil, t.block
    if block then
      local s, w = find_block(block)
      if s then
        session, win = s, w
      elseif not t.background then
        -- Rex holds a closed tab's process for about a minute so the close can be
        -- undone. Give up the undo and stop it, so the resumed session is the only writer.
        rex.exec({ "/bin/sh", "-c", 'kill "$1"; for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do ' ..
          'kill -0 "$1" 2>/dev/null || exit 0; sleep 0.1; done', "_", tostring(t.pid) })
      end
    end

    if not win then
      local w, err = rex.session.new_window{
        window_label = t.name,
        layout = { block = {
          flavor = "com.superlogical.terminal.shell",
          label = t.name,
          options = {
            -- Keep the tab open when claude refuses, so its message can be read.
            command = { "/bin/sh", "-c", 'claude "$@" || { printf "\nPress Enter to close."; read _; }', "_",
              unpack(t.background and { "attach", id:sub(1, 8) } or { "--resume", id }) },
            cwd = t.cwd,
          },
        } },
      }
      if err then
        rex.log("warn", "claude_agents: new window failed: " .. tostring(err))
        return
      end
      win, block = w.window_id, w.block_ids and w.block_ids[1]
      -- The app can get session.select before it hears of the new window, and then ignores it.
      rex.exec({ "sleep", "0.3" })
    end

    rex.call("session.focus_block", { session_id = session, block_id = block })
    -- The app doesn't follow the server's active window, so ask the app itself to show the tab.
    rex.client.queue("session.select", { session_id = session, window_id = win })
  end,
}

rex.bind("shift+cmd+a", "claude_agents")
