--[[
-- Adds decorators at the bottom of the document similar to zsh themes
+-------------------------------------------------+
| A | B | C                             X | Y | Z |
+-------------------------------------------------+
--]]
vim.api.nvim_set_hl(0, "LualineRecording", {
	fg = "#FFFFFF",
	bg = "#DC143C",
	bold = true,
})

return {
	"https://github.com/nvim-lualine/lualine.nvim",
	dependencies = {
		"https://github.com/linux-cultist/venv-selector.nvim",
		"https://github.com/nvim-lua/plenary.nvim",
	},
	event = "VeryLazy",
	opts = {
		options = {
			theme = "iceberg_dark",
			tabline = nil,
		},
		sections = {
			lualine_b = {
				-- 1. Recording indicator (visible only when recording)
				{
					function()
						local reg = vim.fn.reg_recording()
						if reg ~= "" then
							return "%#LualineRecording# RECORDING @" .. reg .. "%*"
						end
						return ""
					end,
					cond = function()
						return vim.fn.reg_recording() ~= ""
					end,
				},

				-- 2. Standard branch component (hidden while recording)
				{
					"branch",
					cond = function()
						return vim.fn.reg_recording() == ""
					end,
				},

				-- 3. Standard diff component (hidden while recording)
				{
					"diff",
					cond = function()
						return vim.fn.reg_recording() == ""
					end,
				},

				-- 4. Standard diagnostics component (hidden while recording)
				{
					"diagnostics",
					cond = function()
						return vim.fn.reg_recording() == ""
					end,
				},
			},
			lualine_x = {
				{
					function()
						local vs = require("venv-selector")
						local Path = require("plenary.path")
						local venv_path = vs.venv()
						if not venv_path or venv_path == "" then
							vim.notify("python not found")
							return ""
						end
						local path = Path:new(venv_path)
						local home = path.path.home
						local cwd = Path:new(path:normalize(home)):shorten(5)
						return cwd
					end,
					cond = function()
						return vim.bo.filetype == "python"
					end,
					separator = { left = "", right = "" },
				},
			},
		},
	},
}
