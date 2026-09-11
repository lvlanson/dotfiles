return {
	"dimtion/guttermarks.nvim",
	event = { "BufReadPost", "BufNewFile" },
	config = function()
		require("guttermarks").setup({
			sign_priority = 10,
			sign_hl = "DiagnosticInfo", -- uses your theme's blue
			number_hl = "CursorLineNr", -- highlights the line number too
		})
	end,
}
