local lazypath = vim.fn.stdpath("data") .. "/lazy/lazy.nvim" -- returns the path for neovims data directory
-- and concatenates it via ".." with "/lazy/lazy.nvim"
if not vim.uv.fs_stat(lazypath) then -- vim.loop.fs_stat checks if the given path exists
	vim.fn.system({ -- vim.fn.system runs the argument as cmd
		"git",
		"clone",
		"--filter=blob:none",
		"https://github.com/folke/lazy.nvim.git",
		"--branch=stable",
		lazypath,
	})
end
vim.opt.rtp:prepend(lazypath) -- vim.opt.rtp sets up the runtime path

require("lazy").setup({
	spec = {
		{ import = "plugins" },
		{ import = "plugins/lsp" },
		{ dir = "~/nvim_coding/checkbox.nvim" },
	},
})
