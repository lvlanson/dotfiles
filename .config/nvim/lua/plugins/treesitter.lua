--[[
-- Plugin which is required by many other plugins
--
-- Provides:
--      advanced syntax highlighting
--      
--]]

return {
	"nvim-treesitter",
	branch = "main",
	lazy = false,
	build = ":TSUpdate",

	config = function()
		require("nvim-treesitter").setup()

		require("nvim-treesitter").install({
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
			"typescript",
			"javascript",
			"tsx",
		})

		vim.api.nvim_create_autocmd("FileType", {
			callback = function()
				local lang = vim.treesitter.language.get_lang(vim.bo.filetype)

				if lang and vim.treesitter.language.add(lang) then
					vim.treesitter.start()
				end
			end,
		})
	end,
}

-- return {
-- 	"nvim-treesitter/nvim-treesitter", -- better syntax highlighting
-- 	branch = "master",
-- 	lazy = false,
-- 	build = ":TSUpdate",
-- 	highlight = { enable = true },
-- 	indent = { enable = true },
-- 	matchup = { enable = true },
-- 	ensure_installed = {
-- 		"vim",
-- 		"vimdoc",
-- 		"python",
-- 		"rust",
-- 		"html",
-- 		"latex",
-- 		"yaml",
-- 		"lua",
-- 		"c",
-- 		"bash",
-- 		"regex",
-- 		"markdown",
-- 		"markdown_inline",
-- 		"typescript",
-- 		"javascript",
-- 	},
-- 	sync_install = false,
-- 	auto_install = true,
-- }
