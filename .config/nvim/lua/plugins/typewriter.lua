--[[

keeps the cursor locked in in the center of the document

--]]
return {
	"joshuadanpeterson/typewriter",
	dependencies = {
		"nvim-treesitter/nvim-treesitter",
	},
	config = function()
		require("typewriter").setup({
			start_enabled = true,
			always_center = true,
			enable_horizontal_scroll = false,
			enable_notifications = false,
		})
	end,
	opts = {},
}
