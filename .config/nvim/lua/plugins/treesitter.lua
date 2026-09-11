--[[
-- Plugin which is required by many other plugins
--
-- Provides:
--      advanced syntax highlighting
--      
--]]

return {
	"nvim-treesitter/nvim-treesitter",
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
			group = vim.api.nvim_create_augroup("TreesitterSetup", { clear = true }),
			callback = function()
				local lang = vim.treesitter.language.get_lang(vim.bo.filetype)

				if lang and vim.treesitter.language.add(lang) then
					vim.bo.indentexpr = "v:lua.require'nvim-treesitter'.indentexpr()"
					vim.treesitter.start()
				end
			end,
		})
	end,
}
