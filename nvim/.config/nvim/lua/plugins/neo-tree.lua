-- File explorer sidebar. Press ? inside the tree to see every mapping.
return {
  {
    "nvim-neo-tree/neo-tree.nvim",
    branch = "v3.x",
    dependencies = {
      "nvim-lua/plenary.nvim",
      "MunifTanjim/nui.nvim",
      "nvim-tree/nvim-web-devicons", -- file icons (needs a Nerd Font in the terminal)
    },
    lazy = false, -- neo-tree will lazily load itself
    keys = {
      { "<leader>e", "<cmd>Neotree toggle reveal<cr>", desc = "Explorer: toggle (reveal current file)" },
      { "<leader>o", "<cmd>Neotree focus<cr>", desc = "Explorer: focus" },
      { "<leader>ge", "<cmd>Neotree float git_status<cr>", desc = "Explorer: git status" },
      { "<leader>be", "<cmd>Neotree float buffers<cr>", desc = "Explorer: open buffers" },
    },
    opts = {
      close_if_last_window = true, -- don't leave the tree as the only window
      filesystem = {
        follow_current_file = { enabled = true }, -- highlight the file you're editing
        use_libuv_file_watcher = true, -- refresh when files change on disk
        filtered_items = {
          visible = true, -- show hidden files (dimmed), e.g. .config / .zshrc
          hide_dotfiles = false,
          hide_gitignored = true,
          never_show = { ".DS_Store", ".git" },
        },
      },
      window = {
        width = 35,
      },
    },
  },
}
