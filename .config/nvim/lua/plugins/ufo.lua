--[[

enhanced folding functionality

|                                               | Command |
| --------------------------------------------- | ------- |
| fold codelines on cursor/highlighted (manual) | `zf`    |
| expand codelines on cursor                    | `zo`    |
| fold codelines with predefined fold           | `zz`    |
| toggle fold                                   | `za`    |
| delete all folds under cursor                 | `zD`    |
| delete a single level of folds                | `zd`    |

For the plugin use we have setup additional commands

|					    | Command  |
| ---------------------	| -------- |
| reveal all folds	    | `zR`     |
| close all folds 	    | `zM`     |
| peek into fold  	    | `zK`     |
| fold all to level num | `zl` num |

--]]

return {
	"kevinhwang91/nvim-ufo",
	dependencies = "kevinhwang91/promise-async",
	event = "VeryLazy",
	config = function(_, opts)
		vim.o.foldenable = true
		vim.o.foldcolumn = "0"
		vim.o.foldlevel = 99
		vim.o.foldlevelstart = 99

		vim.keymap.set("n", "zR", require("ufo").openAllFolds, { desc = "Fold Open All" })
		vim.keymap.set("n", "zM", require("ufo").closeAllFolds, { desc = "Fold Close all" })
		vim.keymap.set("n", "zK", function()
			local winid = require("ufo").peekFoldedLinesUnderCursor()
			if not winid then
				vim.lsp.buf.hover()
			end
		end, { desc = "Fold Peek Into (Preview)" })
		vim.keymap.set("n", "zf", "zf", { desc = "Fold Highligted" })
		vim.keymap.set("n", "zo", "zo", { desc = "Fold-Expand Highlighted" })
		vim.keymap.set("n", "zz", "zz", { desc = "Fold Predefined Fold" })
		vim.keymap.set("n", "za", "za", { desc = "Fold Toggle" })
		vim.keymap.set("n", "zD", "zD", { desc = "Fold Delete All" })
		vim.keymap.set("n", "zd", "zd", { desc = "Fold Single Level" })

		require("ufo").setup({
			provider_selector = function(bufnr, filetype, buftype)
				return { "treesitter", "indent" }
			end,
		})
		vim.keymap.set("n", "zl", function()
			local fold_level = vim.v.count

			if fold_level == 0 then
				fold_level = 1
			end

			require("ufo").closeFoldsWith(fold_level)

			return ""
		end, { desc = "Fold Close Folds at Level count (default 1)" })
	end,
}
