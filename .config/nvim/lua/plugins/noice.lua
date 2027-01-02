return {
	"folke/noice.nvim",
	event = "VeryLazy",
	opts = {
		lsp = {
			signature = { enabled = false },
			hover = { enabled = false },
			-- override markdown rendering so that **cmp** and other plugins use **Treesitter**
			override = {
				["vim.lsp.util.convert_input_to_markdown_lines"] = true,
				["vim.lsp.util.stylize_markdown"] = true,
			},
			progress = { enabled = false },
		},
		-- you can enable a preset for easier configuration
		presets = {
			bottom_search = true, -- use a classic bottom cmdline for search
			long_message_to_split = false, -- long messages will be sent to a split
			inc_rename = false, -- enables an input dialog for inc-rename.nvim
		},
		views = {
			cmdline_popup = {
				position = {
					row = 5,
					col = "50%",
				},
				size = {
					width = 60,
					height = "auto",
				},
			},
			popupmenu = {
				relative = "editor",
				position = {
					row = 8,
					col = "50%",
				},
				size = {
					width = 60,
					height = 10,
				},
				border = {
					style = "rounded",
					padding = { 0, 1 },
				},
				win_options = {
					winhighlight = { Normal = "Normal", FloatBorder = "DiagnosticInfo" },
				},
			},
		},
	},
	dependencies = {
		-- if you lazy-load any plugin below, make sure to add proper `module="..."` entries
		"MunifTanjim/nui.nvim",
		-- OPTIONAL:
		--   `nvim-notify` is only needed, if you want to use the notification view.
		--   If not available, we use `mini` as the fallback
		-- the colour its popups fade in from, the background itself is glass
		{ "rcarriga/nvim-notify", opts = { background_colour = "#15151a" } },
	},
	config = function(_, opts)
		require("noice").setup(opts)
		-- Show Noice diagnostics
		vim.keymap.set("n", "<leader>fn", function()
			vim.cmd("Noice fzf")
		end, { desc = "[N]oice Diagnostics" })

		-- Close Diagnoistic Windows
		vim.keymap.set("n", "<Esc>", function()
			require("notify").dismiss()
		end, { desc = "Dismiss Notifications Popups" })

		-- scroll down in lsp signature
		vim.keymap.set({ "n", "i", "s" }, "<C-f>", function()
			if not require("noice.lsp").scroll(4) then
				return "<C-f>"
			end
		end, { desc = "Scroll Signature Down", silent = true, expr = true })

		-- scroll up in lsp signature
		vim.keymap.set({ "n", "i", "s" }, "<C-b>", function()
			if not require("noice.lsp").scroll(-4) then
				return "<C-b>"
			end
		end, { desc = "Scroll Signature Up", silent = true, expr = true })
		-- vim.keymap.set({ "n", "i" }, "<A-s>", vim.lsp.buf.signature_help, { desc = "Signature Help" })
	end,
}
