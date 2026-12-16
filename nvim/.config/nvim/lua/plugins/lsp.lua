-- Language servers (go-to-definition, references, rename, diagnostics) + autocomplete.
-- Servers and tools are installed automatically by Mason (:Mason to see them).
-- Uses Neovim 0.11+ native LSP config (vim.lsp.config / vim.lsp.enable).

-- Server name (nvim-lspconfig naming) -> extra config merged over the defaults
local servers = {
  intelephense = {}, -- PHP
  gopls = { settings = { gopls = { gofumpt = true } } },
  terraformls = {},
  -- Python: basedpyright = types / go-to-def / completion, ruff = lint + format + imports
  basedpyright = {
    settings = {
      basedpyright = {
        disableOrganizeImports = true, -- ruff does it
        analysis = { typeCheckingMode = "standard" }, -- default "recommended" is very strict
      },
    },
  },
  ruff = {},
  bashls = {},
  dockerls = {},
  jsonls = {
    -- schemas filled in config() once SchemaStore is loaded
    settings = { json = { validate = { enable = true } } },
  },
  yamlls = {
    settings = {
      yaml = {
        keyOrdering = false,
        -- Use SchemaStore.nvim instead of yamlls' built-in store
        schemaStore = { enable = false, url = "" },
      },
    },
  },
  lua_ls = {
    settings = {
      Lua = {
        runtime = { version = "LuaJIT" },
        diagnostics = { globals = { "vim" } },
        workspace = { checkThirdParty = false, library = { vim.env.VIMRUNTIME } },
      },
    },
  },
}

-- Formatters used by conform.nvim (lua/plugins/conform.lua)
local tools = { "goimports", "gofumpt", "stylua", "php-cs-fixer", "shfmt", "prettier" }

-- Kubernetes schema is applied only to these paths (k8s YAML has no unique filename)
local kubernetes_globs = { "k8s/**/*.yaml", "kubernetes/**/*.yaml", "manifests/**/*.yaml" }

return {
  {
    "neovim/nvim-lspconfig",
    event = { "BufReadPre", "BufNewFile" },
    dependencies = {
      "mason-org/mason.nvim",
      "mason-org/mason-lspconfig.nvim",
      "WhoIsSethDaniel/mason-tool-installer.nvim",
      "b0o/SchemaStore.nvim",
      "saghen/blink.cmp",
    },
    config = function()
      require("mason").setup({
        ui = { icons = { package_installed = "✓", package_pending = "➜", package_uninstalled = "✗" } },
      })

      -- JSON / YAML schemas (GitHub workflows, docker-compose, Chart.yaml, package.json, ...)
      local schemastore = require("schemastore")
      servers.jsonls.settings.json.schemas = schemastore.json.schemas()
      servers.yamlls.settings.yaml.schemas =
        vim.tbl_extend("force", schemastore.yaml.schemas(), { kubernetes = kubernetes_globs })

      -- Completion capabilities for every server
      vim.lsp.config("*", { capabilities = require("blink.cmp").get_lsp_capabilities() })
      for name, cfg in pairs(servers) do
        vim.lsp.config(name, cfg)
      end

      require("mason-tool-installer").setup({
        ensure_installed = vim.list_extend(vim.tbl_keys(servers), tools),
      })
      -- Enables every Mason-installed server (including ones installed later).
      -- stylua is installed as a formatter only (conform), not as a language server.
      require("mason-lspconfig").setup({ automatic_enable = { exclude = { "stylua" } } })

      vim.diagnostic.config({
        severity_sort = true,
        virtual_text = { spacing = 2, prefix = "●" },
        float = { border = "rounded", source = true },
      })

      vim.api.nvim_create_autocmd("LspAttach", {
        group = vim.api.nvim_create_augroup("user_lsp_attach", { clear = true }),
        callback = function(ev)
          local tb = require("telescope.builtin")
          local map = function(lhs, rhs, desc)
            vim.keymap.set("n", lhs, rhs, { buffer = ev.buf, desc = "LSP: " .. desc })
          end
          -- K (hover), grn (rename), gra (code action), [d / ]d (diagnostics) are Neovim defaults
          map("gd", tb.lsp_definitions, "Go to definition")
          map("grr", tb.lsp_references, "References")
          map("gri", tb.lsp_implementations, "Implementations")
          map("gy", tb.lsp_type_definitions, "Type definition")
          map("<leader>cr", vim.lsp.buf.rename, "Rename symbol")
          map("<leader>ca", vim.lsp.buf.code_action, "Code action")
          map("<leader>ss", tb.lsp_document_symbols, "Symbols in file")
          map("<leader>sS", tb.lsp_dynamic_workspace_symbols, "Symbols in project")
          map("<leader>cd", vim.diagnostic.open_float, "Line diagnostics")

          -- Highlight other uses of the symbol under the cursor
          local client = vim.lsp.get_client_by_id(ev.data.client_id)
          -- Let basedpyright answer hover (K); ruff's hover is only lint-rule docs
          if client and client.name == "ruff" then
            client.server_capabilities.hoverProvider = false
          end
          if client and client:supports_method("textDocument/documentHighlight", ev.buf) then
            local group = vim.api.nvim_create_augroup("user_lsp_highlight_" .. ev.buf, { clear = true })
            vim.api.nvim_create_autocmd({ "CursorHold", "CursorHoldI" }, {
              group = group,
              buffer = ev.buf,
              callback = vim.lsp.buf.document_highlight,
            })
            vim.api.nvim_create_autocmd({ "CursorMoved", "CursorMovedI", "BufLeave" }, {
              group = group,
              buffer = ev.buf,
              callback = vim.lsp.buf.clear_references,
            })
          end
        end,
      })
    end,
  },

  -- Autocomplete. Tab / Shift-Tab pick an item, Enter accepts it.
  {
    "saghen/blink.cmp",
    version = "1.*", -- release tag ships a prebuilt fuzzy-matcher binary
    dependencies = { "rafamadriz/friendly-snippets" },
    opts = {
      keymap = {
        preset = "enter",
        ["<Tab>"] = { "select_next", "snippet_forward", "fallback" },
        ["<S-Tab>"] = { "select_prev", "snippet_backward", "fallback" },
      },
      completion = {
        -- Nothing is selected until you press Tab, so Enter still inserts a newline
        list = { selection = { preselect = false, auto_insert = true } },
        documentation = { auto_show = true, auto_show_delay_ms = 300 },
      },
      signature = { enabled = true },
      sources = { default = { "lsp", "path", "snippets", "buffer" } },
    },
  },
}
