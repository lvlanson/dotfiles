-- Leader Key
vim.g.mapleader = " " -- leader key is the one we choose for custom commands
vim.g.maplocalleader = ","

local keymap = vim.keymap

-- escaping terminal easier
keymap.set("t", "<Esc>", [[<C-\><C-n>]], { noremap = true })
keymap.set("t", "<C-q>", [[<C-\><C-n>]], { desc = "Leave terminal mode" })
keymap.set("n", "<leader>tt", "<cmd>15split<CR><cmd>term<CR><cmd>startinsert<CR>", { desc = "Terminal split" })

-- buffer handling
keymap.set("n", "<Leader>h", "<cmd>bprevious<CR>", { desc = "Previous Buffer" })
keymap.set("n", "<Leader>l", "<cmd>bnext<CR>", { desc = "Next Buffer" })
keymap.set("n", "<Leader>q", "<cmd>bdelete<CR>", { desc = "Delete Buffer" })

-- moving between splits
keymap.set("n", "<C-h>", "<C-w>h", { desc = "Move to left split" })
keymap.set("n", "<C-j>", "<C-w>j", { desc = "Move to down split" })
keymap.set("n", "<C-k>", "<C-w>k", { desc = "Move to up split" })
keymap.set("n", "<C-l>", "<C-w>l", { desc = "Move to right split" })

-- resizing splits
keymap.set("n", "<C-Up>", "<cmd>resize +2<CR>", { desc = "Increase split height" })
keymap.set("n", "<C-Down>", "<cmd>resize -2<CR>", { desc = "Decrease split height" })
keymap.set("n", "<C-Right>", "<cmd>vertical resize +4<CR>", { desc = "Increase split width" })
keymap.set("n", "<C-Left>", "<cmd>vertical resize -4<CR>", { desc = "Decrease split width" })

-- copying and pasting to system
keymap.set({ "n", "v" }, "<leader>y", '"+y', { desc = "Copy to Clipboard" })
keymap.set("n", "<leader>p", '"+p', { desc = "Pasting from Clipboard" })

-- diagnostic jumps
keymap.set("n", "öd", function()
	vim.diagnostic.jump({ count = 1 })
end, { desc = "[M]ove to Next Diagnostic" })
keymap.set("n", "äd", function()
	vim.diagnostic.jump({ count = -1 })
end, { desc = "[M]ove to Previous Diagnostic" })

-- diagnostic toggle
vim.keymap.set("n", "<leader>td", function()
	local enabled = vim.diagnostic.is_enabled({ bufnr = 0 })
	vim.diagnostic.enable(not enabled, { bufnr = 0 })
end, { desc = "Toggle diagnostics for current buffer" })
