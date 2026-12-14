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
	-- at startup, before any window exists: foldlevel is per window, so set in
	-- config (after VeryLazy) it reached only the current window and every other
	-- open window (splits, file tree, restored session) kept 0, all folded
	init = function()
		vim.o.foldenable = true
		vim.o.foldcolumn = "0"
		vim.o.foldlevel = 99
		vim.o.foldlevelstart = 99
	end,
	config = function(_, opts)
		vim.keymap.set("n", "zR", require("ufo").openAllFolds, { desc = "Fold Open All" })
		vim.keymap.set("n", "zM", require("ufo").closeAllFolds, { desc = "Fold Close all" })
		vim.keymap.set("n", "zK", function()
			local winid = require("ufo").peekFoldedLinesUnderCursor()
			if not winid then
				vim.lsp.buf.hover()
			end
		end, { desc = "Fold Peek Into (Preview)" })
		require("which-key").add({
			{ "zf", desc = "Fold Highligted" },
			{ "zo", desc = "Fold-Expand" },
			{ "zz", desc = "Center Cursor" },
			{ "za", desc = "Fold Toggle" },
			{ "zD", desc = "Fold Delete All" },
			{ "zd", desc = "Fold Single Level" },
		})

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
