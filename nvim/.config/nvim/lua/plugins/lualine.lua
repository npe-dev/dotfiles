-- Status line: mode | branch + diff | open buffers ... diagnostics | filetype | position
return {
  "nvim-lualine/lualine.nvim",
  event = "VeryLazy",
  dependencies = { "nvim-tree/nvim-web-devicons" },
  init = function()
    vim.opt.showmode = false -- lualine already shows the mode
  end,
  opts = {
    options = {
      theme = "auto", -- follows the colorscheme (catppuccin)
      globalstatus = true, -- one status line, not one per split
      disabled_filetypes = { statusline = { "neo-tree" } },
    },
    sections = {
      lualine_a = { "mode" },
      lualine_b = { "branch", "diff" },
      lualine_c = { { "buffers", mode = 0 } }, -- pairs with H / L buffer switching
      lualine_x = { { "diagnostics", sources = { "nvim_diagnostic" } } },
      lualine_y = { "filetype" },
      lualine_z = { "progress", "location" },
    },
  },
}
