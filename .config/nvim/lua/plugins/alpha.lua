--[[

greeter splash screen: common actions and the last files (config/look.lua)

--]]

return {
	"goolord/alpha-nvim",
	config = function()
		require("alpha").setup(require("config.look").start())
	end,
}
