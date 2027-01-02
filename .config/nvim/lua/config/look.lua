--[[

The look of Neovim in this desktop: glass like the bar's panels, and the same
accent colour as the bar and the windows. The bar (ags/modules/theme.ts) writes
it to ~/.local/state/hypr/accent, open editors change along.

 - theme.lua calls setup() after the colorscheme
 - plugins/lualine.lua and plugins/alpha.lua use lualine_theme() and start()

--]]

local M = {}

local FILE = vim.env.HOME .. "/.local/state/hypr/accent"
-- an island of the bar, the line under the cursor, secondary text, text on the accent
local ISLAND, LINE, MUTED, DARK = "#2d2d37", "#22222b", "#c4cad6", "#0f1a20"
-- every mode keeps a colour of its own, normal has the accent
local MODES = { insert = "#a6e3b4", visual = "#d6b8ff", replace = "#ffb4aa", command = "#ffd38a" }

local function accent()
	local file = io.open(FILE, "r")
	local hex = file and (file:read("l") or ""):match("^%x%x%x%x%x%x$")
	if file then
		file:close()
	end
	return "#" .. (hex or "b7f3ff")
end

-- a over b, share in percent
local function mix(a, b, share)
	local out = "#"
	for i = 2, 6, 2 do
		local x, y = tonumber(a:sub(i, i + 1), 16), tonumber(b:sub(i, i + 1), 16)
		out = out .. ("%02x"):format(math.floor((x * share + y * (100 - share)) / 100 + 0.5))
	end
	return out
end

-- changes only the given attributes of the groups
local function set(names, with)
	for _, name in ipairs(names) do
		local old = vim.api.nvim_get_hl(0, { name = name, link = false })
		vim.api.nvim_set_hl(0, name, vim.tbl_extend("force", old, with))
	end
end

local function apply()
	local ac = accent()
	-- no background of its own: the terminal is glass
	set({
		"Normal", "NormalNC", "NormalFloat", "FloatBorder", "FloatTitle", "SignColumn", "FoldColumn",
		"LineNr", "EndOfBuffer", "WinBar", "WinBarNC", "MsgArea", "StatusLine", "StatusLineNC",
		"Pmenu", "BlinkCmpMenu", "BlinkCmpMenuBorder", "BlinkCmpDoc", "BlinkCmpDocBorder",
	}, { bg = "NONE" })
	-- the icons in the completion menu
	set(vim.fn.getcompletion("BlinkCmpKind", "highlight"), { bg = "NONE" })
	set({ "CursorLine" }, { bg = LINE })
	-- dark grey text gets lost on glass
	set({ "LspInlayHint" }, { bg = "NONE", fg = "#7d8394", italic = true })
	set({ "Comment", "@comment" }, { fg = "#8b91a3" })
	set({ "LineNr" }, { fg = "#6c7283" })

	set({
		"CursorLineNr", "FloatBorder", "FloatTitle", "Directory", "HLChunk1", "HLLineNum1",
		"FzfLuaBorder", "FzfLuaTitle", "BlinkCmpMenuBorder", "BlinkCmpDocBorder", "WhichKeyBorder",
		"FzfLuaFzfPointer", "FzfLuaFzfMatch", "NoiceCmdlineIcon", "NoiceCmdlinePopupBorder", "NoiceCmdlinePopupTitle",
	}, { fg = ac })
	for _, name in ipairs({ "Visual", "PmenuSel", "BlinkCmpMenuSelection", "BlinkCmpDocCursorLine", "FzfLuaFzfCursorLine" }) do
		vim.api.nvim_set_hl(0, name, { bg = mix(ac, "#1c1c24", 32) })
	end
	vim.api.nvim_set_hl(0, "Search", { bg = mix(ac, "#1c1c24", 45) })
	for _, name in ipairs({ "IncSearch", "CurSearch" }) do
		vim.api.nvim_set_hl(0, name, { bg = ac, fg = DARK })
	end
	vim.api.nvim_set_hl(0, "MatchParen", { fg = ac, bold = true, underline = true })

	vim.api.nvim_set_hl(0, "StartTitle", { fg = ac, bold = true })
	vim.api.nvim_set_hl(0, "StartKey", { fg = ac })
	vim.api.nvim_set_hl(0, "StartText", { fg = "#ffffff" })
	vim.api.nvim_set_hl(0, "StartHead", { fg = MUTED, bold = true })
end

-- the status line: islands like the bar's
function M.lualine_theme()
	local island, text = { fg = "#ffffff", bg = ISLAND }, { fg = MUTED, bg = "NONE" }
	local theme = { inactive = { a = text, b = text, c = text } }
	for mode, color in pairs(vim.tbl_extend("keep", { normal = accent() }, MODES)) do
		theme[mode] = { a = { fg = DARK, bg = color, gui = "bold" }, b = island, c = text }
	end
	return theme
end

-- the start screen: what is done most and the last files, in the middle
local START_WIDTH, START_FILES = 56, 6

function M.start()
	local function button(key, text, run)
		local item = require("alpha.themes.dashboard").button(key, text, run)
		item.opts.hl, item.opts.hl_shortcut, item.opts.width = "StartText", "StartKey", START_WIDTH
		return item
	end
	local function text(val, hl)
		return { type = "text", val = val, opts = { hl = hl, position = "center" } }
	end
	local function space(lines)
		return { type = "padding", val = lines }
	end

	-- read when the screen is drawn: Neovim doesn't know the files before
	local function files()
		local items = {}
		for _, file in ipairs(vim.v.oldfiles) do
			if #items == START_FILES then
				break
			end
			if vim.fn.filereadable(file) == 1 and not file:match("COMMIT_EDITMSG$") then
				local name = vim.fs.basename(file)
				local icon = require("nvim-web-devicons").get_icon(name, nil, { default = true })
				local folder = vim.fn.fnamemodify(vim.fs.dirname(file), ":~")
				local room = math.max(8, START_WIDTH - 10 - vim.fn.strdisplaywidth(name))
				if #folder > room then
					folder = "…" .. folder:sub(1 - room)
				end
				local item = button(tostring(#items + 1), icon .. "  " .. name .. "  " .. folder, "<cmd>edit " .. vim.fn.fnameescape(file) .. "<cr>")
				local folder_at = #icon + 2 + #name
				item.opts.hl = { { "StartText", 0, folder_at }, { "Comment", folder_at, -1 } }
				table.insert(items, item)
			end
		end
		return items
	end

	return {
		layout = {
			{ type = "padding", val = function() return math.max(2, math.floor((vim.o.lines - 20) / 2)) end },
			text("n e o v i m", "StartTitle"),
			space(2),
			{ type = "group", val = {
				button("e", "\u{f0214}  New file", "<cmd>enew<cr>"),
				button("f", "\u{f021e}  Find a file", "<cmd>FzfLua files<cr>"),
				button("g", "\u{f0349}  Search in files", "<cmd>FzfLua live_grep<cr>"),
				button("c", "\u{f0493}  Settings", "<cmd>FzfLua files cwd=" .. vim.fn.stdpath("config") .. "<cr>"),
				button("q", "\u{f0343}  Quit", "<cmd>quitall<cr>"),
			}, opts = { spacing = 0 } },
			space(1),
			text("Last files" .. (" "):rep(START_WIDTH - 10), "StartHead"),
			space(1),
			{ type = "group", val = files, opts = { spacing = 0 } },
		},
		opts = { margin = 5 },
	}
end

function M.setup()
	apply()
	local group = vim.api.nvim_create_augroup("look", { clear = true })
	-- a colorscheme and plugins that load later bring their own colours
	vim.api.nvim_create_autocmd("ColorScheme", { group = group, callback = function() vim.schedule(apply) end })
	vim.api.nvim_create_autocmd("User", { group = group, pattern = "LazyLoad", callback = function() vim.schedule(apply) end })

	-- the accent changes: polled, the bar may replace the file
	local poll = vim.uv.new_fs_poll()
	if not poll then
		return
	end
	poll:start(FILE, 2000, vim.schedule_wrap(function()
		apply()
		if package.loaded["lualine"] then
			local config = require("lualine").get_config()
			config.options.theme = M.lualine_theme()
			require("lualine").setup(config)
		end
	end))
end

return M
