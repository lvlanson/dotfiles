--[[
displays diagnostics on the line where the cursor is 
displays:
    - warnings
    - errors
    - infos
    - hints

--]]

return {
	"rachartier/tiny-inline-diagnostic.nvim",
	event = "VeryLazy",
	priority = 1000,
	opts = {
		preset = "ghost",
		options = {
			multilines = {
				enabled = true,
				always_show = true,
			},
			add_messages = {
				display_count = true,
			},
		},
	},
	config = function(_, opts)
		vim.print("test")
		require("tiny-inline-diagnostic").setup(opts)
		vim.diagnostic.config({ virtual_text = false })
	end,
}
