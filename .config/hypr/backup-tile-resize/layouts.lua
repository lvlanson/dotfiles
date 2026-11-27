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
			hl.notification.create({
				text = "Layout Function not Implemented Yet",
				duration = 2000,
				icon = "INFO",
				font_size = 35,
			})
		end
	end,
})
