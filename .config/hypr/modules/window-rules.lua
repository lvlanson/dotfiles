hl.window_rule({
	match = { fullscreen = 1 },
	opacity = "1.0 override 1.0 override 1.0 override",
})
hl.window_rule({
	match = { class = "^vivaldi*" },
	suppress_event = "maximize",
})
-- Papers sends "unmaximize" on open, which Hyprland treats as a toggle
hl.window_rule({
	match = { class = "^org\\.gnome\\.Papers$" },
	suppress_event = "maximize",
})
-- keep hypridle (dim / lock / screen off) away while something is fullscreen:
-- games played with a controller send no input Hyprland counts as activity
hl.window_rule({
	name = "idle-inhibit-fullscreen",
	match = { class = ".*" },
	idle_inhibit = "fullscreen",
})

--=======================================================================--
--====== DIALOGS: FLOATING AND CENTERED INSTEAD OF A LAYOUT TILE ======--
--=======================================================================--
-- Without these, a dialog without a parent window (portal file pickers,
-- save dialogs) is tiled into the custom layout and fills a whole tile.
local DIALOG_SIZE = "monitor_w*0.5 monitor_h*0.6"

-- video player should not be transparent
hl.window_rule({
	name = "cine-non-transparent",
	match = { class = "io.github.diegopvlk.Cine" },
	opacity = "1.0 override 1.0 override 1.0 override",
})

-- file pickers opened through the desktop portal (most apps, incl. flatpaks)
hl.window_rule({
	name = "dialog-portal-file-picker",
	match = { class = "^(xdg-desktop-portal-gtk|xdg-desktop-portal-kde|org.freedesktop.impl.portal.desktop.kde)$" },
	float = true,
	size = DIALOG_SIZE,
	center = true,
})
-- pickers and save dialogs an app opens itself (GTK / Qt / Electron / Firefox-based)
hl.window_rule({
	name = "dialog-file-title",
	match = {
		title = "^(Open|Open File|Open Folder|Save|Save As|Save File|Select|Choose|File Upload|Enter name of file).*",
	},
	float = true,
	size = DIALOG_SIZE,
	center = true,
})
-- any other modal popup (confirmations, settings dialogs): float, centered, own size
hl.window_rule({
	name = "dialog-modal",
	match = { modal = true },
	float = true,
	center = true,
})
-- make mullvad-vpn open top right corner
hl.window_rule({
	name = "mullvad-position",
	match = {
		class = "mullvad-vpn",
	},
	move = { "monitor_w", "0" },
})

--=======================================================================--
--====== HANDLING WINDOWS GOING FULLSCREEN AND RETURNING MAXIMIZED ======--
--== If a window goes fullscreen it should return to its initial state ==--
--=======================================================================--

-- fullscreen values: 0 tiled, 1 maximized, 2 fullscreen, 3 maximized + fullscreen
-- A change can arrive as several events (maximized -> fullscreen first reports
-- an un-maximize), so the window is looked at once it has settled.
local settled = {} -- last settled state per window
local before_fullscreen = {} -- the state a window had before it went fullscreen
local pending = {}

local function is_fullscreen(state)
	return state == 2 or state == 3
end

local function check(address)
	pending[address] = nil
	local w = hl.get_window("address:" .. address)
	if not w then
		return
	end
	local current = w.fullscreen
	local previous = settled[address] or 0
	if is_fullscreen(current) and not is_fullscreen(previous) then
		before_fullscreen[address] = previous
	elseif not is_fullscreen(current) and is_fullscreen(previous) then
		-- left fullscreen: back to the state from before (maximized stays maximized)
		local restore = before_fullscreen[address]
		before_fullscreen[address] = nil
		if restore and restore ~= current then
			hl.dispatch(hl.dsp.window.fullscreen_state({ internal = restore, client = restore, window = w }))
			current = restore
		end
	end
	settled[address] = current
end

hl.on("window.fullscreen", function(w)
	local address = w.address
	if not pending[address] then
		pending[address] = true
		hl.timer(function()
			check(address)
		end, { timeout = 60, type = "oneshot" })
	end
end)

hl.on("window.close", function(w)
	settled[w.address] = nil
	before_fullscreen[w.address] = nil
end)

function notify(text)
	hl.notification.create({ text = text, duration = 2000, icon = "OK" })
end
