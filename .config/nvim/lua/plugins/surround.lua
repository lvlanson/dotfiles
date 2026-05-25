--[[
ma + motion/textobject + output id	-> surround add
md + output id				-> surround delete
mr + input id (find) + output id (add)	-> surround replace
mf + input id (find)			-> surround find
mh + input id (highlight)		-> surround highlight
n / l					-> next / last
--]]
return {
	"nvim-mini/mini.surround",
	version = "*",
	opts = {
		mappings = {
			add = "<leader>sa",
			delete = "<leader>sd",
			find = "<leader>sF",
			find_left = "<leader>sf",
			highlight = "<leader>sh",
			replace = "<leader>sr",
		},
	},
	dependencies = { "folke/which-key.nvim" },
	config = function(_, opts)
		require("mini.surround").setup(opts)
		local wk = require("which-key")
		wk.add({
			{ "<leader>s", group = "surround" },
			{
				"<leader>sa",
				desc = "add surrounding in visual mode or on motion (v recommended)",
				mode = "n",
			},
			{ "<leader>sd", desc = "delete surrounding", mode = "n" },
			{ "<leader>sf", desc = "find surrounding left", mode = "n" },
			{ "<leader>sF", desc = "find surrounding right", mode = "n" },
			{ "<leader>sh", desc = "highlight surrounding", mode = "n" },
			{ "<leader>sr", desc = "replace surrounding", mode = "n" },
		})
	end,
}
