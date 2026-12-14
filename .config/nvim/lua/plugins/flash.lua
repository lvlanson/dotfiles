--[[
    when searching for strings in file with / or ? 
    it adds labels next to the matches to navigate 
    faster between results
   
    Usage:
    (NORMAL MODE)
    - s + search string, matches are labeled
    - S highlight via treesitter
       ; get parent
       , get child
   
    when searching with / or ?
    - /string + ctrl s (<c-s>) enables flash on search results
   
    when searching for single characters
    - f + char finds all char occurences and puts cursor ONTO
       f move forward
       F move backward
    - t + char finds all char occurences and puts cursor BEFORE
       t move forward
       T move backward

    when wanting to perform an action on specific selections
    - type operator first (d, y, x) + r + string + operator again
    - R + search string + label -> highlights treesitter element
--]]

return {
	"folke/flash.nvim",
	event = "VeryLazy",
	---@type Flash.Config
	opts = {
		modes = {
			search = {
				enabled = true, -- enables flash by default when searching with ? or /
			},
			char = {
				jump_labels = true,
			},
		},
	},
	keys = {
		{
			"s",
			mode = { "n", "x", "o" },
			function()
				require("flash").jump()
			end,
			desc = "Flash",
		},
		{
			"S",
			mode = { "n", "x", "o" },
			function()
				require("flash").treesitter()
			end,
			desc = "Flash Treesitter",
		},
		{
			"r",
			mode = "o",
			function()
				require("flash").remote()
			end,
			desc = "Remote Flash",
		},
		{
			"R",
			mode = { "o", "x" },
			function()
				require("flash").treesitter_search()
			end,
			desc = "Treesitter Search",
		},
		{
			"<c-s>",
			mode = { "c" },
			function()
				require("flash").toggle()
			end,
			desc = "Toggle Flash Search",
		},
	},
}
