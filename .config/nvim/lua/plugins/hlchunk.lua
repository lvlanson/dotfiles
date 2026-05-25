--[[
  Shows indentation of files
  - "chunk" highlights a indentation chunk
  - "indent" highlights indentations with ┊
  - "line_num" highlights the line numbers of some indentation on the left
--]]

return {
	"shellRaining/hlchunk.nvim",
	event = { "BufReadPre", "BufNewFile" },
	config = function()
		require("hlchunk").setup({
			chunk = {
				enable = true,
				duration = 120,
				user_treesitter = true,
			},
			indent = {
				chars = { "┊" },
				enable = true,
				use_treesitter = true,
			},
			line_num = {
				enable = true,
				style = "#78aafa",
			},
		})
	end,
}
