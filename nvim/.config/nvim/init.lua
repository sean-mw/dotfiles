vim.g.mapleader = " "

vim.opt.clipboard = "unnamedplus"

if vim.fn.has("mac") == 0 then
  -- Copy to the Mac over OSC 52. Rex can't answer OSC 52 reads, so paste what this nvim last copied
  local osc52, last = require("vim.ui.clipboard.osc52"), { {}, "v" }
  local function copy(reg)
    local send = osc52.copy(reg)
    return function(lines, regtype)
      last = { lines, regtype }
      send(lines, regtype)
    end
  end
  local function paste() return last end
  vim.g.clipboard = {
    name = "osc52",
    copy = { ["+"] = copy("+"), ["*"] = copy("*") },
    paste = { ["+"] = paste, ["*"] = paste },
  }
end

-- nvim-tree replaces netrw
vim.g.loaded_netrw = 1
vim.g.loaded_netrwPlugin = 1

vim.pack.add({
  "https://github.com/nvim-tree/nvim-web-devicons",
  "https://github.com/nvim-tree/nvim-tree.lua",
  "https://github.com/neovim/nvim-lspconfig",
})

require("nvim-tree").setup({
  view = { width = { min = 30 }, relativenumber = true },
  renderer = { indent_markers = { enable = true } },
  actions = { open_file = { window_picker = { enable = false } } },
  filters = { custom = { ".DS_Store" } },
  git = { ignore = false },
})

vim.keymap.set("n", "<leader>ee", "<cmd>NvimTreeToggle<CR>", { desc = "Toggle file explorer" })
vim.keymap.set("n", "<leader>ef", "<cmd>NvimTreeFindFileToggle<CR>", { desc = "Toggle file explorer on current file" })
vim.keymap.set("n", "<leader>ec", "<cmd>NvimTreeCollapse<CR>", { desc = "Collapse file explorer" })

-- Servers come from the Brewfile, nvim-lspconfig only supplies their defaults.
-- tsc is TypeScript 7's built-in server, so no typescript-language-server
vim.lsp.enable({ "lua_ls", "tsc", "basedpyright", "bashls", "jsonls", "yamlls" })

vim.keymap.set("n", "<leader>d", vim.diagnostic.open_float, { desc = "Show diagnostic under cursor" })

vim.o.completeopt = "menuone,popup"
vim.o.autocomplete = true
vim.opt.complete:append("o") -- include LSP suggestions

vim.cmd.colorscheme("catppuccin")
