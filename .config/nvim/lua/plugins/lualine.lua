--[[
-- Adds decorators at the bottom of the document similar to zsh themes
+-------------------------------------------------+
| A | B | C                             X | Y | Z |
+-------------------------------------------------+
--]]
return {
	"https://github.com/nvim-lualine/lualine.nvim",
	dependencies = {
		"https://github.com/linux-cultist/venv-selector.nvim",
		"https://github.com/nvim-lua/plenary.nvim",
	},
	event = "VeryLazy",
	config = function(_, opts)
		vim.api.nvim_set_hl(0, "LualineRecording", { fg = "#FFFFFF", bg = "#DC143C", bold = true })
		local venv_cache = ""
		local function refresh_venv()
			local ok, vs = pcall(require, "venv-selector")
			if not ok then
				venv_cache = ""
				return
			end
			local venv_path = vs.venv()
			if not venv_path or venv_path == "" then
				venv_cache = ""
				return
			end
			local Path = require("plenary.path")
			local p = Path:new(venv_path)
			venv_cache = Path:new(p:normalize(Path.path.home)):shorten(5)
		end

		vim.api.nvim_create_autocmd("User", {
			pattern = "VenvSelectorActivated",
			group = vim.api.nvim_create_augroup("LualineVenv", { clear = true }),
			callback = refresh_venv,
		})

		opts.sections.lualine_x = {
			{
				function()
					return venv_cache
				end,
				cond = function()
					return vim.bo.filetype == "python" and venv_cache ~= ""
				end,
				separator = { left = "", right = "" },
			},
			"encoding",
			"fileformat",
			"filetype",
		}

		require("lualine").setup(opts)
	end,
	opts = {
		options = {
			theme = "iceberg_dark",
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
		},
	},
}
