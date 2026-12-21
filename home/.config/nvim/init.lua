vim.g.mapleader = " "

vim.o.clipboard = "unnamedplus"

-- nvim-tree replaces netrw
vim.g.loaded_netrw = 1
vim.g.loaded_netrwPlugin = 1

vim.api.nvim_create_autocmd("PackChanged", {
  callback = function(ev)
    if ev.data.spec.name == "nvim-treesitter" and ev.data.kind == "update" then
      vim.cmd("TSUpdate")
    end
  end,
})

vim.pack.add({
  "https://github.com/nvim-tree/nvim-web-devicons",
  "https://github.com/nvim-tree/nvim-tree.lua",
  "https://github.com/neovim/nvim-lspconfig",
  "https://github.com/nvim-treesitter/nvim-treesitter",
  "https://github.com/MeanderingProgrammer/render-markdown.nvim",
})

require("nvim-treesitter").install({
  "bash", "css", "diff", "html", "javascript", "json", "lua", "python", "toml", "tsx", "typescript", "yaml",
})

vim.api.nvim_create_autocmd("FileType", {
  callback = function() pcall(vim.treesitter.start) end,
})

require("render-markdown").setup({ anti_conceal = { enabled = false } })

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
