--[[

keeps the cursor locked in in the center of the document

--]]
return {
	"joshuadanpeterson/typewriter",
	dependencies = {
		"nvim-treesitter/nvim-treesitter",
	},
	config = function()
		require("typewriter").setup({
			start_enabled = true,
			always_center = true,
			enable_horizontal_scroll = false,
			enable_notifications = false,
			disabled_filetypes = { "toggleterm", "NvimTree", "terminal" },
			disabled_buftypes = { "terminal", "nofile", "prompt" },
		})
		vim.api.nvim_create_autocmd({ "FileType", "BufEnter", "TermOpen" }, {
			group = vim.api.nvim_create_augroup("TypewriterExclusions", { clear = true }),
			callback = function(args)
				vim.schedule(function()
					if not vim.api.nvim_buf_is_valid(args.buf) then
						return
					end

					local ft = vim.api.nvim_get_option_value("filetype", { buf = args.buf })
					local bt = vim.api.nvim_get_option_value("buftype", { buf = args.buf })

					local tw = require("typewriter")

					if ft == "fzf" or ft == "fzf-lua" or bt == "prompt" or bt == "terminal" or bt == "nofile" then
						pcall(tw.disable)
					else
						pcall(tw.enable)
					end
				end)
			end,
		})
	end,
	opts = {},
}
