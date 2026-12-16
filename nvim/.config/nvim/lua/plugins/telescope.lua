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
  -- Finders on Option (Alt); needs iTerm2 Left Option key = "Esc+".
  -- Option+g / Option+b are taken by neo-tree (see neo-tree.lua).
  keys = {
    { "<M-f>", function() require("telescope.builtin").find_files() end, desc = "Telescope find files" },
    { "<M-s>", function() require("telescope.builtin").live_grep() end, desc = "Telescope live grep" },
    { "<M-l>", function() require("telescope.builtin").buffers() end, desc = "Telescope buffers" },
    { "<M-h>", function() require("telescope.builtin").help_tags() end, desc = "Telescope help tags" },
    {
      "<leader>sb",
      function()
        require("telescope.builtin").current_buffer_fuzzy_find(
          require("telescope.themes").get_dropdown({ previewer = false })
        )
      end,
      desc = "Search in current file",
    },
    { "<leader>cx", function() require("telescope.builtin").diagnostics() end, desc = "Diagnostics list" },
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
