return {
	"https://github.com/stevearc/oil.nvim", -- file browser
	config = function()
		require("oil").setup()
	end,
	keys = {
		{ "-", "<Cmd>Oil<CR>", desc = "Browse files from here" }, -- Activate with -
	},
}
