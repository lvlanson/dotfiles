hl.config({
	cursor = {
		no_warps = true,
	},
	input = {
		kb_layout = "de",
		-- ^ ` ´ type straight away instead of waiting for the next key
		kb_variant = "nodeadkeys",
		-- Caps Lock is a second Escape (vim); Shift still gives capitals
		kb_options = "caps:escape",
		-- hold a key: repeat after 300 ms, 40 times a second (defaults 600 / 25)
		repeat_delay = 300,
		repeat_rate = 40,
		numlock_by_default = true,
		follow_mouse = 2,
		-- no mouse acceleration: the pointer moves exactly as far as the mouse
		accel_profile = "flat",
	},
	misc = {
		-- no paste on middle click
		middle_click_paste = false,
		-- adaptive sync in fullscreen (games, video) on screens that support it;
		-- the others (e.g. the LG Ultra HD) are left alone
		vrr = 2,
	},
	general = {
		-- room for the glow: 8 px between windows and at the edges. Less at the top,
		-- the bar leaves some itself
		gaps_in = 4,
		gaps_out = { top = 4, right = 8, bottom = 8, left = 8 },
		-- off: it swallows the mouse release, so the lua border drag in layouts.lua never stops
		resize_on_border = false,
		col = {
			inactive_border = "rgb(0,0,0)",
		},
	},
})
