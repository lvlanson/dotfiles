--[[
-- Adds decorators at the bottom of the document similar to zsh themes
+-------------------------------------------------+
| A | B | C                             X | Y | Z |
+-------------------------------------------------+
Small islands like the bar's, colours from config/look.lua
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
			-- only when they are unusual
			{
				"encoding",
				cond = function()
					return vim.bo.fileencoding ~= "" and vim.bo.fileencoding ~= "utf-8"
				end,
			},
			{
				"fileformat",
				cond = function()
					return vim.bo.fileformat ~= "unix"
				end,
			},
			"filetype",
		}

		opts.options.theme = require("config.look").lualine_theme()
		require("lualine").setup(opts)
	end,
	opts = {
		options = {
			component_separators = "",
			section_separators = { left = "\u{e0b4}", right = "\u{e0b6}" },
			globalstatus = true,
		},
		-- their own short line instead of a long buffer name
		extensions = { "fzf", "lazy", "mason", "oil" },
		sections = {
			lualine_a = {
				{
					"mode",
					separator = { left = "\u{e0b6}", right = "\u{e0b4}" },
					fmt = function(mode)
						return mode:sub(1, 1) .. mode:sub(2):lower()
					end,
				},
			},
			lualine_c = { { "filename", path = 1, symbols = { modified = "●", readonly = "\u{f033e}" } } },
			lualine_z = { { "location", separator = { left = "\u{e0b6}", right = "\u{e0b4}" } } },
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
