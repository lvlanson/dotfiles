-- Resizable custom layouts
--
-- Every layout describes its tiles as fractions of the screen. The fractions
-- are stored per workspace and can be changed with layout messages:
--   "move <left|right|up|down> <step>"  move an edge of the focused tile in
--                                        that direction
--   "reset"                             restore the default fractions
-- Mouse dragging uses "grab" / "drag" messages, driven by start_drag and
-- stop_drag at the end of this file.
-- (bound to SUPER + CTRL + arrows / 0 and the mouse buttons in keybinds.lua)

local MIN_FRACTION = 0.1
-- how close (in px) to the line between two tiles a click grabs it
local GRAB_DISTANCE = 6

local DEFAULTS = {
	split_33_67 = {
		col = 0.33, -- width of the left column
	},
	["6_zones"] = {
		col = 0.5, -- width of the left column with 2 - 4 windows
		side = 0.22, -- width of the small left column with 5 - 6 windows
		right = 0.39, -- width of the right column with 5 - 6 windows
		left_row = 0.5, -- height of the upper left tile
		mid_row = 0.5, -- height of the upper middle tile
		right_row = 0.5, -- height of the upper right tile
	},
}

-- fractions per "<layout>:<workspace>"
local fractions = {}

local function workspace_key(ctx)
	local target = ctx.targets[1]
	local workspace = target and target.window and target.window.workspace
	if workspace then
		return tostring(workspace.id)
	end
	return ctx.area.x .. "," .. ctx.area.y
end

local function get_fractions(name, ctx)
	local key = name .. ":" .. workspace_key(ctx)
	if not fractions[key] then
		fractions[key] = {}
		for k, v in pairs(DEFAULTS[name]) do
			fractions[key][k] = v
		end
	end
	return fractions[key]
end

-- creates a tile, box values are fractions of the area
-- edges: the fraction each inner edge (l, r, t, b) sits at,
-- a leading "-" means the edge sits at 1 - fraction (e.g. "-right")
local function tile(x, y, w, h, edges)
	return { box = { x = x, y = y, w = w, h = h }, edges = edges or {} }
end

local LAYOUTS = {}

-- split_33_67
--
-- _________________
-- |    |          |
-- |    |----------|
-- |    |          |
-- -----------------
--
LAYOUTS.split_33_67 = function(f, n)
	if n == 1 then
		return { tile(0, 0, 1, 1) }
	end

	-- the stack on the right: the lines between its windows are stored per
	-- window count ("rows<count>_<line>"), equal heights until one is moved
	local count = n - 1
	local tiles = { tile(0, 0, f.col, 1, { r = "col" }) }
	local top = 0
	for i = 1, count do
		local line = "rows" .. count .. "_" .. i
		local bottom = 1
		if i < count then
			f[line] = f[line] or i / count
			bottom = f[line]
		end
		tiles[#tiles + 1] = tile(f.col, top, 1 - f.col, bottom - top, {
			l = "col",
			t = i > 1 and ("rows" .. count .. "_" .. (i - 1)) or nil,
			b = i < count and line or nil,
		})
		top = bottom
	end
	return tiles
end

LAYOUTS["6_zones"] = function(f, n)
	local col = f.col
	local side = f.side
	local right = f.right
	local middle = 1 - side - right

	-- single window placed
	if n == 1 then
		return { tile(0, 0, 1, 1) }

	-- two windows placed
	--
	-- _________________
	-- |       |       |
	-- |       |       |
	-- |       |       |
	-- |       |       |
	-- -----------------
	--
	elseif n == 2 then
		return {
			tile(0, 0, col, 1, { r = "col" }),
			tile(col, 0, 1 - col, 1, { l = "col" }),
		}

	-- three windows placed
	--
	-- _________________
	-- |       |       |
	-- |       |       |
	-- |       |-------|
	-- |       |       |
	-- |       |       |
	-- -----------------
	--
	elseif n == 3 then
		return {
			tile(0, 0, col, 1, { r = "col" }),
			tile(col, 0, 1 - col, f.right_row, { l = "col", b = "right_row" }),
			tile(col, f.right_row, 1 - col, 1 - f.right_row, { l = "col", t = "right_row" }),
		}

	-- four windows placed
	--
	-- _________________
	-- |       |       |
	-- |       |       |
	-- |-------|-------|
	-- |       |       |
	-- |       |       |
	-- -----------------
	--
	elseif n == 4 then
		return {
			tile(0, 0, col, f.left_row, { r = "col", b = "left_row" }),
			tile(0, f.left_row, col, 1 - f.left_row, { r = "col", t = "left_row" }),
			tile(col, 0, 1 - col, f.right_row, { l = "col", b = "right_row" }),
			tile(col, f.right_row, 1 - col, 1 - f.right_row, { l = "col", t = "right_row" }),
		}

	-- five windows placed
	--
	-- ______________________
	-- |    |       |       |
	-- |    |       |       |
	-- |----|       |-------|
	-- |    |       |       |
	-- |    |       |       |
	-- ----------------------
	--
	elseif n == 5 then
		return {
			tile(0, 0, side, f.left_row, { r = "side", b = "left_row" }),
			tile(0, f.left_row, side, 1 - f.left_row, { r = "side", t = "left_row" }),
			tile(side, 0, middle, 1, { l = "side", r = "-right" }),
			tile(side + middle, 0, right, f.right_row, { l = "-right", b = "right_row" }),
			tile(side + middle, f.right_row, right, 1 - f.right_row, { l = "-right", t = "right_row" }),
		}

	-- six windows placed
	--
	-- ______________________
	-- |    |       |       |
	-- |    |       |       |
	-- |----|-------|-------|
	-- |    |       |       |
	-- |    |       |       |
	-- ----------------------
	--
	elseif n == 6 then
		return {
			tile(0, 0, side, f.left_row, { r = "side", b = "left_row" }),
			tile(0, f.left_row, side, 1 - f.left_row, { r = "side", t = "left_row" }),
			tile(side, 0, middle, f.mid_row, { l = "side", r = "-right", b = "mid_row" }),
			tile(side, f.mid_row, middle, 1 - f.mid_row, { l = "side", r = "-right", t = "mid_row" }),
			tile(side + middle, 0, right, f.right_row, { l = "-right", b = "right_row" }),
			tile(side + middle, f.right_row, right, 1 - f.right_row, { l = "-right", t = "right_row" }),
		}
	end

	-- seven and more windows: the three columns of the six-window layout,
	-- the windows split evenly into rows (the left column takes the extra ones)
	--
	-- ______________________
	-- |    |       |       |
	-- |----|-------|-------|
	-- |----|       |       |
	-- |    |-------|-------|
	-- |    |       |       |
	-- ----------------------
	--
	local columns = {
		{ x = 0, w = side, count = math.ceil(n / 3), edges = { r = "side" } },
		{ x = side, w = middle, count = math.ceil((n - 1) / 3), edges = { l = "side", r = "-right" } },
		{ x = side + middle, w = right, count = math.floor(n / 3), edges = { l = "-right" } },
	}
	local tiles = {}
	for _, column in ipairs(columns) do
		local height = 1 / column.count
		for row = 0, column.count - 1 do
			tiles[#tiles + 1] = tile(column.x, row * height, column.w, height, column.edges)
		end
	end
	return tiles
end

-- checks that every column and row keeps a usable size
local MIN_ROW = 0.05
local function valid(f)
	local stacks = {}
	for k, v in pairs(f) do
		local count = k:match("^rows(%d+)_")
		if count then
			stacks[tonumber(count)] = true
		elseif v < MIN_FRACTION or v > 1 - MIN_FRACTION then
			return false
		end
	end
	if f.side and 1 - f.side - f.right < MIN_FRACTION then
		return false
	end
	-- stacked rows: in order, none smaller than MIN_ROW
	for count in pairs(stacks) do
		local top = 0
		for i = 1, count - 1 do
			local line = f["rows" .. count .. "_" .. i] or i / count
			if line - top < MIN_ROW then
				return false
			end
			top = line
		end
		if 1 - top < MIN_ROW then
			return false
		end
	end
	return true
end

local function copy(f)
	local result = {}
	for k, v in pairs(f) do
		result[k] = v
	end
	return result
end

-- moves the edge described by spec to pos (fraction of the area)
local function set_edge(f, spec, pos)
	if spec:sub(1, 1) == "-" then
		f[spec:sub(2)] = 1 - pos
	else
		f[spec] = pos
	end
end

local function edge_pos(f, spec)
	if spec:sub(1, 1) == "-" then
		return 1 - f[spec:sub(2)]
	end
	return f[spec]
end

-- the arrow moves the edge on its side, or the opposite edge if that side is the screen border
local MOVES = {
	left = { "l", "r", -1 },
	right = { "r", "l", 1 },
	up = { "t", "b", -1 },
	down = { "b", "t", 1 },
}

local function move_edge(f, t, direction, step)
	local move = MOVES[direction]
	local spec = t.edges[move[1]] or t.edges[move[2]]
	if spec then
		set_edge(f, spec, edge_pos(f, spec) + move[3] * step)
	end
end

-- the edge being dragged with the mouse: { key, x = spec, y = spec }
local drag = nil

-- picks the edges of the tile under the cursor (fx, fy as fractions) to drag
-- "border": only edges within GRAB_DISTANCE, "nearest": the closer edge of each axis
local function grab_edges(tiles, fx, fy, area, mode)
	for _, t in ipairs(tiles) do
		local box = t.box
		if fx >= box.x and fx <= box.x + box.w and fy >= box.y and fy <= box.y + box.h then
			local edges = t.edges
			if mode == "nearest" then
				local x = fx < box.x + box.w / 2 and (edges.l or edges.r) or (edges.r or edges.l)
				local y = fy < box.y + box.h / 2 and (edges.t or edges.b) or (edges.b or edges.t)
				return x, y
			end

			local x, y
			if edges.l and (fx - box.x) * area.w <= GRAB_DISTANCE then
				x = edges.l
			elseif edges.r and (box.x + box.w - fx) * area.w <= GRAB_DISTANCE then
				x = edges.r
			end
			if edges.t and (fy - box.y) * area.h <= GRAB_DISTANCE then
				y = edges.t
			elseif edges.b and (box.y + box.h - fy) * area.h <= GRAB_DISTANCE then
				y = edges.b
			end
			return x, y
		end
	end
end

-- applies change to the fractions, keeps the old ones if the result is unusable
local function try_change(f, change)
	local backup = copy(f)
	change()
	if not valid(f) then
		for k, v in pairs(backup) do
			f[k] = v
		end
	end
end

local function register(name)
	hl.layout.register(name, {
		recalculate = function(ctx)
			local area = ctx.area
			local n = #ctx.targets

			-- if no window is added, then just ignore
			if n == 0 then
				return
			end

			local tiles = LAYOUTS[name](get_fractions(name, ctx), n)
			if not tiles then
				hl.notification.create({
					text = "Layout Function not Implemented Yet",
					duration = 2000,
					icon = "INFO",
					font_size = 35,
				})
				return
			end

			for i, t in ipairs(tiles) do
				if ctx.targets[i] then
					ctx.targets[i]:place({
						x = area.x + area.w * t.box.x,
						y = area.y + area.h * t.box.y,
						w = area.w * t.box.w,
						h = area.h * t.box.h,
					})
				end
			end
		end,

		layout_msg = function(ctx, msg)
			-- grab / drag come from every mouse click, so having nothing to
			-- grab is not an error (a rejected message raises a lua error)
			local is_mouse = msg:match("^grab%s") or msg:match("^drag%s")
			local n = #ctx.targets
			if n == 0 then
				return is_mouse and true or false
			end
			local f = get_fractions(name, ctx)

			if msg == "reset" then
				for k in pairs(f) do
					f[k] = nil
				end
				for k, v in pairs(DEFAULTS[name]) do
					f[k] = v
				end
				return true
			end

			local tiles = LAYOUTS[name](f, n)
			if not tiles then
				return is_mouse and true or false
			end

			local key = name .. ":" .. workspace_key(ctx)
			local area = ctx.area

			local mode, gx, gy = msg:match("^grab%s+(%a+)%s+(-?[%d%.]+)%s+(-?[%d%.]+)$")
			if mode then
				local x, y = grab_edges(tiles, (gx - area.x) / area.w, (gy - area.y) / area.h, area, mode)
				if x or y then
					drag = { key = key, x = x, y = y }
				end
				return true
			end

			local dx, dy = msg:match("^drag%s+(-?[%d%.]+)%s+(-?[%d%.]+)$")
			if dx then
				if not drag or drag.key ~= key then
					return true
				end
				try_change(f, function()
					if drag.x then
						set_edge(f, drag.x, (dx - area.x) / area.w)
					end
					if drag.y then
						set_edge(f, drag.y, (dy - area.y) / area.h)
					end
				end)
				return true
			end

			local direction, step = msg:match("^move%s+(%a+)%s+([%d%.]+)$")
			step = tonumber(step)
			if not MOVES[direction] or not step then
				return "usage: move left|right|up|down <step> | reset"
			end

			-- find the focused tile
			for i, target in ipairs(ctx.targets) do
				if target.window and target.window.active and tiles[i] then
					try_change(f, function()
						move_edge(f, tiles[i], direction, step)
					end)
					return true
				end
			end
			return false
		end,
	})
end

register("split_33_67")
register("6_zones")

-- custom layouts, drawn in the bar's layout editor (ags/modules/Layouts/editor.ts)
-- and saved to ../custom-layouts.lua: fixed tiles that windows fill in order,
-- empty tiles stay free, more windows than tiles share the last one
local CUSTOM_FILE = os.getenv("HOME") .. "/.config/hypr/custom-layouts.lua"
local custom_layouts = {}
do
	local ok, list = pcall(dofile, CUSTOM_FILE)
	if ok and type(list) == "table" then
		custom_layouts = list
	end
end

local function register_custom(layout)
	local tiles = layout.tiles
	local count = #tiles
	hl.layout.register(layout.id, {
		recalculate = function(ctx)
			local area = ctx.area
			local n = #ctx.targets
			for i, target in ipairs(ctx.targets) do
				local box = tiles[i]
				if i >= count and n > count then
					-- overflow: the last tile is split into rows
					local last = tiles[count]
					local rows = n - count + 1
					local row = i - count
					box = { last[1], last[2] + last[4] * row / rows, last[3], last[4] / rows }
				end
				target:place({
					x = area.x + area.w * box[1],
					y = area.y + area.h * box[2],
					w = area.w * box[3],
					h = area.h * box[4],
				})
			end
		end,
		-- the tiles are changed in the editor: resize messages (keys, mouse) do nothing here
		layout_msg = function()
			return true
		end,
	})
end

for _, layout in ipairs(custom_layouts) do
	if type(layout.id) == "string" and type(layout.tiles) == "table" and #layout.tiles > 0 then
		register_custom(layout)
	end
end

-- mouse dragging: grab an edge under the cursor, then follow the cursor until released
local drag_timer = nil

local function stop_drag()
	if drag_timer then
		drag_timer:set_enabled(false)
		drag_timer = nil
	end
	drag = nil
end

-- mode: "border" (only the line between two tiles) or "nearest" (closest edges of the tile)
local function start_drag(mode)
	stop_drag()
	local pos = hl.get_cursor_pos()
	if not pos then
		return
	end
	-- only the lua layouts understand grab / drag, any other layout (e.g. dwindle
	-- on a workspace without a rule) would raise an error on every click
	local monitor = hl.get_monitor_at_cursor()
	local workspace = monitor and monitor.active_workspace
	local layout = workspace and workspace.tiled_layout or ""
	if layout:sub(1, 4) ~= "lua:" then
		return
	end
	-- pcall: the message can still be rejected, e.g. while the workspace changes
	pcall(hl.dispatch, hl.dsp.layout(string.format("grab %s %.1f %.1f", mode, pos.x, pos.y)))
	if not drag then
		return
	end

	local last_x, last_y = pos.x, pos.y
	drag_timer = hl.timer(function()
		local cursor = hl.get_cursor_pos()
		if cursor and (cursor.x ~= last_x or cursor.y ~= last_y) then
			last_x, last_y = cursor.x, cursor.y
			pcall(hl.dispatch, hl.dsp.layout(string.format("drag %.1f %.1f", cursor.x, cursor.y)))
		end
	end, { timeout = 16, type = "repeat" })
end

-- "lua:<id>" of every custom layout, offered by the layout picker (monitors.lua)
local custom_names = {}
for _, layout in ipairs(custom_layouts) do
	if type(layout.id) == "string" and type(layout.tiles) == "table" and #layout.tiles > 0 then
		custom_names[#custom_names + 1] = "lua:" .. layout.id
	end
end

return {
	start_drag = start_drag,
	stop_drag = stop_drag,
	custom_layouts = custom_names,
}
