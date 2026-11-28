-- Key mappings
-- Plugin-specific mappings go in the plugin's spec (lua/plugins/*.lua, `keys = {...}`).
local map = vim.keymap.set

map("n", "<Esc>", "<cmd>nohlsearch<CR>", { desc = "Clear search highlight" })
