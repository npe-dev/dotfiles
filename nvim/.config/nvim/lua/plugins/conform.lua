-- Formatting. Space c f formats any file on demand.
-- Format-on-save is only on for languages with one canonical style (Go, Terraform, Lua),
-- so saving a PHP/YAML file in a big legacy repo never rewrites the whole file.
-- :FormatDisable / :FormatEnable turn format-on-save off/on for this session.
local format_on_save_fts = { go = true, terraform = true, ["terraform-vars"] = true, lua = true }

return {
  "stevearc/conform.nvim",
  event = "BufWritePre",
  cmd = { "ConformInfo", "FormatDisable", "FormatEnable" },
  keys = {
    {
      "<leader>cf",
      function() require("conform").format({ async = true, lsp_format = "fallback" }) end,
      mode = { "n", "v" },
      desc = "Format file / selection",
    },
  },
  opts = {
    formatters_by_ft = {
      go = { "goimports", "gofumpt" }, -- goimports also organises imports
      terraform = { "terraform_fmt" },
      ["terraform-vars"] = { "terraform_fmt" },
      lua = { "stylua" },
      php = { "php_cs_fixer" }, -- prefers the project's vendor/bin/php-cs-fixer + its config
      python = { "ruff_organize_imports", "ruff_format" }, -- uses the project's pyproject.toml / ruff.toml
      sh = { "shfmt" },
      bash = { "shfmt" },
      yaml = { "prettier" },
      json = { "prettier" },
      markdown = { "prettier" },
      javascript = { "prettier" },
      typescript = { "prettier" },
      vue = { "prettier" },
      css = { "prettier" },
      scss = { "prettier" },
      html = { "prettier" },
    },
    format_on_save = function(bufnr)
      if vim.g.disable_autoformat or not format_on_save_fts[vim.bo[bufnr].filetype] then
        return
      end
      return { timeout_ms = 1000, lsp_format = "fallback" }
    end,
  },
  init = function()
    vim.api.nvim_create_user_command("FormatDisable", function() vim.g.disable_autoformat = true end,
      { desc = "Disable format-on-save" })
    vim.api.nvim_create_user_command("FormatEnable", function() vim.g.disable_autoformat = false end,
      { desc = "Enable format-on-save" })
  end,
}
