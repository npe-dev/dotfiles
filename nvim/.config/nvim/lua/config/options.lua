-- Editor options
local opt = vim.opt

opt.clipboard = "unnamedplus" -- sync yank/paste with the system clipboard
opt.number = true
opt.relativenumber = true
opt.expandtab = true
opt.tabstop = 2
opt.softtabstop = 2
opt.shiftwidth = 2
opt.ignorecase = true
opt.smartcase = true
opt.termguicolors = true
opt.undofile = true
opt.scrolloff = 7 -- keep 7 lines visible above/below the cursor
opt.swapfile = false -- no "swap file already exists" prompts
opt.autoread = true -- reload files changed on disk (e.g. after git checkout)
opt.signcolumn = "yes" -- always show the gutter (git signs, diagnostics) so text doesn't shift
opt.updatetime = 250 -- faster CursorHold (LSP symbol highlight, gitsigns)

-- autoread only triggers on certain events; also check when returning to Neovim
vim.api.nvim_create_autocmd({ "FocusGained", "BufEnter" }, {
  group = vim.api.nvim_create_augroup("user_autoread", { clear = true }),
  command = "silent! checktime",
})
