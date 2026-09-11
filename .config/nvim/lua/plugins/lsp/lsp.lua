return {
	{
		"mason-org/mason.nvim",
		dependencies = {
			{ "williamboman/mason-lspconfig.nvim" },
			{ "neovim/nvim-lspconfig" },
			{ "WhoIsSethDaniel/mason-tool-installer.nvim" },
			{
				"j-hui/fidget.nvim",
			},
		},
		config = function()
			require("mason").setup()
			require("mason-tool-installer").setup({
				ensure_installed = { "stylua", "prettierd", "isort", "black" },
			})

			-- INSTALLING LSP SERVERS
			require("mason-lspconfig").setup({
				ensure_installed = { "lua_ls", "bashls", "marksman", "basedpyright", "cssls", "vtsls" },
			})

			-- AUTO SUGGESTION
			vim.lsp.config("*", {
				capabilities = require("blink.cmp").get_lsp_capabilities(),
			})

			vim.lsp.config("lua_ls", {
				cmd = { "lua-language-server" },
				root_markers = {
					".luarc.json",
					".luarc.jsonc",
					".luacheckrc",
					".stylua.toml",
					"stylua.toml",
					"selene.toml",
					"selene.yml",
					".git",
				},
				filetypes = { "lua" },
				settings = {
					Lua = {
						runtime = {
							version = "LuaJIT",
							path = vim.split(package.path, ";"),
						},
						workspace = {
							library = {
								"/usr/share/hypr/stubs/",
							},
							checkThirdParty = false,
							preloadFileSize = 10000,
						},
						telemetry = { enable = false },
						diagnostics = { globals = { "vim", "hl" } },
					},
				},
			})

			vim.lsp.config("basedpyright", {
				cmd = { "basedpyright-langserver", "--stdio" },
				filetypes = { "python" },
				root_markers = { "pyproject.toml", "setup.py", "setup.cfg", "requirements.txt" },
				handlers = {
					["window/showMessage"] = function(err, results, ctx, config)
						if results and results.type ~= vim.lsp.protocol.MessageType.Error then
							return
						end
						vim.lsp.handlers["window/showMessage"](err, results, ctx, config)
					end,
				},
				settings = {
					basedpyright = {
						analysis = {
							diagnosticMode = "openFilesOnly",
							typeCheckingMode = "basic",
							autoSearchPath = true,
							useLibraryCodeForTypes = true,
						},
					},
				},
			})
			vim.lsp.config("vtsls", {
				cmd = { "vtsls", "--stdio" },
				filetypes = { "typescript", "typescriptreact", "javascript", "javascriptreact" },
				root_markers = { "package.json", "tsconfig.json", "jsconfig.json", ".git" },
				settings = {
					typescript = {
						updateImportOnFileMove = { enabled = "always" },
					},
				},
			})

			vim.lsp.enable({ "lua_ls", "basedpyright", "bashls", "marksman", "cssls", "vtsls" })

			-- CONFIGURING DIAGNOSTICS
			vim.diagnostic.config({
				severity_sort = true,
				float = { border = "rounded", source = "if_many" },
				underline = { severity = vim.diagnostic.severity.ERROR },
				signs = {
					text = {
						[vim.diagnostic.severity.ERROR] = "󰅚 ",
						[vim.diagnostic.severity.WARN] = "󰀪 ",
						[vim.diagnostic.severity.INFO] = "󰋽 ",
						[vim.diagnostic.severity.HINT] = "󰌶 ",
					},
				},
				virtual_text = false,
			})
			-- KEYMAPS
			vim.api.nvim_create_autocmd("LspAttach", {
				group = vim.api.nvim_create_augroup("kickstart-lsp-attach", { clear = true }),
				callback = function(event)
					local map = function(keys, func, desc, mode)
						mode = mode or "n"
						vim.keymap.set(mode, keys, func, { buffer = event.buf, desc = "LSP: " .. desc })
					end
					map("gd", require("fzf-lua").lsp_definitions, "[G]oto [D]efinition")
					map("gr", require("fzf-lua").lsp_references, "[G]oto [R]eferences")
					map("gI", require("fzf-lua").lsp_implementations, "[G]oto [I]mplementation")
					map("<leader>D", require("fzf-lua").lsp_typedefs, "Type [D]efinition")
					map("<leader>ds", require("fzf-lua").lsp_document_symbols, "[D]ocument [S]ymbols")
					map("<leader>ws", require("fzf-lua").lsp_live_workspace_symbols, "[W]orkspace [S]ymbols")
					map("<leader>cr", vim.lsp.buf.rename, "[R]e[n]ame")
					map("<leader>ca", vim.lsp.buf.code_action, "[C]ode [A]ction", { "n", "x" })
					map("gD", vim.lsp.buf.declaration, "[G]oto [D]eclaration")
				end,
			})
			vim.keymap.set("n", "<leader>cR", function()
				vim.cmd("LspRestart basedpyright")
			end, { desc = "[C]ode: [R]estart basedpyright (pick up new packages)" })
		end,
	},
}
