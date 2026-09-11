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
		local commands = require("typewriter.commands")
		local center = commands.center_cursor
		commands.center_cursor = function(...)
			if vim.bo.buftype ~= "" then
				return
			end
			local mode = vim.api.nvim_get_mode().mode
			if mode == "t" or mode == "nt" then
				return
			end
			return center(...)
		end
	end,
	opts = {},
}
