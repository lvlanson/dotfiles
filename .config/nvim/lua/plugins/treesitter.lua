--[[
-- Plugin which is required by many other plugins
--
-- Provides:
--      advanced syntax highlighting
--      
--]]
return {
	"nvim-treesitter/nvim-treesitter", -- better syntax highlighting
	branch = "master",
	lazy = false,
	build = ":TSUpdate",
	highlight = { enable = true },
	indent = { enable = true },
	matchup = { enable = true },
	ensure_installed = {
		"vim",
		"vimdoc",
		"python",
		"rust",
		"html",
		"latex",
		"yaml",
		"lua",
		"c",
		"bash",
		"regex",
		"markdown",
		"markdown_inline",
	},
	sync_install = false,
	auto_install = true,
}
