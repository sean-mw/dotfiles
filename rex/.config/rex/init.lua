-- vim-style pane focus. cmd+k replaces Rex's session picker, moved to shift+cmd+k
rex.bind("cmd+h", "pane.focus", { direction = "left" })
rex.bind("cmd+j", "pane.focus", { direction = "down" })
rex.bind("cmd+k", "pane.focus", { direction = "up" })
rex.bind("cmd+l", "pane.focus", { direction = "right" })
rex.bind("shift+cmd+k", "session.switch")

rex.bind("cmd+escape", "pane.copy_mode.enter")
