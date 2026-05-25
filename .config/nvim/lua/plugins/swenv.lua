return {
	"linux-cultist/venv-selector.nvim",
	dependencies = {
		"neovim/nvim-lspconfig",
		"ibhagwan/fzf-lua",
	},
	ft = "python", -- Load when opening Python files
	keys = {
		{ "<leader>fv", "<cmd>VenvSelect<cr>" }, -- Open picker on keymap
	},
	opts = {
		options = {
			picker = "fzf-lua",
		},
	},
}
