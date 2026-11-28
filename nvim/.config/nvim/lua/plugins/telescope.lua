-- Fuzzy finder. Keymaps live here (not in config/keymaps.lua) because
-- keymaps.lua runs before lazy.nvim has loaded the plugin.
return {
  "nvim-telescope/telescope.nvim",
  version = "*",
  dependencies = {
    "nvim-lua/plenary.nvim",
    { "nvim-telescope/telescope-fzf-native.nvim", build = "make" },
  },
  cmd = "Telescope",
  keys = {
    { "<leader>ff", function() require("telescope.builtin").find_files() end, desc = "Telescope find files" },
    { "<leader>fg", function() require("telescope.builtin").live_grep() end, desc = "Telescope live grep" },
    { "<leader>fb", function() require("telescope.builtin").buffers() end, desc = "Telescope buffers" },
    { "<leader>fh", function() require("telescope.builtin").help_tags() end, desc = "Telescope help tags" },
  },
  config = function()
    -- Include dotfiles/dot-folders (e.g. nvim/.config/...) but never .git
    local vimgrep_arguments = { unpack(require("telescope.config").values.vimgrep_arguments) }
    vim.list_extend(vimgrep_arguments, { "--hidden", "--glob", "!**/.git/*" })

    require("telescope").setup({
      defaults = {
        vimgrep_arguments = vimgrep_arguments, -- used by live_grep / grep_string
      },
      pickers = {
        find_files = {
          find_command = { "fd", "--type", "f", "--hidden", "--exclude", ".git", "--color", "never" },
        },
      },
    })
    pcall(require("telescope").load_extension, "fzf")
  end,
}
