-- Key mappings
-- Plugin-specific mappings go in the plugin's spec (lua/plugins/*.lua, `keys = {...}`).
local map = vim.keymap.set

map("n", "<Esc>", "<cmd>nohlsearch<CR>", { desc = "Clear search highlight" })

-- Buffers: H / L = previous / next open file (replaces jump to top/bottom of screen)
map("n", "H", "<cmd>bprevious<CR>", { desc = "Previous buffer" })
map("n", "L", "<cmd>bnext<CR>", { desc = "Next buffer" })
