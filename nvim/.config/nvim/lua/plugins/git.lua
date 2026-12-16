-- Git: change markers in the gutter, side-by-side diffs, TODO highlighting.
return {
  -- Marks added/changed/deleted lines next to the line numbers; stage or undo single hunks
  {
    "lewis6991/gitsigns.nvim",
    event = { "BufReadPre", "BufNewFile" },
    opts = {
      on_attach = function(bufnr)
        local gs = require("gitsigns")
        local map = function(lhs, rhs, desc, mode)
          vim.keymap.set(mode or "n", lhs, rhs, { buffer = bufnr, desc = "Git: " .. desc })
        end
        map("]h", function() gs.nav_hunk("next") end, "Next change")
        map("[h", function() gs.nav_hunk("prev") end, "Previous change")
        map("<leader>hs", gs.stage_hunk, "Stage change")
        map("<leader>hr", gs.reset_hunk, "Undo change")
        map("<leader>hp", gs.preview_hunk, "Preview change")
        map("<leader>hb", function() gs.blame_line({ full = true }) end, "Blame line")
        map("<leader>hS", gs.stage_buffer, "Stage whole file")
      end,
    },
  },

  -- Side-by-side diffs and file/branch history
  {
    "sindrets/diffview.nvim",
    cmd = { "DiffviewOpen", "DiffviewFileHistory", "DiffviewClose" },
    keys = {
      { "<leader>gd", "<cmd>DiffviewOpen<cr>", desc = "Git: diff working tree" },
      { "<leader>gm", "<cmd>DiffviewOpen origin/HEAD...HEAD<cr>", desc = "Git: diff branch vs main" },
      { "<leader>gh", "<cmd>DiffviewFileHistory %<cr>", desc = "Git: history of this file" },
      { "<leader>gH", "<cmd>DiffviewFileHistory<cr>", desc = "Git: history of branch" },
      { "<leader>gq", "<cmd>DiffviewClose<cr>", desc = "Git: close diff view" },
    },
  },

  -- Highlights TODO / FIXME / HACK / NOTE comments
  {
    "folke/todo-comments.nvim",
    event = { "BufReadPost", "BufNewFile" },
    dependencies = { "nvim-lua/plenary.nvim" },
    opts = {},
    keys = {
      { "]t", function() require("todo-comments").jump_next() end, desc = "Next TODO" },
      { "[t", function() require("todo-comments").jump_prev() end, desc = "Previous TODO" },
      { "<leader>st", "<cmd>TodoTelescope<cr>", desc = "Search TODOs" },
    },
  },
}
