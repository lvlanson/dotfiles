--[[

greeter splash screen with options to see last open files

--]]

return {
	"goolord/alpha-nvim",
	config = function()
		require("alpha").setup(require("alpha.themes.startify").config)
	end,
}
