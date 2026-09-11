return {
	"nvim-treesitter/nvim-treesitter-textobjects",
	branch = "main",
	init = function()
		-- Disable entire built-in ftplugin mappings to avoid conflicts.
		-- See https://github.com/neovim/neovim/tree/master/runtime/ftplugin for built-in ftplugins.
		vim.g.no_plugin_maps = true

		-- Or, disable per filetype (add as you like)
		-- vim.g.no_python_maps = true
		-- vim.g.no_ruby_maps = true
		-- vim.g.no_rust_maps = true
		-- vim.g.no_go_maps = true
	end,
	config = function()
		-- put your config here
		require("nvim-treesitter-textobjects").setup({
			move = {
				set_jumps = true,
				enable = true,
			},
		})

		local move = require("nvim-treesitter-textobjects.move")
		-- jump between function definitions
		-- next
		vim.keymap.set({ "n", "x", "o" }, "öf", function()
			move.goto_next_start("@function.outer", "textobjects")
		end, { desc = "[M]ove To Next [F]unction Definition" })
		-- prev
		vim.keymap.set({ "n", "x", "o" }, "äf", function()
			move.goto_previous_start("@function.outer", "textobjects")
		end, { desc = "[M]ove To Previous [F]unction Definition" })
		-- jump between class definitions
		-- next
		vim.keymap.set({ "n", "x", "o" }, "öc", function()
			move.goto_next("@class.outer", "textobjects")
		end, { desc = "[M]ove To Next [C]lass Definition" })
		-- prev
		vim.keymap.set({ "n", "x", "o" }, "äc", function()
			move.goto_previous("@class.outer", "textobjects")
		end, { desc = "[M]ove To Previous [C]lass Definition" })

		-- control flow jumps
		-- jump between ifs
		vim.keymap.set({ "n", "x", "o" }, "öi", function()
			move.goto_next_start("@conditional.outer", "textobjects")
		end, { desc = "[M]ove To Next [I]f" })
		vim.keymap.set({ "n", "x", "o" }, "äi", function()
			move.goto_previous_start("@conditional.outer", "textobjects")
		end, { desc = "[M]ove to Previous [I]f" })

		-- jump between loops
		vim.keymap.set({ "n", "x", "o" }, "öl", function()
			move.goto_next_start("@loop.outer", "textobjects")
		end, { desc = "[M]ove To Next [L]oop" })
		vim.keymap.set({ "n", "x", "o" }, "äl", function()
			move.goto_previous_start("@loop.outer", "textobjects")
		end, { desc = "[M]ove to Previous [L]oop" })

		-- jump between local scopes
		vim.keymap.set({ "n", "x", "o" }, "ös", function()
			move.goto_next_start("@local.scope", "locals")
		end, { desc = "[M]ove To Next Local [S]cope" })
		vim.keymap.set({ "n", "x", "o" }, "äs", function()
			move.goto_previous_start("@local.scope", "locals")
		end, { desc = "[M]ove To Previous Local [S]cope" })

		-- make moves repeatable
		local ts_repeat_move = require("nvim-treesitter-textobjects.repeatable_move")
		vim.keymap.set({ "n", "x", "o" }, ";", ts_repeat_move.repeat_last_move_next)
		vim.keymap.set({ "n", "x", "o" }, ",", ts_repeat_move.repeat_last_move_previous)

		vim.keymap.set({ "n", "x", "o" }, "f", ts_repeat_move.builtin_f_expr, { expr = true })
		vim.keymap.set({ "n", "x", "o" }, "F", ts_repeat_move.builtin_F_expr, { expr = true })
		vim.keymap.set({ "n", "x", "o" }, "t", ts_repeat_move.builtin_t_expr, { expr = true })
		vim.keymap.set({ "n", "x", "o" }, "T", ts_repeat_move.builtin_T_expr, { expr = true })
	end,
}
