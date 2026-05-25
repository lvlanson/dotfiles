-- keys = {
--         submit = {
--             { "n", "<cr>" },
--             { "v", "<cr>" },
--             { "i", "<cr>" },
--         },
--         cancel = {
--             { "n", "<esc>" },
--             { "n", "q" },
--         },
--     },
return {
	"saecki/live-rename.nvim",
	config = function()
		local lr = require("live-rename")
		lr.setup()
		vim.keymap.set("n", "<leader>r", lr.rename, { desc = "LSP [R]ename" })
	end,
}
