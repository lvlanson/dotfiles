return {
	"linux-cultist/venv-selector.nvim",
	dependencies = {
		"ibhagwan/fzf-lua",
		"neovim/nvim-lspconfig",
	},
	ft = "python", -- Load when opening Python files
	keys = {
		{ "<leader>fv", "<cmd>VenvSelect<cr>" }, -- Open picker on keymap
	},
	opts = {
		options = {
			picker = "fzf-lua",
			cached_venv_automatic_activation = true,
			notify_user = false,
			lsp_client_name = "basedpyright",
		},
		search = {
			arch = {
				command = "fd '^python3$' /usr/bin -d 1 -E /proc",
			},
		},
	},
}
