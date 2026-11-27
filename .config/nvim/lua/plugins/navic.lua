-- lua/plugins/navic.lua
return {
	"SmiteshP/nvim-navic",
	dependencies = { "neovim/nvim-lspconfig" },
	opts = {
		lsp = {
			auto_attach = true, -- attach to any LSP client that supports document symbols
		},
		highlight = true, -- use NavicIcons*/NavicText highlight groups (colorscheme-aware)
		separator = "  ", -- needs a Nerd Font; use " > " if you don't have one
		depth_limit = 5, -- 0 = unlimited
		depth_limit_indicator = "..",
		click = true, -- click a crumb to jump to it
	},
	config = function(_, opts)
		require("nvim-navic").setup(opts)

		-- Only show the winbar in windows whose buffer has a symbol-capable LSP,
		-- so plain text / no-LSP buffers don't get an empty bar.
		vim.api.nvim_create_autocmd("LspAttach", {
			group = vim.api.nvim_create_augroup("navic_winbar", { clear = true }),
			callback = function(args)
				local client = vim.lsp.get_client_by_id(args.data.client_id)
				if client and client.server_capabilities.documentSymbolProvider then
					vim.wo.winbar = "%{%v:lua.require'nvim-navic'.get_location()%}"
				end
			end,
		})
	end,
}
