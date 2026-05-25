--[[
-- Adjusts tabwidth heuristically on the file one is
-- working on. Supposed someone is working on a file
-- with a different tabstop, then the tabstop of the
-- file is being used.
--]]

return {
	"https://github.com/tpope/vim-sleuth", -- automatic indent according to language
	event = { "BufReadPost", "BufNewFile" },
}
