local terminal = "wezterm"
local fileManager = "thunar"
local menu = "hyprlauncher"
local mainMod = "SUPER"
local browser = "/usr/bin/firefox"
local awww_daemon = "awww-daemon --quiet"
------------------------
------- MONITORS -------
------------------------

-- LG OLED TV
hl.monitor({
	output = "HDMI-A-1",
	mode = "3840x2160",
	position = "0x0",
	scale = 1,
})

-- LG Monitor
hl.monitor({
	output = "DP-1",
	mode = "3840x2160",
	position = "3840x0",
	scale = 1.6,
})

hl.workspace_rule({
	workspace = "2",
	monitor = "HDMI-A-1",
	layout = "lua:6_zones",
	default = true,
})

hl.workspace_rule({
	workspace = "1",
	monitor = "DP-1",
	layout = "lua:split_33_67",
	default = true,
})

-- At Hyprland Start
hl.on("hyprland.start", function()
	hl.dispatch(hl.dsp.exec_cmd("ags run ~/.config/ags/app.ts"))
	hl.dispatch(hl.dsp.exec_cmd(awww_daemon))
	hl.timer(function()
		hl.dsp.focus({ workspace = 2 })
		hl.dispatch(hl.dsp.cursor.move({ x = 1920, y = 1080 }))
	end, { timeout = 100, type = "oneshot" })
end)

hl.bind(mainMod .. " + X", hl.dsp.cursor.move({ x = 1920, y = 1080 }))

-- Keybindings
hl.bind(mainMod .. " + Q", hl.dsp.exec_cmd(terminal))
hl.bind(mainMod .. " + C", hl.dsp.window.close())
hl.bind(
	mainMod .. " + M",
	hl.dsp.exec_cmd("command -v hyprshutdown >/dev/null 2>&1 && hyprshutdown || hyprctl dispatch 'hl.dsp.exit()'")
)
hl.bind(mainMod .. " + E", hl.dsp.exec_cmd(fileManager))
hl.bind(mainMod .. " + V", hl.dsp.window.float({ action = "toggle" }))
hl.bind(mainMod .. " + R", hl.dsp.exec_cmd(menu))
hl.bind(mainMod .. " + B", hl.dsp.exec_cmd(browser))
hl.bind(mainMod .. " + D", hl.dsp.exec_cmd("discord"))
hl.bind("XF86AudioPlay", hl.dsp.exec_cmd("playerctl play-pause"))
hl.bind(mainMod .. " + W", hl.dsp.exec_cmd("waypaper --random > /dev/null 2>&1"))
hl.bind(mainMod .. " + CTRL + L", function()
	hl.dispatch(
		hl.dsp.exec_cmd(
			"ln -sf `awww query | sed 's|.*image:||' | sort -u | head -n 1 | tr -d '\n\r '` ~/.config/wallpaper/current_wp.jpg"
		)
	)
	hl.dispatch(hl.dsp.exec_cmd("hyprlock"))
end)
-- Mousebindings
hl.bind(
	"XF86AudioRaiseVolume",
	hl.dsp.exec_cmd("wpctl set-volume -l 1.4 @DEFAULT_AUDIO_SINK@ 2.5%+"),
	{ repeating = true }
)
hl.bind(
	"XF86AudioLowerVolume",
	hl.dsp.exec_cmd("wpctl set-volume -l 1.4 @DEFAULT_AUDIO_SINK@ 2.5%-"),
	{ repeating = true }
)
hl.bind(mainMod .. " + escape", hl.dsp.exec_cmd("hyprctl reload"))

--
-- DELETE LATER!!!
--
hl.bind(mainMod .. " + ALT + R", hl.dsp.exec_cmd("ags quit && ags run ~/.config/ags/app.ts &"))

-- WINDOW RULES
hl.bind(mainMod .. " + plus", hl.dsp.window.move({ monitor = "+1" }))
hl.bind(mainMod .. " + minus", hl.dsp.window.move({ monitor = "-1" }))
hl.bind(mainMod .. " + H", hl.dsp.window.swap({ direction = "left" }))
hl.bind(mainMod .. " + J", hl.dsp.window.swap({ direction = "down" }))
hl.bind(mainMod .. " + K", hl.dsp.window.swap({ direction = "up" }))
hl.bind(mainMod .. " + L", hl.dsp.window.swap({ direction = "right" }))

hl.bind(mainMod .. " + ALT + H", hl.dsp.focus({ direction = "left" }))
hl.bind(mainMod .. " + ALT + K", hl.dsp.focus({ direction = "up" }))
hl.bind(mainMod .. " + ALT + J", hl.dsp.focus({ direction = "down" }))
hl.bind(mainMod .. " + ALT + L", hl.dsp.focus({ direction = "right" }))

----------------------
----- APPEARANCE -----
----------------------

hl.config({
	decoration = {
		blur = {
			enabled = true,
		},
		shadow = {
			enabled = true,
		},
		rounding = 4,
		inactive_opacity = 0.90,
		active_opacity = 0.98,
	},
})

----------------------
--- General Config ---
----------------------

hl.config({
	input = {
		kb_layout = "de",
		kb_variant = "",
		follow_mouse = 2,
	},
	general = {
		gaps_in = 0,
		gaps_out = 0,
	},
})

-- set main monitor
-- hl.on("hyprland.start"){function()
-- 	hl.dsp.dispatch()
-- end}

-------------------------
---- DISPLAY LAYOUTS ----
-------------------------

-- split_33_67
hl.layout.register("split_33_67", {
	recalculate = function(ctx)
		local area = ctx.area
		local num_windows = #ctx.targets

		-- if no window is added, then just ignore
		if num_windows == 0 then
			return

		-- if there is only a single window, use the full screen
		elseif num_windows == 1 then
			if ctx.targets[1] then
				ctx.targets[1]:place({ x = area.x, y = area.y, w = area.w, h = area.h })
			end
		-- if there are two windows to be placed
		else
			if ctx.targets[1] then
				ctx.targets[1]:place({ x = area.x, y = area.y, w = area.w * 0.33, h = area.h })
			end

			local right_width = area.w * 0.67
			local right_x = area.x + (area.w * 0.33)

			local num_remaining = num_windows - 1
			local window_height = area.h / num_remaining

			for i = 2, num_windows do
				if ctx.targets[i] then
					ctx.targets[i]:place({
						x = right_x,
						y = area.y + (window_height * (i - 2)),
						w = right_width,
						h = window_height,
					})
				end
			end
		end
	end,
})

hl.layout.register("6_zones", {
	recalculate = function(ctx)
		local area = ctx.area
		local num_windows = #ctx.targets

		local small_fac = 0.22
		local big_fac = (1 - small_fac) / 2

		local left = area.x
		local middle_h = left + (area.w * small_fac)
		local right = middle_h + (area.w * big_fac)
		local bottom = area.y
		local top = bottom + (area.h * 0.5)

		local half_height = area.h * 0.5
		local half_width = area.w * 0.5

		-- no window placed
		if num_windows == 0 then
			return

		-- single window placed
		elseif num_windows == 1 then
			if ctx.targets[1] then
				ctx.targets[1]:place({ x = area.x, y = area.y, w = area.w, h = area.h })
			end

		-- two windows placed
		--
		-- _________________
		-- |       |       |
		-- |       |	   |
		-- |       |	   |
		-- |       | 	   |
		-- -----------------
		--
		elseif num_windows == 2 then
			if ctx.targets[1] then
				ctx.targets[1]:place({ x = area.x, y = area.y, w = area.w * 0.5, h = area.h })
			end

			if ctx.targets[2] then
				ctx.targets[2]:place({ x = area.x + (area.w * 0.5), y = area.y, w = area.w * 0.5, h = area.h })
			end

		-- three windows placed
		--
		-- _________________
		-- |       |       |
		-- |       |	   |
		-- |       |-------|
		-- |       |	   |
		-- |       | 	   |
		-- -----------------
		--
		elseif num_windows == 3 then
			if ctx.targets[1] then
				ctx.targets[1]:place({ x = area.x, y = area.y, w = area.w * 0.5, h = area.h })
			end

			if ctx.targets[2] then
				ctx.targets[2]:place({ x = area.x + (area.w * 0.5), y = area.y, w = area.w * 0.5, h = area.h * 0.5 })
			end

			if ctx.targets[3] then
				ctx.targets[3]:place({
					x = area.x + (area.w * 0.5),
					y = area.y + (area.h * 0.5),
					w = area.w * 0.5,
					h = area.h * 0.5,
				})
			end

		-- four windows placed
		--
		-- _________________
		-- |       |       |
		-- |       |	   |
		-- |-------|-------|
		-- |       |	   |
		-- |       | 	   |
		-- -----------------
		--
		elseif num_windows == 4 then
			if ctx.targets[1] then
				ctx.targets[1]:place({ x = area.x, y = area.y, w = area.w * 0.5, h = area.h * 0.5 })
			end

			if ctx.targets[2] then
				ctx.targets[2]:place({ x = area.x, y = area.y + (area.h * 0.5), w = area.w * 0.5, h = area.h * 0.5 })
			end

			if ctx.targets[3] then
				ctx.targets[3]:place({ x = area.x + (area.w * 0.5), y = area.y, w = area.w * 0.5, h = area.h * 0.5 })
			end

			if ctx.targets[4] then
				ctx.targets[4]:place({
					x = area.x + (area.w * 0.5),
					y = area.y + (area.h * 0.5),
					w = area.w * 0.5,
					h = area.h * 0.5,
				})
			end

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
		elseif num_windows == 5 then
			if ctx.targets[1] then
				ctx.targets[1]:place({
					x = left,
					y = bottom,
					w = area.w * small_fac,
					h = area.h * 0.5,
				})
			end

			if ctx.targets[2] then
				ctx.targets[2]:place({
					x = left,
					y = top,
					w = area.w * small_fac,
					h = area.h * 0.5,
				})
			end

			if ctx.targets[3] then
				ctx.targets[3]:place({
					x = middle_h,
					y = area.y,
					w = area.w * big_fac,
					h = area.h,
				})
			end

			if ctx.targets[4] then
				ctx.targets[4]:place({
					x = right,
					y = bottom,
					w = area.w * big_fac,
					h = area.h * 0.5,
				})
			end

			if ctx.targets[5] then
				ctx.targets[5]:place({
					x = right,
					y = top,
					w = area.w * big_fac,
					h = area.h * 0.5,
				})
			end
		elseif num_windows == 6 then
			if ctx.targets[1] then
				ctx.targets[1]:place({
					x = left,
					y = bottom,
					w = area.w * small_fac,
					h = area.h * 0.5,
				})
			end

			if ctx.targets[2] then
				ctx.targets[2]:place({
					x = left,
					y = top,
					w = area.w * small_fac,
					h = area.h * 0.5,
				})
			end

			if ctx.targets[3] then
				ctx.targets[3]:place({
					x = middle_h,
					y = area.y,
					w = area.w * big_fac,
					h = area.h * 0.5,
				})
			end

			if ctx.targets[4] then
				ctx.targets[4]:place({
					x = middle_h,
					y = area.y + (area.h * 0.5),
					w = area.w * big_fac,
					h = area.h * 0.5,
				})
			end

			if ctx.targets[5] then
				ctx.targets[5]:place({
					x = right,
					y = bottom,
					w = area.w * big_fac,
					h = area.h * 0.5,
				})
			end

			if ctx.targets[6] then
				ctx.targets[6]:place({
					x = right,
					y = top,
					w = area.w * big_fac,
					h = area.h * 0.5,
				})
			end
		else
			print("nothing")
		end
	end,
})
