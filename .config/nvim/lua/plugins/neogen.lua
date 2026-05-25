--[[

generates automatic annotations/docstrings

<leader>nf - generate
<C-l> - jump next
<C-h> - jump prev
--]]

return {
	"danymat/neogen",
	config = function()
		require("neogen").setup({
			languages = {
				rust = {
					template = {
						annotation_convention = "rust_alternative",
					},
				},
			},
		})
		local opts = { noremap = true, silent = true }
		-- generate documentation
		vim.keymap.set("n", "<Leader>nf", function()
			require("neogen").generate()
		end, opts)

		-- cycle through snippets
		vim.keymap.set("i", "<C-l>", function()
			require("neogen").jump_next()
		end, opts)
		vim.keymap.set("i", "<C-h>", function()
			require("neogen").jump_prev()
		end, opts)
	end,
	-- Uncomment next line if you want to follow only stable versions
	-- version = "*"
}
