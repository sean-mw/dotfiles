vim.g.mapleader = " "

-- Yank/paste via the system clipboard
vim.opt.clipboard = "unnamedplus"

-- File explorer (nvim-tree replaces netrw)
vim.g.loaded_netrw = 1
vim.g.loaded_netrwPlugin = 1

vim.pack.add({
  "https://github.com/nvim-tree/nvim-web-devicons",
  "https://github.com/nvim-tree/nvim-tree.lua",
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

-- LSP: servers come from the Brewfile, nvim-lspconfig only supplies their defaults
vim.pack.add({ "https://github.com/neovim/nvim-lspconfig" })

-- tsc is TypeScript 7's built-in server, so no typescript-language-server
vim.lsp.enable({ "lua_ls", "tsc", "basedpyright", "bashls", "jsonls", "yamlls" })

vim.keymap.set("n", "<leader>d", vim.diagnostic.open_float, { desc = "Show diagnostic under cursor" })

vim.opt.completeopt = { "menuone", "noselect", "popup" }
vim.o.autocomplete = true
vim.opt.complete:append("o") -- include LSP suggestions

vim.cmd.colorscheme("catppuccin")
