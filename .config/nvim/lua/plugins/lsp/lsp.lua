return {
	{
		"mason-org/mason.nvim",
		dependencies = {
			{ "williamboman/mason-lspconfig.nvim" },
			{ "neovim/nvim-lspconfig" },
			{ "WhoIsSethDaniel/mason-tool-installer.nvim" },
			{
				"j-hui/fidget.nvim",
				opts = {
					progress = {
						suppress_on_insert = true,
					},
				},
			},
		},
		config = function()
			require("mason").setup()
			require("mason-tool-installer").setup({
				ensure_installed = { "stylua", "prettierd", "ruff" },
			})

			-- INSTALLING LSP SERVERS
			require("mason-lspconfig").setup({
				ensure_installed = { "lua_ls", "bashls", "marksman", "basedpyright", "ruff", "cssls", "vtsls" },
			})

			-- AUTO SUGGESTION
			vim.lsp.config("*", {
				capabilities = require("blink.cmp").get_lsp_capabilities(),
			})

			vim.lsp.config("ruff", {
				init_options = {
					settings = {
						configurationPreference = "filesystemFirst",
					},
				},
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
						disableOrganizeImports = true,
						analysis = {
							diagnosticMode = "openFilesOnly",
							typeCheckingMode = "basic",
							autoSearchPath = true,
							useLibraryCodeForTypes = true,
							inlayHints = {
								callArgumentNames = true,
								functionReturnTypes = true,
								variableTypes = false,
								genericTypes = false,
							},
							autoImportCompletions = true,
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

			vim.lsp.enable({ "lua_ls", "basedpyright", "bashls", "ruff", "marksman", "cssls", "vtsls" })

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

			vim.api.nvim_create_autocmd("LspAttach", {
				callback = function(ev)
					local client = vim.lsp.get_client_by_id(ev.data.client_id)
					if client and client.name == "ruff" then
						client.server_capabilities.hoverProvider = false
					end
				end,
			})
			-- KEYMAPS
			vim.api.nvim_create_autocmd("LspAttach", {
				group = vim.api.nvim_create_augroup("kickstart-lsp-attach", { clear = true }),
				callback = function(event)
					local client = vim.lsp.get_client_by_id(event.data.client_id)
					if client and client:supports_method("textDocument/inlayHint") then
						vim.lsp.inlay_hint.enable(true, { bufnr = event.buf })
					end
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
					map("K", function()
						vim.lsp.buf.hover({
							border = { "╭", "─", "╮", "│", "╯", "─", "╰", "│" },
						})
					end, "Hover Documentation")
				end,
			})
			vim.keymap.set("n", "<leader>cR", function()
				vim.cmd("lsp restart basedpyright")
			end, { desc = "[C]ode: [R]estart basedpyright (pick up new packages)" })

			-- Toggle Inlay Hints
			vim.keymap.set("n", "<leader>th", function()
				vim.lsp.inlay_hint.enable(not vim.lsp.inlay_hint.is_enabled({ bufnr = 0 }), { bufnr = 0 })
			end, { desc = "[T]oggle Inlay [H]ints" })

			-- Insert all inlay hints on the current line
			vim.keymap.set("n", "<leader>ti", function()
				local buf = vim.api.nvim_get_current_buf()
				local row = vim.api.nvim_win_get_cursor(0)[1] - 1
				local edits = {}
				for _, h in ipairs(vim.lsp.inlay_hint.get({ bufnr = buf })) do
					local hint = h.inlay_hint
					if hint.position.line == row then
						local client = vim.lsp.get_client_by_id(h.client_id)
						if client and not hint.textEdits and client:supports_method("inlayHint/resolve") then
							local resp = client:request_sync("inlayHint/resolve", hint, 500, buf)
							hint = resp and resp.result or hint
						end
						if client and hint.textEdits then
							edits[client.id] = vim.list_extend(edits[client.id] or {}, hint.textEdits)
						end
					end
				end
				if not next(edits) then
					return vim.notify("No insertable inlay hints on this line")
				end
				for id, e in pairs(edits) do
					vim.lsp.util.apply_text_edits(e, buf, vim.lsp.get_client_by_id(id).offset_encoding)
				end
			end, { desc = "[I]nsert Inlay Hints on line" })
		end,
	},
}
